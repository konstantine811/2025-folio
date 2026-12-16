import { useFrame, useLoader } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { TextureLoader, Vector3 } from "three";
import { prefersLightweightTextures } from "@/utils/device-capabilities";
import { earthConfig } from "../../sci-fi/ship/earth.config";
import { earthMaps, earthMaterial, updateEarthMotion } from "./earth-material";
import { observationGeometry } from "./glazing";
import { earthSeconds } from "../ship/ship-view";

const { radius, shader } = earthConfig;
const cameraBarrier = { camIncludeCollision: true };

export function EarthWindow({ inspecting }: { inspecting: boolean }) {
  const geometry = useMemo(observationGeometry, []);
  // Select once per visit, so changing orientation never loads a second set.
  const urls = useMemo(() => [
    ...earthMaps(prefersLightweightTextures || window.innerWidth <= 700),
    "/3d-models/obrii/laminate.webp",
  ], []);
  const maps = useLoader(TextureLoader, urls);
  const material = useMemo(() => {
    // Shift the orbit to frame the limb through Obrii's lower window.
    const centre = new Vector3(-51, -78, earthConfig.position[2]);
    const sun = new Vector3().setFromSphericalCoords(1, shader.sunPhi, shader.sunTheta);
    return earthMaterial(centre, radius, sun, maps);
  }, [maps]);

  // StrictMode replays effects on mount. Only evict after an actual exit,
  // otherwise each portfolio stop suspends and uploads the same maps again.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      queueMicrotask(() => {
        if (mounted.current) return;
        geometry.dispose();
        material.dispose();
        maps.forEach(texture => texture.dispose());
        useLoader.clear(TextureLoader, urls);
      });
    };
  }, [geometry, material, maps, urls]);

  useFrame(({ clock }) => {
    if (inspecting) return;
    updateEarthMotion(material, earthSeconds(clock.elapsedTime), shader.rotationSpeed, shader.cloudSpeed);
  });

  // Let Three cull against the final camera pose. This component's frame
  // callback can run before the follow camera has moved for this frame.
  return (
    <mesh name="Orbital view" visible={!inspecting} renderOrder={5}
      geometry={geometry} material={material} userData={cameraBarrier} />
  );
}
