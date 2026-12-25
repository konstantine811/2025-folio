import type { Collider } from "@dimforge/rapier3d-compat";
import type { RapierContext } from "@react-three/rapier";
import { Vector3, type Object3D } from "three";

/**
 * Platforms that move by themselves, such as a lift. Physics runs ahead of the
 * picture: rays meet the deck where the last step left it, while the deck and
 * the pilot are drawn somewhere between two steps. Whatever is drawn on the
 * deck has to be measured from the deck as drawn, or it shakes on it.
 */
export function platformOf(collider: Collider | undefined, states: RapierContext["rigidBodyStates"]): Object3D | null {
  const body = collider?.parent();
  const state = body?.isKinematic() && states.get(body.handle);
  return state && state.meshType === "mesh" ? state.object : null;
}

const at = new Vector3();
export const drawnHeight = (platform: Object3D) => platform.getWorldPosition(at).y;

/** How far the platform underfoot rises from one drawn frame to the next. */
export class PlatformRise {
  private platform: Object3D | null = null;
  private y = 0;

  /** Call once per frame. Null on solid ground. */
  update(platform: Object3D | null = null) {
    const y = platform ? drawnHeight(platform) : 0;
    const rise = platform && platform === this.platform ? y - this.y : 0;
    this.platform = platform;
    this.y = y;
    return rise;
  }
}
