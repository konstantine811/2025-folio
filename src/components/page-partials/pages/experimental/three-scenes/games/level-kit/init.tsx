import MainWrapperOffset from "@/components/ui-abc/main-wrapper-offset";
import InitKeyboardController from "@/components/common/game-controller/init-keyboard";
import { useHeaderSizeStore } from "@/storage/headerSizeStore";
import { Canvas } from "@react-three/fiber";
import { Suspense } from "react";
import ThreeLoader from "../../common/three-loader";
import { isDev } from "@/utils/check-env";
import LevelKitExperience from "./experience";
import { LevelEditorHud } from "./components/level-editor-hud";
import { CONTENT_DRAG_MIME } from "./components/level-content-browser";
import { placeContentAt } from "./editor-runtime";
import { useLevelEditorStore } from "./use-level-editor-store";

function LevelKitPage() {
  const mode = useLevelEditorStore((s) => s.mode);
  const headerSize = useHeaderSizeStore((s) => s.size);
  const editing = mode === "edit";

  return (
    <MainWrapperOffset>
      {mode === "play" && <InitKeyboardController isIgnorePause />}
      {!isDev && <ThreeLoader />}
      <LevelEditorHud />

      {/* In edit mode the viewport sits between the panels, like the Unreal viewport. */}
      <div
        className="fixed z-0 bg-slate-900"
        style={
          editing
            ? { top: headerSize + 40, left: 0, right: "20rem", bottom: "11rem" }
            : { top: headerSize, left: 0, right: 0, bottom: 0 }
        }
        onDragOver={(e) => {
          if (editing && e.dataTransfer.types.includes(CONTENT_DRAG_MIME)) {
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
          }
        }}
        onDrop={(e) => {
          const key = e.dataTransfer.getData(CONTENT_DRAG_MIME);
          if (!editing || !key) return;
          e.preventDefault();
          placeContentAt(key, e.clientX, e.clientY);
        }}
      >
        <Canvas
          shadows
          camera={{ position: [9, 7, 11], fov: 60, near: 0.05, far: 400 }}
          onPointerDown={(e) => {
            if (mode !== "play" || e.pointerType !== "mouse") return;
            void (e.target as HTMLCanvasElement).requestPointerLock()?.catch(() => {});
          }}
        >
          <Suspense fallback={null}>
            <LevelKitExperience />
          </Suspense>
        </Canvas>
      </div>
    </MainWrapperOffset>
  );
}

export default function LevelKitInit() {
  return <LevelKitPage />;
}
