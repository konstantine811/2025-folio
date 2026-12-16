import { Component, useEffect, useState, type ReactNode } from "react";
import { useProgress } from "@react-three/drei";
import { SceneLoadingOverlay } from "../../scene-loading";
import { sciFiLoadingFadeMs } from "../../sci-fi/sci-fi-intro.config";
import { DeckButton } from "./deck-button";

export function DeckLoading({ mounted, onDone }: { mounted: boolean; onDone: () => void }) {
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    if (mounted) {
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      // Let the line reach 100% before the scene fades in, even on a cache hit.
      const id = window.setTimeout(onDone, reduced ? 0 : 300 + sciFiLoadingFadeMs);
      return () => window.clearTimeout(id);
    }
    // Three loads nested files in waves. Keep the line moving forward and
    // reserve the last part for Suspense, physics and the first canvas frames.
    const update = ({ progress, active }: { progress: number; active: boolean }) => {
      if (active && Number.isFinite(progress)) {
        setProgress(current => Math.max(current, Math.floor(progress * .95)));
      }
    };
    update(useProgress.getState());
    return useProgress.subscribe(update);
  }, [mounted, onDone]);

  return (
    <div className="obrii-loading" data-mounted={mounted} style={{ animationDuration: `${sciFiLoadingFadeMs}ms` }}>
      <SceneLoadingOverlay label="Завантаження" progress={mounted ? 100 : progress} />
    </div>
  );
}

export class SceneError extends Component<{children: ReactNode}, {failed: boolean}> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? (
      <div className="obrii-message" role="alert">
        Не вдалося завантажити корабель.
        <DeckButton onClick={() => window.location.reload()}>Спробувати знову</DeckButton>
      </div>
    ) : this.props.children;
  }
}
