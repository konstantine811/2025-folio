import { Trans, useTranslation } from "react-i18next";
import { Component, useEffect, useState, type ReactNode } from "react";
import { useProgress } from "@react-three/drei";
import { SceneLoadingOverlay } from "../../scene-loading";
import { DeckButton } from "./deck-button";

const revealMs = 220;

export function DeckLoading({ mounted, onDone }: { mounted: boolean; onDone: () => void }) {
  const { t } = useTranslation(undefined, { keyPrefix: "game" });
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    if (mounted) {
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      // Let the line reach 100% before the scene fades in, even on a cache hit.
      const id = window.setTimeout(onDone, reduced ? 0 : revealMs);
      return () => window.clearTimeout(id);
    }
    // Three loads nested files in waves. Keep the line moving forward and
    // reserve the last part for Suspense and the first canvas frames.
    const update = ({ progress, active }: { progress: number; active: boolean }) => {
      if (active && Number.isFinite(progress)) {
        setProgress(current => Math.max(current, Math.floor(progress * .95)));
      }
    };
    update(useProgress.getState());
    return useProgress.subscribe(update);
  }, [mounted, onDone]);

  return (
    <div className="obrii-loading" data-mounted={mounted} style={{ animationDuration: `${revealMs}ms` }}>
      <SceneLoadingOverlay label={t("loading")} progress={mounted ? 100 : progress} />
    </div>
  );
}

export class SceneError extends Component<{children: ReactNode}, {failed: boolean}> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? (
      <div className="obrii-message" role="alert">
        <Trans i18nKey="game.failedShip" />
        <DeckButton onClick={() => window.location.reload()}><Trans i18nKey="game.retry" /></DeckButton>
      </div>
    ) : this.props.children;
  }
}
