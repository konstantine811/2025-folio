import { useHeaderSizeStore } from "@/storage/headerSizeStore";
import { useTranslation } from "react-i18next";
import { SceneLoadingOverlay } from "../pages/experimental/three-scenes/demo-scenes/scene-loading";

export function PortfolioLoading({ progress, onDone }: { progress: number; onDone?: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="folio-loading" data-complete={progress === 100 || undefined}
      onAnimationEnd={onDone}>
      <SceneLoadingOverlay progress={progress} label={t("game.loading")} />
    </div>
  );
}

const Preloader = () => {
  const hS = useHeaderSizeStore((s) => s.size);
  return (
    <div
      className="fixed w-full left-0 z-20 bottom-0 flex items-center justify-center bg-background/10 backdrop-blur-xs caret-transparent"
      style={{ minHeight: `calc(100vh - ${hS}px)` }}
    >
      <div className="animate-spin rounded-full h-32 w-32 border-b-2 border-foreground"></div>
    </div>
  );
};

export default Preloader;
