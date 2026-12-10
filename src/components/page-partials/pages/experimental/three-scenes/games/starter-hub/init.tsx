import MainWrapperOffset from "@/components/ui-abc/main-wrapper-offset";
import { Canvas } from "@react-three/fiber";
import { Environment, useGLTF, useTexture } from "@react-three/drei";
import { Suspense } from "react";
import { EffectComposer, Bloom, SMAA, Vignette } from "@react-three/postprocessing";
import { BlendFunction } from "postprocessing";
import InitKeyboardController from "@/components/common/game-controller/init-keyboard";
import ThreeLoader from "../../common/three-loader";
import StarterHubExperience from "./experience";
import { sampleHubConfig } from "./sample-hub.config";
import { isDev } from "@/utils/check-env";

export default function StarterHubInit() {
  return (
    <MainWrapperOffset>
      <InitKeyboardController isIgnorePause />
      {!isDev && <ThreeLoader />}

      <div className="pointer-events-none fixed left-1/2 top-4 z-50 -translate-x-1/2 rounded-lg bg-white/25 px-4 py-2 font-mono text-sm text-white backdrop-blur-sm select-none">
        WASD · Space jump · Shift sprint
      </div>

      <Canvas
        shadows
        camera={{ position: [4, 3, 6], fov: 50, near: 0.1, far: 120 }}
        onPointerDown={(e) => {
          if (e.pointerType === "mouse") {
            void (e.target as HTMLCanvasElement)
              .requestPointerLock()
              ?.catch(() => {});
          }
        }}
      >
        <Suspense fallback={null}>
          <Environment
            preset="sunset"
            background
            blur={0.8}
            environmentIntensity={1}
          />
          <StarterHubExperience />
          <EffectComposer multisampling={0}>
            <Bloom intensity={0.35} luminanceThreshold={0.6} mipmapBlur />
            <Vignette
              offset={0.25}
              darkness={0.45}
              blendFunction={BlendFunction.NORMAL}
            />
            <SMAA />
          </EffectComposer>
        </Suspense>
      </Canvas>
    </MainWrapperOffset>
  );
}

useGLTF.preload(sampleHubConfig.modelPath);
useTexture.preload(sampleHubConfig.texturePath);