import { useFrame } from "@react-three/fiber";
import { useEffect, useRef, type RefObject } from "react";
import type { HubMode } from "../use-level-editor-store";
import { useEditorLayout } from "./editor-layout";
import { useRenderQuality } from "./render-quality";

export function DebugToggle() {
  const debug = useEditorLayout(s => s.debug);
  const set = useEditorLayout(s => s.set);
  return (
    <label className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap font-mono text-[11px] text-foreground" title="Показувати FPS і середній час кадру">
      <input
        type="checkbox"
        className="size-3.5 cursor-pointer accent-primary"
        checked={debug}
        onChange={e => set({ debug: e.currentTarget.checked })}
        onClick={e => { if (e.detail) e.currentTarget.blur(); }}
      />
      Debug · FPS
    </label>
  );
}

// Count scene frames, excluding time in background tabs. Only update
// the readout twice per second, without re-rendering the editor or scene.
export function FrameMeter({ target, mode }: { target: RefObject<HTMLSpanElement | null>; mode: HubMode }) {
  const sample = useRef({ start: 0, frames: 0 });
  useEffect(() => {
    const reset = () => {
      sample.current.start = 0;
      if (target.current) target.current.textContent = "— FPS";
    };
    reset();
    document.addEventListener("visibilitychange", reset);
    return () => document.removeEventListener("visibilitychange", reset);
  }, [target, mode]);

  useFrame(() => {
    if (document.hidden || !target.current) return;
    const now = performance.now();
    const data = sample.current;
    if (!data.start) {
      data.start = now;
      data.frames = 0;
      return;
    }
    data.frames++;
    const elapsed = now - data.start;
    if (elapsed < 500) return;
    const ms = elapsed / data.frames;
    target.current.textContent = (1000 / ms).toFixed(1) + " FPS  ·  " + ms.toFixed(1) + " мс  ·  Q" + useRenderQuality.getState().level + "  ·  " + useRenderQuality.getState().dpr + "×";
    data.start = now;
    data.frames = 0;
  });
  return null;
}
