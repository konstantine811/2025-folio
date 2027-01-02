import type { PoseLayer, Motion } from "../character-animation/pose-corrections";
import { useGLTF } from "@react-three/drei";
import { createPortal, useFrame, useThree } from "@react-three/fiber";
import { interactionGroups, useRapier } from "@react-three/rapier";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  ShaderMaterial,
  SpotLight,
  Vector3,
} from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { abs, clamp, dot, float, normalView, positionLocal, positionView, pow, uniform } from "three/tsl";
import { HandGripSolver } from "./hand-grip-core";
import { HELD_FLASHLIGHT } from "../carry/carry-store";
import { FLASHLIGHT_LENS_Z, FLASHLIGHT_SCALE, FLASHLIGHT_URL } from "./flashlight-model";

type FlashlightProps = {
  corrections?: PoseLayer;
  motion?: Motion;
  on: boolean;
  /** Stow the device and release the hand without removing the light from the scene. */
  equipped?: boolean;
  /** Follow the center of the view within the arm's AIM_LIMITS. */
  aim?: boolean;
  /** Keep some of the run clip's arm swing while aiming. */
  running?: boolean;
  /** collision groups the aim ray may hit (the world, not the player) */
  aimRayGroups?: readonly number[];
  side?: "Right" | "Left";
  color?: string;
  intensity?: number;
  /** light reach (m) */
  distance?: number;
  /** cone half-angle (rad) */
  angle?: number;
  /** light falloff exponent (2 = physical, lower reaches farther) */
  decay?: number;
  castShadow?: boolean;
  shadowLayerMask?: number;
  /**
   * Each frame: the lens (world), the beam direction and the brightness 0..1 —
   * for scenes whose surfaces ignore three's lights (baked, unlit materials).
   */
  onBeam?: (lens: Vector3, direction: Vector3, level: number) => void;
  /**
   * false: no three.js light (a scene that draws the beam itself via onBeam).
   * Mounting a light changes the scene's light count, which recompiles every
   * lit material as it next comes into view.
   */
  spotLight?: boolean;
};

/** The device: see flashlight-model. */
const MODEL_URL = FLASHLIGHT_URL;
const LENS_Z = FLASHLIGHT_LENS_Z; // device-local: the lens is this far along +Z
const BEAM_LENGTH = 7;
const AIM_RANGE = 60;
/** A layer nothing is on. An empty mask will not do: three then takes that of the view. */
const NO_CASTERS = 1 << 30;

/** Soft visible beam: fades along its length and toward the silhouette (TSL / WebGPU). */
function createBeamMaterial() {
  const uColor = uniform(new Color());
  const uOpacity = uniform(0);
  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
  });
  // cone is built along +Y (apex at the top, see geometry rotation)
  const along = clamp(float(0.5).sub(positionLocal.y.div(BEAM_LENGTH)), 0, 1);
  const facing = abs(dot(normalView, positionView.negate().normalize()));
  material.colorNode = uColor;
  material.opacityNode = pow(float(1).sub(along), 2.2).mul(pow(facing, 1.5)).mul(uOpacity);
  return Object.assign(material, { uniforms: { uColor, uOpacity } });
}

/** The same beam for a WebGL renderer (node materials only compile on WebGPU). */
function createBeamMaterialGL() {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    uniforms: { uColor: { value: new Color() }, uOpacity: { value: 0 } },
    vertexShader: /* glsl */ `
      varying float vAlong;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        vAlong = clamp(0.5 - position.y / ${BEAM_LENGTH.toFixed(1)}, 0.0, 1.0);
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vView = view.xyz;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vAlong;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        float facing = abs(dot(normalize(vNormal), normalize(-vView)));
        gl_FragColor = vec4(uColor, pow(1.0 - vAlong, 2.2) * pow(facing, 1.5) * uOpacity);
      }`,
  });
}

/**
 * The flashlight follows the fist. When lit with `aim` enabled, the arm
 * follows the camera within natural limits. The beam leaves the lens along +Z.
 *
 * Mount it inside the character model group, after the animated model and
 * FootIK — it finds the rig from its parent and must run after both.
 */
export function Flashlight({
  corrections,
  motion = "idle",
  on,
  equipped = true,
  aim = true,
  running = false,
  aimRayGroups = [1],
  side = "Right",
  color = "#fff1d6",
  intensity = 40,
  distance = 30,
  angle = 0.42,
  decay = 1.5,
  castShadow = true,
  shadowLayerMask = 1,
  onBeam,
  spotLight = true,
}: FlashlightProps) {
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const webgpu = useThree((s) => !!(s.gl as { isWebGPURenderer?: boolean }).isWebGPURenderer);
  const { world, rapier } = useRapier();
  const anchorRef = useRef<Group>(null);
  const bodyRef = useRef<Group>(null);
  const lensRef = useRef<Group>(null);
  const lightRef = useRef<SpotLight>(null);
  const level = useRef(0); // 0..1 brightness (fade + switch-on flicker)
  const switchedAt = useRef(-1);
  const warm = useRef(0);

  const solver = useMemo(() => equipped ? new HandGripSolver(side) : null, [equipped, side]);
  useLayoutEffect(() => {
    if (solver) return () => solver.restore();
    level.current = 0;
    if (lightRef.current) lightRef.current.intensity = 0;
  }, [solver]);
  const device = useMemo(() => new Group(), []);
  const target = useMemo(() => new Object3D(), []);
  const aimFilter = useMemo(() => interactionGroups(0, [...aimRayGroups]), [aimRayGroups]);
  const { scene: source } = useGLTF(MODEL_URL);
  // Own copy of the model and its material: the lens glow follows this light.
  const { model, lensMaterial } = useMemo(() => {
    const model = source.clone(true);
    let lensMaterial = new MeshStandardMaterial();
    model.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      lensMaterial = (node.material as MeshStandardMaterial).clone();
      lensMaterial.emissive = new Color(color);
      lensMaterial.emissiveIntensity = 0;
      node.material = lensMaterial;
      node.castShadow = true;
    });
    return { model, lensMaterial };
  }, [source, color]);
  const beamMaterial = useMemo(() => (webgpu ? createBeamMaterial() : createBeamMaterialGL()), [webgpu]);
  const tmp = useMemo(
    () => ({ origin: new Vector3(), dir: new Vector3(), aim: new Vector3() }),
    [],
  );

  useEffect(() => {
    if (on && equipped) switchedAt.current = performance.now();
  }, [on, equipped]);
  useEffect(() => () => lensMaterial.dispose(), [lensMaterial]);
  useEffect(() => () => beamMaterial.dispose(), [beamMaterial]);

  useFrame((_, delta) => {
    // Dark, the lamp keeps its shadow map but draws nothing into it. The first seconds are
    // for the shaders of the casters, so that the first click does not stall.
    warm.current += delta;
    if (lightRef.current) lightRef.current.shadow.camera.layers.mask =
      warm.current < 3 || (on && equipped) || lightRef.current.intensity > .01 ? shadowLayerMask : NO_CASTERS;
    const root = anchorRef.current?.parent;
    if (!root || !solver) return;

    // world point under the screen center, past the character
    let aimPoint: Vector3 | null = null;
    if (on && aim) {
      const { origin, dir, aim: point } = tmp;
      camera.getWorldPosition(origin);
      camera.getWorldDirection(dir);
      // start the ray past the character so it never hits our own body
      const skip = Math.max(0, point.copy(device.position).sub(origin).dot(dir)) + 0.4;
      origin.addScaledVector(dir, skip);
      const hit = world.castRay(new rapier.Ray(origin, dir), AIM_RANGE, true, undefined, aimFilter);
      aimPoint = point.copy(origin).addScaledVector(dir, hit ? hit.timeOfImpact : AIM_RANGE);
    }

    const pose = solver.update(root, delta, aimPoint, running && aim);
    if (!pose) return;

    // the device sits in the fist, along the grip axis
    const scale = FLASHLIGHT_SCALE;
    device.position.copy(pose.position);
    device.quaternion.copy(pose.rotation);
    bodyRef.current?.scale.setScalar(scale);
    lensRef.current?.position.set(0, 0, LENS_Z * scale);
    corrections?.apply(root, `${on && aim ? "lit" : "torch"}.${motion}`, corrections.phase, device);
    const direction = tmp.dir.set(0, 0, 1).applyQuaternion(device.quaternion);
    target.position.copy(device.position).addScaledVector(direction, 10);

    // brightness: quick fade, plus a short flicker right after switching on
    let goal = on ? 1 : 0;
    const since = (performance.now() - switchedAt.current) / 1000;
    if (on && since < 0.22) goal = since < 0.05 || (since > 0.1 && since < 0.14) ? 0.25 : 1;
    level.current += (goal - level.current) * (1 - Math.exp(-28 * delta));

    const light = lightRef.current;
    if (light) {
      // never toggle `visible`: changing the scene's light set rebuilds every lit
      // material's pipeline (a multi-second stall on WebGPU). The light stays,
      // just dark when off. Its shadow keeps updating too: pausing it
      // (autoUpdate / needsUpdate) makes three 0.177 recreate the shadow map
      // later under materials still bound to the old one (WebGPU "Destroyed
      // texture used in a submit" — every frame fails).
      light.intensity = intensity * level.current;
    }
    // the model's emissive map marks the lens; it glows with the light
    lensMaterial.emissiveIntensity = 3 * level.current;
    beamMaterial.uniforms.uColor.value.set(color);
    beamMaterial.uniforms.uOpacity.value = 0.09 * level.current;
    if (onBeam) onBeam(tmp.origin.copy(device.position).addScaledVector(direction, LENS_Z * scale), direction, level.current);
  });

  const beamRadius = Math.tan(angle) * BEAM_LENGTH * 0.8;

  return (
    <>
      <group ref={anchorRef} />
      {createPortal(
        <>
          <primitive object={device}>
            {/* body + head along +Z, grip at the origin */}
            <group ref={bodyRef} visible={equipped}>
              <primitive object={model} name={equipped ? HELD_FLASHLIGHT : ""} />
            </group>
            <group ref={lensRef}>
              {/* Three's default SpotLight offset (0, 1, 0) rotates with the wrist. */}
              {spotLight && <spotLight
                ref={lightRef}
                position={[0, 0, 0]}
                target={target}
                color={color}
                intensity={0}
                distance={distance}
                angle={angle}
                penumbra={0.55}
                decay={decay}
                castShadow={castShadow}
                shadow-camera-layers-mask={shadowLayerMask}
                shadow-mapSize={[1024, 1024]}
                shadow-camera-near={0.15}
                shadow-bias={-0.0005}
                shadow-normalBias={0.02}
              />}
              {/* visible beam: apex at the lens, opening along +Z */}
              <mesh
                visible={equipped}
                position-z={BEAM_LENGTH / 2}
                rotation-x={-Math.PI / 2}
                material={beamMaterial}
                renderOrder={11}
              >
                <coneGeometry args={[beamRadius, BEAM_LENGTH, 32, 1, true]} />
              </mesh>
            </group>
          </primitive>
          <primitive object={target} />
        </>,
        scene,
      )}
    </>
  );
}

useGLTF.preload(MODEL_URL);
