import { useLocation, useMatch, useNavigate } from "react-router";
import MainWrapperOffset from "@/components/ui-abc/main-wrapper-offset";
import InitKeyboardController from "@/components/common/game-controller/init-keyboard";
import { useHeaderSizeStore } from "@/storage/headerSizeStore";
import { Canvas } from "@react-three/fiber";
import { FrameMeter } from "./components/frame-meter";
import { AdaptiveQuality } from "./components/adaptive-quality";
import { lazy, Suspense, useLayoutEffect, useRef, useState } from "react";
import { WebGPURenderer } from "three/webgpu";
import type { WebGPURendererParameters } from "three/src/renderers/webgpu/WebGPURenderer.js";
import ThreeLoader from "../../common/three-loader";
import { isDev } from "@/utils/check-env";
import LevelKitExperience from "./experience";
import { LevelEditorHud } from "./components/level-editor-hud";
import { TOOLBAR_HEIGHT, useEditorLayout } from "./components/editor-layout";
import { CONTENT_DRAG_MIME } from "./components/level-content-browser";
import { editorRuntime, placeContentAt, previewContentAt } from "./editor-runtime";
import { useLevelEditorStore } from "./use-level-editor-store";

import { levelDemo } from "./level-demos";
import { usePoseSync } from "./use-pose-sync";

const LevelPoseStudio = lazy(() => import("../../../animation-studio/LevelPoseStudio"));

function LevelKitPage({ openStudio }: { openStudio: () => void }) {
  usePoseSync();
  const mode = useLevelEditorStore((s) => s.mode);
  const ready = useLevelEditorStore((s) => s.playStatus === "ready");
  const playMenu = useLevelEditorStore((s) => s.playMenu);
  const game = !!useMatch("/game");
  const headerSize = useHeaderSizeStore((s) => game ? 0 : s.size);
  const layout = useEditorLayout();
  const fps = useRef<HTMLSpanElement>(null);
  const editing = mode === "edit";

  return (
    <MainWrapperOffset>
      {ready && !playMenu && <InitKeyboardController isIgnorePause />}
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
        <Canvas
          shadows
          // WebGPU (falls back to its WebGL2 backend where WebGPU is missing):
          // node materials everywhere + compute (snow / sand deformation)
          gl={async (props) => {
            const renderer = new WebGPURenderer({
              ...(props as WebGPURendererParameters),
              powerPreference: "high-performance",
              antialias: true,
              // item outlines mask themselves off the item with the stencil buffer
              stencil: true,
            });
            await renderer.init();
            return renderer;
          }}
          camera={{ position: [9, 7, 11], fov: 60, near: 0.05, far: 400 }}
          onPointerDown={(e) => {
            if (!ready || e.pointerType !== "mouse") return;
            void (e.target as HTMLCanvasElement).requestPointerLock()?.catch(() => {});
          }}
        >
          <LevelKitExperience />
          <AdaptiveQuality mode={mode} />
          {!game && layout.debug && <FrameMeter target={fps} mode={mode} />}
        </Canvas>
      </div>
      {!game && layout.debug && (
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
  );
}

export default function LevelKitInit() {
  const [studio, setStudio] = useState(false);
  const game = !!useMatch("/game");
  const returnTo = useLocation().state?.labsReturnPath === "/three-obrii" ? "/three-obrii" : "/";
  const navigate = useNavigate();
  useLayoutEffect(() => {
    const preview = levelDemo(game ? "arah" : new URLSearchParams(window.location.search).get("demo"));
    if (!preview) return;
    useLevelEditorStore.setState({ preview, mode: "play", playStatus: "loading", playMenu: false, testPose: undefined, flashlightOn: false });
    const stop = game ? useLevelEditorStore.subscribe((next, prev) => {
      if (prev.preview === preview && next.mode === "edit") navigate(returnTo, { replace: true });
    }) : undefined;
    return () => {
      stop?.();
      const state = useLevelEditorStore.getState();
      if (state.preview === preview) state.setMode("edit");
    };
  }, [game, navigate, returnTo]);
  if (studio) return <Suspense fallback={<ThreeLoader />}>
    <LevelPoseStudio onLevel={() => setStudio(false)} />
  </Suspense>;
  return <LevelKitPage openStudio={() => setStudio(true)} />;
}
