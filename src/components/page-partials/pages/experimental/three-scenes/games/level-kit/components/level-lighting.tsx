import { Environment } from "@react-three/drei";
import { Suspense } from "react";

/** Same light rig in the editor and in play mode — what you build is what you play. */
export function LevelLighting() {
  return (
    <>
      <color attach="background" args={["#9fb4c8"]} />
      <fog attach="fog" args={["#9fb4c8", 60, 160]} />
      {/* HDR streams from a CDN — never block the level on it */}
      <Suspense fallback={null}>
        <Environment preset="sunset" environmentIntensity={0.55} />
      </Suspense>
      <hemisphereLight args={["#dbeafe", "#57534e", 0.45]} />
      <directionalLight
        castShadow
        position={[18, 26, 12]}
        intensity={1.6}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-35}
        shadow-camera-right={35}
        shadow-camera-top={35}
        shadow-camera-bottom={-35}
        shadow-camera-far={90}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
    </>
  );
}
