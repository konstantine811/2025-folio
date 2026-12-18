import type { Object3D } from "three";

// Layer 0 holds the normal scene. Layer 6 is only visible to shadow
// cameras, separate from the deformable surface depth camera (layer 7).
export const TERRAIN_SHADOW_MASK = 1 << 6;
export const LEVEL_SHADOW_MASK = 1 | TERRAIN_SHADOW_MASK;

// The handheld light sees world casters but never its owner or worn gear.
const WORLD_LAYER = 5;
export const FLASHLIGHT_SHADOW_MASK = (1 << WORLD_LAYER) | TERRAIN_SHADOW_MASK;

export function bindFlashlightCasters(root: Object3D) {
  // Track streamed tiles, late GLBs and pickups without scanning the scene each frame.
  const tagged = new WeakSet<Object3D>();
  function attach(node: Object3D) {
    if (node.layers.isEnabled(0) && !node.layers.isEnabled(WORLD_LAYER)) {
      node.layers.enable(WORLD_LAYER);
      tagged.add(node);
    }
    node.addEventListener("childadded", added);
    node.addEventListener("childremoved", removed);
    node.children.forEach(attach);
  }
  function detach(node: Object3D) {
    node.removeEventListener("childadded", added);
    node.removeEventListener("childremoved", removed);
    if (tagged.delete(node)) node.layers.disable(WORLD_LAYER);
    node.children.forEach(detach);
  }
  function added({ child }: { child: Object3D }) { attach(child); }
  function removed({ child }: { child: Object3D }) { detach(child); }
  attach(root);
  return () => detach(root);
}
