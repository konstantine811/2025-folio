import MainWrapperOffset from "@/components/ui-abc/main-wrapper-offset";
import InitKeyboardController from "@/components/common/game-controller/init-keyboard";
import { useHeaderSizeStore } from "@/storage/headerSizeStore";
import { FrameMeter } from "./components/frame-meter";
import { lazy, Suspense, use, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { t } from "i18next";
import ThreeLoader from "../../common/three-loader";
import { isDev } from "@/utils/check-env";
import { LevelEditorHud } from "./components/level-editor-hud";
import { TOOLBAR_HEIGHT, useEditorLayout } from "./components/editor-layout";
import { CONTENT_DRAG_MIME } from "./components/level-content-browser";
import { editorRuntime, placeContentAt, previewContentAt } from "./editor-runtime";
import { LevelCanvas } from "./level-canvas";
import { LevelEditorScene } from "./components/level-editor-scene";
import { LevelContext, usePlaySession } from "./play-session";
import { activeLevel, draftReady, selectedHero, useLevelEditorStore } from "./use-level-editor-store";

import { levelDemo } from "./level-demos";
import { applyViterFitting, followViterFitting } from "./inventory/inventory-store";
import { GreenhouseViews } from "./greenhouse/views";
import { usePoseSync } from "./use-pose-sync";

const LevelPoseStudio = lazy(() => import("../../../animation-studio/LevelPoseStudio"));

function LevelKitPage({ openStudio }: { openStudio: () => void }) {
  usePoseSync();
  const mode = useLevelEditorStore((s) => s.mode);
  const level = useLevelEditorStore(activeLevel);
  const character = useLevelEditorStore(s => {
    const preview = s.preview?.hero;
    // A storm is walked by the hero it was made for.
    return preview && (preview === "ronin" || preview === "viter" || s.preview?.environment?.storm) ? preview : selectedHero(s);
  });
  const testPose = useLevelEditorStore(s => s.testPose);
  const ready = usePlaySession((s) => s.playStatus === "ready");
  const playMenu = usePlaySession((s) => s.playMenu);
  const headerSize = useHeaderSizeStore((s) => s.size);
  const layout = useEditorLayout();
  const fps = useRef<HTMLSpanElement>(null);
  const editing = mode === "edit";

  return (
    <LevelContext.Provider value={{ level, character, testPose }}>
      <MainWrapperOffset>
        {!editing && ready && !playMenu && <InitKeyboardController isIgnorePause />}
        {!isDev && editing && <ThreeLoader />}
        <LevelEditorHud openStudio={openStudio} />

        {/* In edit mode the viewport sits between the panels, like the Unreal viewport. */}
        <div
          className="fixed z-0 bg-card"
          style={
            editing
              ? { top: headerSize + TOOLBAR_HEIGHT, left: 0, right: layout.rightWidth, bottom: layout.bottomHeight }
              : { top: headerSize, left: 0, right: 0, bottom: 0 }
          }
          onDragOver={(e) => {
            if (editing && e.dataTransfer.types.includes(CONTENT_DRAG_MIME)) {
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
              const key = editorRuntime.dragContentKey;
              if (key) previewContentAt(key, e.clientX, e.clientY);
            }
          }}
          onDragLeave={() => (editorRuntime.preview = null)}
          onDrop={(e) => {
            const key = e.dataTransfer.getData(CONTENT_DRAG_MIME);
            if (!editing || !key) return;
            e.preventDefault();
            placeContentAt(key, e.clientX, e.clientY);
          }}
        >
          <LevelCanvas editor={editing ? <LevelEditorScene /> : undefined}>
            {layout.debug && <FrameMeter target={fps} mode={mode} />}
          </LevelCanvas>
          {editing && level.scenery === "greenhouse" && <GreenhouseViews />}
        </div>
        {layout.debug && (
          <span
            ref={fps}
            data-level-fps
            className="pointer-events-none fixed z-50 rounded-md border border-white/15 bg-black/80 px-2.5 py-1.5 font-mono text-xs whitespace-pre text-[#86efac] tabular-nums"
            style={editing
              ? { top: headerSize + TOOLBAR_HEIGHT + 12, right: layout.rightWidth + 12 }
              : { top: headerSize + 60, left: "50%", transform: "translateX(-50%)" }}
          >
            — FPS
          </span>
        )}
      </MainWrapperOffset>
    </LevelContext.Provider>
  );
}

export default function LevelKitInit() {
  use(draftReady);
  const [studio, setStudio] = useState(false);
  useLayoutEffect(followViterFitting, []);
  useLayoutEffect(() => {
    const url = new URL(window.location.href);
    const preview = levelDemo(url.searchParams.get("demo"));
    if (!preview) return;
    const fitting = applyViterFitting(url.searchParams);
    if (fitting) {
      if (fitting !== "ok") toast.error(t(fitting === "full" ? "game.inventory.full" : "game.inventory.fittingFailed"));
      // Refreshing or respawning after a manual change must keep the new clothes.
      url.searchParams.delete("outfit");
      url.searchParams.delete("without");
      window.history.replaceState(window.history.state, "", url);
    }
    useLevelEditorStore.setState({ preview, mode: "play", testPose: undefined });
    return () => {
      const state = useLevelEditorStore.getState();
      if (state.preview === preview) state.setMode("edit");
    };
  }, []);
  if (studio) return <Suspense fallback={<ThreeLoader />}>
    <LevelPoseStudio onLevel={() => setStudio(false)} />
  </Suspense>;
  return <LevelKitPage openStudio={() => setStudio(true)} />;
}
