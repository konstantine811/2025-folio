import { PikRoute } from "./pik/pik-route";
import { Suspense, useMemo, useRef, type Ref } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Physics } from "@react-three/rapier";
import type { Camera } from "three";
import { getDprCap, isMobileDevice } from "@/utils/device-capabilities";
import { SceneReadyReporter } from "../scene-loading";
import { Deck } from "./deck/deck";
import type { PikLink } from "./pik/pik-dialogue";
import type { Systems } from "./ship/ship-systems";
import { EarthWindow } from "./deck/earth-window";
import type { HelmetStyle } from "./pilot/prism-helmet";
import { Pilot } from "./pilot/pilot";
import type { Inspection } from "./tour/portrait-camera";
import { CAMERA_DISTANCE, CAMERA_FAR, CAMERA_FOV, CAMERA_NEAR, SEAT, type Journey, type Station } from "./tour/journey";
import { createDeckCableWorld } from "./cables/cable-colliders";
import { warmUp } from "./deck/gpu-warm-up";

export type UpdateTour = (value: number, camera?: Camera, width?: number, height?: number) => void;

export function Progress({ trip, update }: { trip: Journey; update: UpdateTour }) {
  const previous = useRef({ value: -1, width: 0, height: 0 });
  useFrame(({ camera, size: { width, height } }) => {
    const last = previous.current;
    if (last.value === trip.progress && last.width === width && last.height === height) return;
    last.value = trip.progress;
    last.width = width;
    last.height = height;
    update(trip.progress, camera, width, height);
  });
  return null;
}

export function ProjectSpeech({ link }: { link: PikLink }) {
  useFrame(({ camera, size }) => link.project(camera, size.width, size.height));
  return null;
}

/** Once the ship has loaded, behind the loading screen: see warmUp. */
function WarmUp() {
  const done = useRef(false);
  useFrame(({ gl, scene, camera }) => {
    if (done.current) return;
    done.current = true;
    warmUp(gl, scene, camera);
  });
  return null;
}

export function Flight({ aiDebug, helmetStyle, canvasRef, trip, playing, inspection, load, update, onReady, systems }: {
  aiDebug: boolean;
  canvasRef: Ref<HTMLCanvasElement>;
  systems: Systems;
  onReady: () => void;
  helmetStyle: HelmetStyle;
  inspection?: Inspection;
  trip: Journey; playing: boolean; load: (stations: Station[]) => void; update: UpdateTour;
}) {
  // The pilot solves the same obstacles the companion poses each frame.
  const shut = systems.expedition.door !== "open";
  const cableWorld = useMemo(() => createDeckCableWorld(shut), [shut]);
  return (
    <Canvas
      ref={canvasRef}
      style={{ position: "absolute", inset: 0 }}
      flat dpr={[1, Math.min(1.5, getDprCap()[1])]}
      camera={{ position: [0, 1.7, CAMERA_DISTANCE - SEAT], near: CAMERA_NEAR, far: CAMERA_FAR, fov: CAMERA_FOV }}
      gl={{ antialias: !isMobileDevice, powerPreference: "high-performance", stencil: true }}
      fallback={<div className="obrii-message">Для перегляду потрібна підтримка WebGL 2.</div>}
    >
      <Suspense fallback={null}>
        <EarthWindow inspecting={!!inspection} />
        <Physics paused={!playing || !!systems.crossing} interpolate updatePriority={-.25} gravity={[0, -9.81, 0]} numSolverIterations={8}>
          <Deck trip={trip} cableWorld={cableWorld} playing={playing} inspecting={!!inspection} onLoad={load} systems={systems} />
          <Pilot helmetStyle={helmetStyle} trip={trip} playing={playing} inspection={inspection} cableWorld={cableWorld} systems={systems} />
          {aiDebug && <PikRoute link={systems.link} />}
          <ProjectSpeech link={systems.link} />
          {!inspection && !playing && <Progress trip={trip} update={update} />}
        </Physics>
        <WarmUp />
        <SceneReadyReporter onReady={onReady} />
      </Suspense>
    </Canvas>
  );
}
