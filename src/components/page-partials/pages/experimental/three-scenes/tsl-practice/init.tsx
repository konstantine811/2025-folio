import { Canvas } from "@react-three/fiber";
import { Suspense } from "react";
import { PCFSoftShadowMap } from "three";
import { WebGPURenderer } from "three/webgpu";
import MainWrapperOffset from "@/components/ui-abc/main-wrapper-offset";
import { useHeaderSizeStore } from "@/storage/headerSizeStore";
import ThreeLoader from "../common/three-loader";
import Experience from "./experience";

export default function TslPractice() {
  const headerHeight = useHeaderSizeStore((state) => state.size);

  return (
    <MainWrapperOffset>
      <ThreeLoader />
      <div style={{ position: "absolute", inset: 0, top: headerHeight }}>
        <Canvas
          style={{ width: "100%", height: "100%" }}
          dpr={[1, 2]}
          flat
          shadows={{ type: PCFSoftShadowMap }}
          camera={{ position: [5, 4.5, 2.5], fov: 35, near: 0.1, far: 100 }}
          gl={async (props) => {
            const renderer = new WebGPURenderer({
              canvas: props.canvas as HTMLCanvasElement,
              antialias: true,
            });
            await renderer.init();
            return renderer;
          }}
        >
          <color attach="background" args={["#111111"]} />
          <Suspense fallback={null}>
            <Experience />
          </Suspense>
        </Canvas>
      </div>
    </MainWrapperOffset>
  );
}
