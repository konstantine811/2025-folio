import type { ReactNode } from "react";
import { Canvas } from "@react-three/fiber";
import { WebGPURenderer } from "three/webgpu";
import type { WebGPURendererParameters } from "three/src/renderers/webgpu/WebGPURenderer.js";
import LevelExperience from "./experience";
import { AdaptiveQuality } from "./components/adaptive-quality";
import { lightNearby } from "./components/near-lights";
import { useLevelSource, usePlaySession } from "./play-session";

export function LevelCanvas({ editor, children }: { editor?: ReactNode; children?: ReactNode }) {
  const { level } = useLevelSource();
  // In the bunker the custom light loop can drop every local light at once.
  // Three chooses its lighting implementation at renderer initialization.
  const standardLights = level.scenery === "greenhouse" || level.id === "gh9-wall-review";
  const ready = usePlaySession(s => s.playStatus === "ready" && !s.playMenu);
  return (
    <Canvas
      key={standardLights ? "standard" : "nearby"}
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
        if (!standardLights) lightNearby(renderer);
        await renderer.init();
        return renderer;
      }}
      camera={{ position: [9, 7, 11], fov: 60, near: 0.05, far: 400 }}
      onPointerDown={(e) => {
        if (editor || !ready || e.pointerType !== "mouse") return;
        void (e.target as HTMLCanvasElement).requestPointerLock()?.catch(() => {});
      }}
    >
      <LevelExperience editor={editor} />
      <AdaptiveQuality mode={editor ? "edit" : "play"} />
      {children}
    </Canvas>
  );
}
