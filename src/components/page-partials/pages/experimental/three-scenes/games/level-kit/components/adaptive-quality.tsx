import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { FrameWatch, qualityDpr, useRenderQuality } from "./render-quality";

const WINDOW = 1000;
/** Outlives the switch between the editor and Play: the device stays the same. */
const watch = new FrameWatch();

// Watch the real frame time and step the pixel ratio and sun shadows down
// when frames are slow, and back up after a long run of fast frames.
// Windows with loading hitches, background tabs or mode changes are skipped.
export function AdaptiveQuality({ mode }: { mode: string }) {
  const setDpr = useThree(s => s.setDpr);
  const dpr = useRenderQuality(s => s.dpr), level = useRenderQuality(s => s.level);
  const sample = useRef({ start: 0, frames: 0, worst: 0 });

  useEffect(() => setDpr(qualityDpr(dpr)), [dpr, setDpr]);
  useEffect(() => {
    watch.restart();
    const reset = () => { sample.current.start = 0; };
    reset();
    document.addEventListener("visibilitychange", reset);
    return () => document.removeEventListener("visibilitychange", reset);
  }, [mode, level, dpr]);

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
    const mean = elapsed / data.frames, hitch = data.worst > .25;
    Object.assign(data, { start: now, frames: 0, worst: 0 });
    const rung = hitch ? undefined : watch.second(mean);
    if (rung !== undefined) useRenderQuality.getState().set(rung);
  });
  return null;
}
