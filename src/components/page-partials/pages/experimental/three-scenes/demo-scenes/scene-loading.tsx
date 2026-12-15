import { useEffect } from "react";
import { sciFiSceneReadyFrames } from "./sci-fi/sci-fi-intro.config";

type SceneReadyReporterProps = {
  onReady: () => void;
};

export const SceneReadyReporter = ({ onReady }: SceneReadyReporterProps) => {
  useEffect(() => {
    let frame = 0;
    let rafId = 0;

    const tick = () => {
      frame += 1;
      if (frame >= sciFiSceneReadyFrames) {
        onReady();
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => cancelAnimationFrame(rafId);
  }, [onReady]);

  return null;
};

export const SceneLoadingOverlay = ({ progress, label = "Loading" }: { progress: number; label?: string }) => {
  const pct = Number.isFinite(progress) ? Math.min(100, Math.max(0, progress)) : 0;

  return (
    <div className="flex h-full items-center justify-center px-5 text-zinc-300">
      <div className="w-full max-w-5xl" role="progressbar" aria-label={label} aria-valuenow={Math.floor(pct)}>
        <div className="mb-4 text-center font-mono text-[10px] uppercase tracking-[0.42em] text-[color:var(--loader-text,rgba(207,250,254,0.7))] sm:text-xs">
          {label} {Math.floor(pct)}%
        </div>
        <div className="relative mx-auto h-px w-full overflow-hidden bg-white/10">
          <div
            className="h-px transition-[width] duration-300 ease-out motion-reduce:transition-none"
            style={{
              width: `${pct}%`,
              background: "var(--loader-line, rgba(207,250,254,0.8))",
              boxShadow: "0 0 18px var(--loader-glow, rgba(165,243,252,0.82))",
            }}
          />
        </div>
        <div className="mx-auto mt-3 h-px w-24 bg-gradient-to-r from-transparent via-white/25 to-transparent" />
      </div>
    </div>
  );
};
