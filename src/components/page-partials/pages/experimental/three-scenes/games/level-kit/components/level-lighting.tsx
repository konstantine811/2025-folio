import { Environment, Lightformer } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { Component, Suspense, useEffect, useMemo, useRef, type ReactNode } from "react";
import { DirectionalLight, Object3D, Vector3 } from "three";
import { levelEnvironment, sunDirection, type LevelEnvironment } from "../level-environment";
import { useLevelEditorStore } from "../use-level-editor-store";
import { AmbientParticles } from "./ambient-particles";

const SUN_DISTANCE = 40;
const SHADOW_MAP = 2048;
/** half size (m) of the shadowed square around the view: smaller = sharper */
const SHADOW_EXTENT = { editor: 40, play: 26 } as const;

/**
 * Sun whose shadow area travels with the camera (and so with the player),
 * a bit ahead of it, instead of covering a fixed square around the origin.
 * The center is snapped to whole shadow-map texels in the light's frame, so
 * shadow edges stay still while moving instead of crawling.
 */
function FollowSun({
  direction,
  extent,
  color,
  intensity,
}: {
  direction: [number, number, number];
  extent: number;
  color: string;
  intensity: number;
}) {
  const lightRef = useRef<DirectionalLight>(null);
  const target = useMemo(() => new Object3D(), []);
  const [dx, dy, dz] = direction;
  const basis = useMemo(() => {
    const dir = new Vector3(dx, dy, dz).normalize();
    const helper = Math.abs(dir.y) > 0.99 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
    const right = new Vector3().crossVectors(helper, dir).normalize();
    const up = new Vector3().crossVectors(dir, right).normalize();
    return { dir, right, up, center: new Vector3(), forward: new Vector3() };
  }, [dx, dy, dz]);

  useFrame(({ camera }) => {
    const light = lightRef.current;
    if (!light) return;
    const { dir, right, up, center, forward } = basis;
    // center: the camera's ground point, pushed ahead along the view
    camera.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() > 1e-6) forward.normalize();
    center.copy(camera.position).addScaledVector(forward, extent * 0.45);
    center.y -= 3; // about where the player / the ground under the view is
    // snap across the light to whole texels
    const texel = (extent * 2) / SHADOW_MAP;
    const r = Math.round(center.dot(right) / texel) * texel;
    const u = Math.round(center.dot(up) / texel) * texel;
    const d = center.dot(dir);
    center.copy(right).multiplyScalar(r).addScaledVector(up, u).addScaledVector(dir, d);

    target.position.copy(center);
    target.updateMatrixWorld();
    light.position.copy(center).addScaledVector(dir, SUN_DISTANCE);
  });

  return (
    <>
      <primitive object={target} />
      <directionalLight
        ref={lightRef}
        target={target}
        castShadow={intensity > 0.05}
        color={color}
        intensity={intensity}
        shadow-mapSize={[SHADOW_MAP, SHADOW_MAP]}
        shadow-camera-left={-extent}
        shadow-camera-right={extent}
        shadow-camera-top={extent}
        shadow-camera-bottom={-extent}
        shadow-camera-near={0.5}
        // reaches far below the center: the editor camera can be high above the level
        shadow-camera-far={SUN_DISTANCE + 100}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
    </>
  );
}
/** The editor shows the same look, but with thinner fog so the level stays readable. */
const EDITOR_FOG_SCALE = 0.3;

function Exposure({ value }: { value: number }) {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    const previous = gl.toneMappingExposure;
    gl.toneMappingExposure = value;
    return () => {
      gl.toneMappingExposure = previous;
    };
  }, [gl, value]);
  return null;
}

/** A failed HDR download must not take the whole Canvas down — show `fallback`. */
class LoadBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.warn("[level-kit] environment map failed, using procedural:", error);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** Reflections built from the World Settings colors — local, no network. */
function ProceduralEnvironment({ env }: { env: LevelEnvironment }) {
  const [dx, dy, dz] = sunDirection(env);
  const d = 20;
  return (
    <Environment
      // re-render the cube map only when the look changes
      key={[env.skyColor, env.ambientSky, env.ambientGround, env.sunColor, env.sunIntensity, env.sunElevation, env.sunAzimuth].join()}
      frames={1}
      resolution={128}
      environmentIntensity={env.envIntensity}
    >
      <color attach="background" args={[env.skyColor]} />
      {/* sky dome glow above, ground bounce below */}
      <Lightformer form="rect" color={env.ambientSky} intensity={1.2} scale={[40, 40, 1]} position={[0, 12, 0]} rotation-x={Math.PI / 2} />
      <Lightformer form="rect" color={env.ambientGround} intensity={0.6} scale={[40, 40, 1]} position={[0, -12, 0]} rotation-x={-Math.PI / 2} />
      {/* the sun / moon highlight */}
      <Lightformer
        form="circle"
        color={env.sunColor}
        intensity={2 + env.sunIntensity * 3}
        scale={4}
        position={[dx * d, dy * d, dz * d]}
        target={[0, 0, 0]}
      />
    </Environment>
  );
}

function SceneReflections({ env }: { env: LevelEnvironment }) {
  const procedural = <ProceduralEnvironment env={env} />;
  if (env.envMap === "procedural") return procedural;
  return (
    // key: a new preset gets a fresh try after a failed one
    <LoadBoundary key={env.envMap} fallback={procedural}>
      {/* HDR streams from a CDN — never block the level on it */}
      <Suspense fallback={null}>
        <Environment preset={env.envMap} environmentIntensity={env.envIntensity} />
      </Suspense>
    </LoadBoundary>
  );
}

/**
 * Same light rig in the editor and in play mode — what you build is what you
 * play. Everything comes from the level's World Settings (sky, sun, fog, particles).
 */
export function LevelLighting({ mode = "editor" }: { mode?: "editor" | "play" }) {
  const env = levelEnvironment(useLevelEditorStore((s) => s.level.environment));
  const [dx, dy, dz] = sunDirection(env);
  const fogDensity = env.fogDensity * (mode === "play" ? 1 : EDITOR_FOG_SCALE);
  const p = env.particles;

  return (
    <>
      <color attach="background" args={[env.skyColor]} />
      {fogDensity > 0 && <fogExp2 attach="fog" args={[env.skyColor, fogDensity]} />}
      <Exposure value={env.exposure} />
      {p.enabled && (
        <AmbientParticles
          count={p.count}
          color={p.color}
          size={p.size}
          opacity={p.opacity}
          glow={p.glow}
        />
      )}
      <SceneReflections env={env} />
      <hemisphereLight
        color={env.ambientSky}
        groundColor={env.ambientGround}
        intensity={env.ambientIntensity}
      />
      <FollowSun
        // a new extent needs a fresh shadow camera
        key={mode}
        direction={[dx, dy, dz]}
        extent={SHADOW_EXTENT[mode === "play" ? "play" : "editor"]}
        color={env.sunColor}
        intensity={env.sunIntensity}
      />
    </>
  );
}
