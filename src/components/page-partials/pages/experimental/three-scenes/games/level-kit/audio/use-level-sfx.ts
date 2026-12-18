import { useEffect, useRef } from "react";
import { useSoundEnabledStore } from "@/storage/soundEnabled";
import { LevelSfx } from "./level-sfx";

// Remember M across Studio ↔ Play without changing the site's own setting.
let levelEnabled: boolean | undefined;

/** One Web Audio session at a time. The header switch and M share the same state. */
export function useLevelSfx(mode: "play" | "preview" | null) {
  const sound = useRef<LevelSfx | null>(null);
  useEffect(() => {
    if (!mode || typeof AudioContext === "undefined") return;
    const { siteSoundEnabled, setSceneSound } = useSoundEnabledStore.getState();
    const sfx = new LevelSfx(mode === "preview");
    sound.current = sfx;
    const wake = () => sfx.resume();
    const toggle = () => {
      wake();
      levelEnabled = sfx.muted;
      sfx.setMuted(!levelEnabled);
      setSceneSound({ enabled: levelEnabled, toggle });
    };
    const key = (e: KeyboardEvent) => {
      wake();
      if (e.code !== "KeyM" || e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
      if ((e.target as HTMLElement)?.matches?.("input:not([type=range]),select,textarea,[contenteditable]")) return;
      toggle();
    };
    sfx.setMuted(!(levelEnabled ?? siteSoundEnabled));
    setSceneSound({ enabled: !sfx.muted, toggle });
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", key);
    if (mode === "play") wake();
    return () => {
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", key);
      if (useSoundEnabledStore.getState().sceneSound?.toggle === toggle) setSceneSound(undefined);
      sound.current = null;
      sfx.dispose();
    };
  }, [mode]);
  return sound;
}
