import { ArrowLeft } from "lucide-react";
import { matchPath, useLocation } from "react-router";
import { EXPERIMENTAL_ROUTERS } from "@/config/router-config";
import useTransitionRouteTo from "@/hooks/useRouteTransitionTo";
import { useHeaderSizeStore } from "@/storage/headerSizeStore";
import { usePauseStore } from "@/components/common/game-controller/store/usePauseMode";
import { useLabsNavigationStore } from "@/storage/labs-navigation-store";
import SoundHoverElement from "@/components/ui-abc/sound-hover-element";
import WrapperHoverElement from "@/components/ui-abc/wrapper-hover-element";
import { HoverStyleElement, SoundTypeElement } from "@/types/sound";

/** One overlay for every registered Labs example, outside scene Suspense. */
export default function LabsBackButton() {
  const location = useLocation();
  const navigateTo = useTransitionRouteTo();
  const headerHeight = useHeaderSizeStore((state) => state.size);
  const isExample = EXPERIMENTAL_ROUTERS.some((route) => matchPath({
    path: route.path.startsWith("/") ? route.path : `/${route.path}`,
    end: false,
  }, location.pathname));

  if (!isExample) return null;

  const goBack = () => {
    if (document.pointerLockElement) document.exitPointerLock();
    usePauseStore.getState().setIsPaused(true);
    const state = location.state as { labsReturnPath?: string } | null;
    // A card navigation has the original Labs entry immediately behind it.
    // Direct links/new tabs have no such entry and return safely to Labs.
    navigateTo(state?.labsReturnPath ? -1 : useLabsNavigationStore.getState().returnPath);
  };

  return (
    <WrapperHoverElement
      as="div"
      className="fixed left-4 z-[100]"
      style={{ top: headerHeight + 16 }}
    >
      <SoundHoverElement
        as="button"
        hoverTypeElement={SoundTypeElement.BUTTON}
        hoverStyleElement={HoverStyleElement.quad}
        onClick={goBack}
        onKeyDown={(event) => event.stopPropagation()}
        onKeyUp={(event) => event.stopPropagation()}
        className="inline-flex items-center gap-2 rounded-md border border-foreground/10 bg-background px-4 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wide text-muted-foreground transition-all duration-200 cursor-pointer hover:border-foreground/20 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
      >
        <ArrowLeft size={14} aria-hidden />
        Назад до Labs
      </SoundHoverElement>
    </WrapperHoverElement>
  );
}
