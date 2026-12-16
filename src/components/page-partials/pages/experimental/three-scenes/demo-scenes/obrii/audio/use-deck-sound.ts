import { useCallback, useLayoutEffect, useState } from "react";
import { useSoundEnabledStore } from "@/storage/soundEnabled";
import { DeckAudio } from "./deck-audio";
import type { Journey } from "../tour/journey";

export type SoundStatus = "off" | "loading" | "on" | "error";

function stopAudio(trip: Journey) {
  trip.audio?.dispose();
  trip.audio = undefined;
}

export function useDeckSound(trip: Journey, loaded: boolean) {
  const [status, setStatus] = useState<SoundStatus | "prompt">("prompt");
  const setSceneSound = useSoundEnabledStore(state => state.setSceneSound);

  const choose = useCallback(async (enabled: boolean) => {
    if (!enabled) {
      stopAudio(trip);
      setStatus("off");
      return;
    }
    if (trip.audio) return;
    let audio: DeckAudio | undefined;
    try {
      // Resume Web Audio inside the original click, including on touch devices.
      audio = new DeckAudio();
      trip.audio = audio;
      setStatus("loading");
      await audio.start();
      if (trip.audio === audio) setStatus("on");
    } catch {
      if (trip.audio !== audio) return;
      stopAudio(trip);
      setStatus("error");
    }
  }, [trip]);

  const toggle = useCallback(() => {
    if (loaded) void choose(!trip.audio);
  }, [choose, loaded, trip]);
  const reset = useCallback(() => {
    stopAudio(trip);
    setStatus("prompt");
  }, [trip]);

  const enabled = status === "loading" || status === "on";
  useLayoutEffect(() => {
    setSceneSound({ enabled, toggle });
  }, [enabled, toggle, setSceneSound]);
  useLayoutEffect(() => () => {
    stopAudio(trip);
    setSceneSound(undefined);
  }, [trip, setSceneSound]);

  return { status, choose, toggle, reset };
}
