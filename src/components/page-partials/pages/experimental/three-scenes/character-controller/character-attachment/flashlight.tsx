import { createPortal, useFrame, useThree } from "@react-three/fiber";
import { interactionGroups, useRapier } from "@react-three/rapier";
import { useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  Group,
  MeshStandardMaterial,
  Object3D,
  SpotLight,
  Vector3,
} from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { abs, clamp, dot, float, normalView, positionLocal, positionView, pow, uniform } from "three/tsl";
import { HandGripSolver } from "./hand-grip-core";

type FlashlightProps = {
  on: boolean;
  /**
   * Point the flashlight where the camera looks (screen center): the arm is
   * raised by IK within the limits in hand-grip-core (AIM_LIMITS).
   */
  aim?: boolean;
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
};

/** Geometry is modelled at this body radius; the device is scaled to the hand. */
const BODY_RADIUS = 0.022;
const LENS_Z = 0.13; // device-local: the lens is this far along +Z
const BEAM_LENGTH = 7;
const AIM_RANGE = 60;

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

/**
 * Hand-held flashlight: held in the fist (fingers closed around it) and, while
 * on with `aim`, pointed where the camera looks — the arm follows by IK within
 * natural limits. The beam always leaves the lens along the device.
 *
 * Mount it inside the character model group, after the animated model and
 * FootIK — it finds the rig from its parent and must run after both.
 */
export function Flashlight({
  on,
  aim = true,
  aimRayGroups = [1],
  side = "Right",
  color = "#fff1d6",
  intensity = 40,
  distance = 30,
  angle = 0.42,
  decay = 1.5,
  castShadow = true,
}: FlashlightProps) {
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const { world, rapier } = useRapier();
  const anchorRef = useRef<Group>(null);
  const bodyRef = useRef<Group>(null);
  const lensRef = useRef<Group>(null);
  const lightRef = useRef<SpotLight>(null);
  const level = useRef(0); // 0..1 brightness (fade + switch-on flicker)
  const switchedAt = useRef(-1);

  const solver = useMemo(() => new HandGripSolver(side), [side]);
  const device = useMemo(() => new Group(), []);
  const target = useMemo(() => new Object3D(), []);
  const aimFilter = useMemo(() => interactionGroups(0, [...aimRayGroups]), [aimRayGroups]);
  const lensMaterial = useMemo(
    () => new MeshStandardMaterial({ color: "#1c1c1c", emissive: new Color(color), emissiveIntensity: 0 }),
    [color],
  );
  const beamMaterial = useMemo(createBeamMaterial, []);
  const tmp = useMemo(
    () => ({ origin: new Vector3(), dir: new Vector3(), aim: new Vector3(), z: new Vector3(0, 0, 1) }),
    [],
  );

  useEffect(() => {
    if (on) switchedAt.current = performance.now();
  }, [on]);
  useEffect(() => () => lensMaterial.dispose(), [lensMaterial]);
  useEffect(() => () => beamMaterial.dispose(), [beamMaterial]);

  useFrame((_, delta) => {
    const root = anchorRef.current?.parent;
    if (!root) return;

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

    const pose = solver.update(root, delta, aimPoint);
    if (!pose) return;

    // the device sits in the fist, along the grip axis, sized to the hand
    const scale = (pose.palm * 0.45) / BODY_RADIUS;
    device.position.copy(pose.position);
    device.quaternion.setFromUnitVectors(tmp.z, pose.direction);
    bodyRef.current?.scale.setScalar(scale);
    lensRef.current?.position.set(0, 0, LENS_Z * scale);
    target.position.copy(pose.position).addScaledVector(pose.direction, 10);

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
    lensMaterial.emissiveIntensity = 3 * level.current;
    beamMaterial.uniforms.uColor.value.set(color);
    beamMaterial.uniforms.uOpacity.value = 0.09 * level.current;
  });

  const beamRadius = Math.tan(angle) * BEAM_LENGTH * 0.8;

  return (
    <>
      <group ref={anchorRef} />
      {createPortal(
        <>
          <primitive object={device}>
            {/* body + head along +Z, grip at the origin */}
            <group ref={bodyRef}>
              <mesh rotation-x={Math.PI / 2} position-z={-0.01} castShadow>
                <cylinderGeometry args={[BODY_RADIUS, BODY_RADIUS * 1.05, 0.2, 14]} />
                <meshStandardMaterial color="#2b2f36" metalness={0.6} roughness={0.4} />
              </mesh>
              <mesh rotation-x={Math.PI / 2} position-z={0.105} castShadow>
                <cylinderGeometry args={[BODY_RADIUS * 1.5, BODY_RADIUS * 1.08, 0.05, 18]} />
                <meshStandardMaterial color="#3a3f47" metalness={0.7} roughness={0.35} />
              </mesh>
              <mesh position-z={LENS_Z + 0.001} material={lensMaterial}>
                <circleGeometry args={[BODY_RADIUS * 1.35, 20]} />
              </mesh>
            </group>
            <group ref={lensRef}>
              <spotLight
                ref={lightRef}
                target={target}
                color={color}
                intensity={0}
                distance={distance}
                angle={angle}
                penumbra={0.55}
                decay={decay}
                castShadow={castShadow}
                shadow-mapSize={[1024, 1024]}
                shadow-camera-near={0.15}
                shadow-bias={-0.0005}
                shadow-normalBias={0.02}
              />
              {/* visible beam: apex at the lens, opening along +Z */}
              <mesh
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
