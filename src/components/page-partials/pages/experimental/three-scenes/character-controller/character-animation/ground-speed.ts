import { Vector3, type Object3D } from "three";

/** Sample the rendered rig after physics and before the mixer. Ignore
 * respawns and other displacements beyond a full sprint in this frame. */
export function trackGroundSpeed() {
  const last = new Vector3(NaN, 0, NaN), current = new Vector3();
  return (model: Object3D, dt: number, sprintSpeed: number) => {
    model.getWorldPosition(current);
    const metres = Math.hypot(current.x - last.x, current.z - last.z);
    last.copy(current);
    return dt > 0 && metres <= sprintSpeed * dt + .1 ? Math.min(sprintSpeed, metres / dt) : 0;
  };
}
