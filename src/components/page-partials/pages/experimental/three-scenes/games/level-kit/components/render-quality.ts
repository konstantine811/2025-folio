import { create } from "zustand";

export type QualityLevel = 0 | 1 | 2;

// Phones and tablets start one level down. The frame monitor can still go lower.
export const lowPowerDevice = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

export const useRenderQuality = create<{ level: QualityLevel; set: (level: QualityLevel) => void }>(set => ({
  level: lowPowerDevice ? 1 : 0,
  set: level => set({ level }),
}));

/** Pixel ratio cap per level: 2 → 1.5 → 1. */
export function qualityDpr(level: QualityLevel) {
  const device = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  return Math.max(1, Math.min(device, [2, 1.5, 1][level]));
}
