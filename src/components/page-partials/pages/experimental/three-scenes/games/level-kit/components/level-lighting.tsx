import { Environment, Lightformer } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { Component, Suspense, useEffect, useMemo, type ReactNode } from "react";
import { DirectionalLight } from "three";
import { SunShadows } from "./sun-shadows";
import { useRenderQuality } from "./render-quality";
import { EDITOR_FOG_SCALE, levelEnvironment, sunDirection, type LevelEnvironment } from "../level-environment";
import { useLevelSource } from "../play-session";
import { DesertSky } from "../landscape/desert-sky";
import { GlacierSky } from "../landscape/glacier-sky";
import { isFlowCourse } from "../flow-course";
import { VistaFog } from "../landscape/vista-fog";
import { FlowSky } from "../landscape/flow-sky";
import { Blizzard, StormClock } from "../landscape/blizzard";
import { AmbientParticles } from "./ambient-particles";

function GlacierFog({ density, color, editor }: { density: number; color: string; editor: boolean }) {
  // Let the designer see the entire valley when flying above the summits.
  useFrame(({ camera, scene }) => {
    if (editor && scene.fog && "density" in scene.fog) {
      const altitude = Math.max(0, camera.position.y - 42);
      scene.fog.density = density / (1 + altitude * .026);
    }
  });
  return <fogExp2 attach="fog" args={[color, density]} />;
}

function FollowSun({ direction, mode, color, intensity, shade }: {
  shade?: [x: number, z: number, radius: number];
  direction: [number, number, number];
  mode: "editor" | "play";
  color: string;
  intensity: number;
}) {
  const enabled = intensity > .05;
  const [shadeX, shadeZ, reach] = shade ?? [];
  const { light, shadows } = useMemo(() => {
    const light = new DirectionalLight();
    light.castShadow = enabled;
    const shadows = enabled ? new SunShadows(light, mode, reach ? { x: shadeX!, z: shadeZ!, radius: reach } : undefined) : null;
    // The first render can allocate the maps before passive effects run.
    shadows?.setQuality(useRenderQuality.getState().level);
    return { light, shadows };
  }, [mode, enabled, shadeX, shadeZ, reach]);
  const quality = useRenderQuality(s => s.level);
  useEffect(() => shadows?.setQuality(quality), [shadows, quality]);
  useFrame(({ camera }, delta) => shadows?.syncCamera(camera, delta));
  useEffect(() => () => {
    if (light.parent) return; // Still mounted during effect replay.
    shadows?.dispose();
    light.dispose();
  }, [light, shadows]);

  return (
    <>
      <primitive object={light.target} />
      <primitive object={light} position={direction} color={color} intensity={intensity} />
    </>
  );
}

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
  const { level } = useLevelSource();
  const env = levelEnvironment(level.environment);
  const arah = level.id === "arah" || level.scenery === "arah";
  const [dx, dy, dz] = sunDirection(env);
  const glacier = level.objects.some(o => o.type === "glacier");
  const fogDensity = env.fogDensity * (mode === "play" || glacier ? 1 : EDITOR_FOG_SCALE);
  const p = env.particles;

  return (
    <>
      <color attach="background" args={[env.skyColor]} />
      {env.vista && <VistaFog env={env} vista={env.vista} editor={mode === "editor"} />}
      {!env.vista && fogDensity > 0 && (glacier
        ? <GlacierFog key={env.preset} density={fogDensity} color={env.skyColor} editor={mode === "editor"} />
        : <fogExp2 attach="fog" args={[env.skyColor, fogDensity]} />)}
      {env.preset === "day" && isFlowCourse(level) && <FlowSky env={env} />}
      {env.preset === "desert" && <DesertSky env={env} arah={arah} twinSuns={level.desertStyle === "twin-suns"} />}
      {glacier && env.preset === "overcast" && <GlacierSky env={env}
        signals={mode === "play" ? level.objects.filter(o => o.type === "beacon").length : 0} />}
      <Exposure value={env.exposure} />
      <StormClock look={env.storm} />
      {p.enabled && !!env.storm?.power && <Blizzard count={p.count} color={p.color} />}
      {p.enabled && !env.storm?.power && (
        <AmbientParticles
          snow={glacier}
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
        shade={env.vista?.shade}
        mode={mode}
        direction={[dx, dy, dz]}
        color={env.sunColor}
        intensity={env.sunIntensity}
      />
    </>
  );
}
