import { useFrame } from "@react-three/fiber";
import { RockGround } from "./landscape/rock-ground";
import { RockGroundContext } from "./landscape/use-rock-ground";
import { Component, Suspense, useEffect, useMemo, type ReactNode } from "react";
import { useGLTF } from "@react-three/drei";
import { useLevelSource, usePlaySession } from "./play-session";
import { LevelPlayScene } from "./components/level-play-scene";
import { LevelLighting } from "./components/level-lighting";
import { obriiPilotRig } from "./components/obrii-pilot-rig";
import { sampleHubConfig } from "../starter-hub/sample-hub.config";
import { fieldModel } from "../arah/field-armor";

const models = { arah: fieldModel, hub: sampleHubConfig.modelPath, obrii: obriiPilotRig.modelPath };

// Keep the HUD and its exit action available if a required asset fails to load.
class PlayBoundary extends Component<{ children: ReactNode; model: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) {
    console.error("[level-kit] Play failed", error);
    if (error instanceof Error && error.message.includes(this.props.model)) {
      useGLTF.clear(this.props.model);
    }
    usePlaySession.setState({ playStatus: "error" });
  }
  render() { return this.state.failed ? null : this.props.children; }
}

export default function LevelExperience({ editor }: { editor?: ReactNode }) {
  const { character } = useLevelSource();
  const ground = useMemo(() => new RockGround(), []);
  useFrame(() => ground.update(!!editor));
  // Positive priorities take over R3F's automatic render. Draw once after
  // all poses (0) and the snow/sand depth passes (1), even with no surfaces.
  useFrame(({ gl, scene, camera }) => gl.render(scene, camera), 2);
  // Start streaming the player model before the spawn ray.
  useEffect(() => {
    useGLTF.preload(models[character]);
  }, [character]);
  return (
    <>
      {/* Keep scene.background attached while physics and GLTFs suspend.
          Detaching it twice leaves WebGPU reading undefined on every frame. */}
      <LevelLighting mode={editor ? "editor" : "play"} />
      <Suspense fallback={null}>
        <RockGroundContext.Provider value={ground}>
          {editor ?? <PlayBoundary model={models[character]}><LevelPlayScene /></PlayBoundary>}
        </RockGroundContext.Provider>
      </Suspense>
    </>
  );
}
