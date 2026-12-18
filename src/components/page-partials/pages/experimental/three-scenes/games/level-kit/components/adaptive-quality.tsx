import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { qualityDpr, useRenderQuality, type QualityLevel } from "./render-quality";

const WINDOW = 1000;
/** Mean frame time that counts as too slow (below ~45 FPS). */
const SLOW_MS = 22;
/** Mean frame time that leaves room for a higher level (60 Hz vsync passes). */
const FAST_MS = 18.5;
const SLOW_WINDOWS = 2;
const FAST_WINDOWS = 8;
/** After this many upgrades that had to be taken back, stay down. */
const MAX_RETRIES = 2;

// Watch the real frame time and step the pixel ratio and sun shadows down
// when frames are slow, and back up after a long run of fast frames.
// Windows with loading hitches, background tabs or mode changes are skipped.
export function AdaptiveQuality({ mode }: { mode: string }) {
  const setDpr = useThree(s => s.setDpr);
  const level = useRenderQuality(s => s.level);
  const set = useRenderQuality(s => s.set);
  /** Level reached by the last upgrade, until it proves stable. */
  const upgraded = useRef<QualityLevel | null>(null);
  const retries = useRef(0);
  const sample = useRef({ start: 0, frames: 0, worst: 0, slow: 0, fast: 0 });

  useEffect(() => setDpr(qualityDpr(level)), [level, setDpr]);
  useEffect(() => {
    sample.current = { start: 0, frames: 0, worst: 0, slow: 0, fast: 0 };
    const reset = () => { sample.current.start = 0; };
    document.addEventListener("visibilitychange", reset);
    return () => document.removeEventListener("visibilitychange", reset);
  }, [mode, level]);

  useFrame((_, delta) => {
    if (document.hidden) return;
    const now = performance.now();
    const data = sample.current;
    if (!data.start) {
      Object.assign(data, { start: now, frames: 0, worst: 0 });
      return;
    }
    data.frames++;
    data.worst = Math.max(data.worst, delta);
    const elapsed = now - data.start;
    if (elapsed < WINDOW) return;
    const mean = elapsed / data.frames;
    const hitch = data.worst > .25;
    data.start = now;
    data.frames = 0;
    data.worst = 0;
    if (hitch) return;
    data.slow = mean > SLOW_MS ? data.slow + 1 : 0;
    data.fast = mean < FAST_MS ? data.fast + 1 : 0;
    if (data.slow >= SLOW_WINDOWS && level < 2) {
      // Slow right after an upgrade: that level does not fit this device.
      if (upgraded.current === level) retries.current++;
      upgraded.current = null;
      set((level + 1) as QualityLevel);
    } else if (data.fast >= FAST_WINDOWS) {
      data.fast = 0;
      if (upgraded.current === level) upgraded.current = null;
      else if (level > 0 && retries.current < MAX_RETRIES) {
        upgraded.current = (level - 1) as QualityLevel;
        set(upgraded.current);
      }
    }
  });
  return null;
}
