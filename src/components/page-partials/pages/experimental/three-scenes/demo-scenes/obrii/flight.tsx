import { useTranslation } from "react-i18next";
import { PikRoute } from "./pik/pik-route";
import { Suspense, useEffect, useMemo, useRef, type Ref } from "react";
import { Canvas, useFrame, useLoader } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { TextureLoader } from "three";
import { PlayWorld } from "./deck/game-parts";
import { useFullTextures } from "./deck/stream";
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
function WarmUp({ ready, playing }: { ready: boolean; playing: boolean }) {
  // Fetch both assets alongside the lazy physics chunk, before it can suspend.
  useEffect(() => {
    if (!ready) return;
    useGLTF.preload("/3d-models/obrii/pik.glb");
    useLoader.preload(TextureLoader, "/3d-models/obrii/reader.webp");
  }, [ready]);
  useFullTextures(ready, playing);
  const done = useRef(false);
  useFrame(({ gl, scene, camera }) => {
    if (done.current) return;
    done.current = true;
    warmUp(gl, scene, camera);
  });
  return null;
}

export function Flight({ ready, aiDebug, helmetStyle, canvasRef, trip, playing, inspection, load, update, onReady, systems }: {
  ready: boolean;
  aiDebug: boolean;
  canvasRef: Ref<HTMLCanvasElement>;
  systems: Systems;
  onReady: () => void;
  helmetStyle: HelmetStyle;
  inspection?: Inspection;
  trip: Journey; playing: boolean; load: (stations: Station[]) => void; update: UpdateTour;
}) {
  // The pilot solves the same obstacles the companion poses each frame.
  const { t } = useTranslation(undefined, { keyPrefix: "game" });
  const shut = systems.expedition.door !== "open";
  const cableWorld = useMemo(() => createDeckCableWorld(shut), [shut]);
  const actors = <>
    <Deck ready={ready} trip={trip} cableWorld={cableWorld} playing={playing} inspecting={!!inspection} onLoad={load} systems={systems} />
    <Pilot helmetStyle={helmetStyle} trip={trip} playing={playing} inspection={inspection} cableWorld={cableWorld} systems={systems} />
    {aiDebug && <PikRoute link={systems.link} />}
    <ProjectSpeech link={systems.link} />
    {!inspection && !playing && <Progress trip={trip} update={update} />}
  </>;
  return (
    <Canvas
      ref={canvasRef}
      style={{ position: "absolute", inset: 0 }}
      flat dpr={[1, Math.min(1.5, getDprCap()[1])]}
      camera={{ position: [0, 1.7, CAMERA_DISTANCE - SEAT], near: CAMERA_NEAR, far: CAMERA_FAR, fov: CAMERA_FOV }}
      gl={{ antialias: !isMobileDevice, powerPreference: "high-performance", stencil: true }}
      fallback={<div className="obrii-message">{t("webgl")}</div>}
    >
      <Suspense fallback={null}>
        <Suspense fallback={null}><EarthWindow inspecting={!!inspection} /></Suspense>
        {playing ? <PlayWorld paused={!!systems.crossing}>{actors}</PlayWorld> : actors}
        <WarmUp ready={ready} playing={playing} />
        <SceneReadyReporter key={String(playing)} onReady={onReady} />
      </Suspense>
    </Canvas>
  );
}
