import { useEffect, type CSSProperties } from "react";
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
    <div className="scene-meter" role="progressbar" aria-label={label} aria-valuenow={Math.floor(pct)}
      style={{ "--progress": pct + "%" } as CSSProperties}>
      <span>{label} {Math.floor(pct)}%</span>
      <div className="scene-meter-track" />
    </div>
  );
};
