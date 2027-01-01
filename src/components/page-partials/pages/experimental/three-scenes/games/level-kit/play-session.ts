import { createContext, useContext } from "react";
import { create } from "zustand";
import type { LevelDocument, LevelHero } from "./level.types";
import type { HeroOrbit } from "./components/hero-orbit";
import type { GreenhouseHud } from "./greenhouse/run";
import type { PoseId } from "../../character-controller/character-animation/pose-corrections";

export type LevelSource = { level: LevelDocument; character: LevelHero; cover?: string; testPose?: PoseId };
export const LevelContext = createContext<LevelSource | null>(null);

export function useLevelSource() {
  const source = useContext(LevelContext);
  if (!source) throw new Error("Missing level source");
  return source;
}

// Only transient state shared by the HUD, physics and controls. No draft or editor preferences.
export const usePlaySession = create<{
  playStatus: "loading" | "landing" | "ready" | "finished" | "error";
  playMenu: boolean;
  orbit?: HeroOrbit;
  beacons: string[];
  reading?: string;
  greenhouse: GreenhouseHud | undefined;
  flashlightOn: boolean;
  toggleFlashlight: () => void;
}>(set => ({
  playStatus: "loading",
  playMenu: false,
  orbit: undefined,
  beacons: [],
  reading: undefined,
  greenhouse: undefined,
  flashlightOn: false,
  toggleFlashlight: () => set(s => ({ flashlightOn: !s.flashlightOn })),
}));
