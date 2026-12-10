import { useLevelEditorStore } from "./use-level-editor-store";
import { LevelEditorScene } from "./components/level-editor-scene";
import { LevelPlayScene } from "./components/level-play-scene";

export default function LevelKitExperience() {
  const mode = useLevelEditorStore((s) => s.mode);
  return mode === "edit" ? <LevelEditorScene /> : <LevelPlayScene />;
}