import type { Vec3 } from "./level.types";

/** Which way an object looks, as a turn about the vertical. The gizmo stores a turn past 90° as the
 * angles (π, π - yaw, π), so the middle one alone is not it. */
export function yawOf([x, y]: Vec3) {
  return Math.atan2(Math.sin(y), Math.cos(y) * Math.cos(x));
}
