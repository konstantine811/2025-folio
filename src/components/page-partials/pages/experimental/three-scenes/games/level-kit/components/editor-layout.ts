import { create } from "zustand";
import { persist } from "zustand/middleware";

/** Resizable editor panels (px), remembered between visits. */
type EditorLayout = {
  debug: boolean;
  rightWidth: number;
  bottomHeight: number;
  /** Outliner share of the right column (rest is Details) */
  outlinerShare: number;
  set: (patch: Partial<Omit<EditorLayout, "set">>) => void;
};

export const TOOLBAR_HEIGHT = 40;

export const LAYOUT_LIMITS = {
  rightWidth: [240, 640],
  bottomHeight: [96, 420],
  outlinerShare: [0.15, 0.8],
} as const;

export const clampLayout = (key: keyof typeof LAYOUT_LIMITS, v: number) =>
  Math.min(LAYOUT_LIMITS[key][1], Math.max(LAYOUT_LIMITS[key][0], v));

export const useEditorLayout = create<EditorLayout>()(
  persist(
    (set) => ({
      debug: false,
      rightWidth: 320,
      bottomHeight: 176,
      outlinerShare: 0.4,
      set: (patch) => set(patch),
    }),
    { name: "level-kit:layout" },
  ),
);
