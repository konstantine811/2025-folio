import { useLoader } from "@react-three/fiber";
import { useEffect } from "react";
import { ImageLoader, TextureLoader, type Mesh, type MeshBasicMaterial, type Texture } from "three";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { folder, light, models } from "./stream-paths";

const decode = (loader: GLTFLoader) => loader.setMeshoptDecoder(MeshoptDecoder);

// Decode in parallel before React mounts the canvas, including direct demo visits.
useLoader.preload(GLTFLoader, models, decode);
useLoader.preload(TextureLoader, light);

export function useShipModels() {
  return useLoader(GLTFLoader, models, decode);
}

export function useDeckLight() {
  return useLoader(TextureLoader, light);
}

// The texture objects are shared with the cloned materials on the deck and
// the pilot. Replace only their pixels, without rebuilding the rig or scene.
const upgrading = new WeakSet<Texture>();
function sharpen({ scene }: GLTF) {
  scene.traverse(object => {
    const map = ((object as Mesh).material as MeshBasicMaterial | undefined)?.map;
    if (!map || !/^(deck|pilot|cabin)-\d+\.(jpeg|png|webp)$/.test(map.name) || upgrading.has(map)) return;
    upgrading.add(map);
    new ImageLoader().load(folder + map.name, image => {
      // WebGL2 allocates immutable storage for the preview dimensions.
      // Keep the shared Texture, but let Three allocate its larger GPU image.
      if (image.width !== map.image.width || image.height !== map.image.height) map.dispose();
      map.image = image;
      map.needsUpdate = true;
    }, undefined, () => upgrading.delete(map));
  });
}

export function useFullTextures(ready: boolean, playing: boolean) {
  const models = useShipModels();
  useEffect(() => {
    if (!ready) return;
    // Give an immediate Play request priority over full-resolution atlas images.
    const timer = window.setTimeout(() => models.forEach(sharpen), playing ? 3500 : 800);
    return () => window.clearTimeout(timer);
  }, [ready, playing, models]);
}
