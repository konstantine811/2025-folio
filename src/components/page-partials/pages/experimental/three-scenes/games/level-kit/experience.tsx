import { useFrame } from "@react-three/fiber";
import { RockGround } from "./landscape/rock-ground";
import { RockGroundContext } from "./landscape/use-rock-ground";
import { Component, Suspense, useEffect, useMemo, type ReactNode } from "react";
import { useGLTF } from "@react-three/drei";
import { useLevelEditorStore } from "./use-level-editor-store";
import { LevelEditorScene } from "./components/level-editor-scene";
import { LevelPlayScene } from "./components/level-play-scene";
import { LevelLighting } from "./components/level-lighting";
import { obriiPilotRig } from "./components/obrii-pilot-rig";
import { sampleHubConfig } from "../starter-hub/sample-hub.config";

const models = { hub: sampleHubConfig.modelPath, obrii: obriiPilotRig.modelPath };

// Leave Stop and the editor available if a required asset fails to load.
class PlayBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) {
    console.error("[level-kit] Play failed", error);
    const { character } = useLevelEditorStore.getState();
    if (error instanceof Error && error.message.includes(models[character])) {
      useGLTF.clear(models[character]);
    }
    useLevelEditorStore.setState({ playStatus: "error" });
  }
  render() { return this.state.failed ? null : this.props.children; }
}

export default function LevelKitExperience() {
  const mode = useLevelEditorStore((s) => s.mode);
  const character = useLevelEditorStore((s) => s.character);
  const ground = useMemo(() => new RockGround(), []);
  useFrame(() => ground.update(mode === "edit"));
  // Start the selected model in parallel with the editor, before the spawn ray.
  useEffect(() => {
    useGLTF.preload(models[character]);
  }, [character]);
  return (
    <>
      {/* Keep scene.background attached while physics and GLTFs suspend.
          Detaching it twice leaves WebGPU reading undefined on every frame. */}
      <LevelLighting mode={mode === "edit" ? "editor" : "play"} />
      <Suspense fallback={null}>
        <RockGroundContext.Provider value={ground}>
          {mode === "edit" ? <LevelEditorScene /> : <PlayBoundary><LevelPlayScene /></PlayBoundary>}
        </RockGroundContext.Provider>
      </Suspense>
    </>
  );
}
