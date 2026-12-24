import type { Vector3Like } from "three";
import { SHORE } from "./landmarks";
import type { RailPose } from "./route";

// The trailing flatbed fits through the four-metre openings in the greenhouse.
// All distances here are local to the engine, positive to the front and left.
export const FLATBED = { center: -6, length: 6, width: 3.8 };
export const TAIL = FLATBED.center - FLATBED.length/2;
export const LANDING = SHORE + 12;

export function relative(p: Vector3Like, car: RailPose) {
  const x = p.x - car.x, z = p.z - car.z;
  return { along: x*car.dx + z*car.dz, side: x*car.dz - z*car.dx };
}

export function aboard(car: RailPose, along: number, side: number, y: number) {
  return { x: car.x + along*car.dx + side*car.dz, z: car.z + along*car.dz - side*car.dx, y };
}

/** Carry the capsule in the local frame of the car, including around the S bend.
 * Walking up to a low rail is safe. Jumping over it inland lets go of the car. */
export function rideDeck(before: RailPose, after: RailPose, p: Vector3Like, canVault: boolean) {
  const { along, side } = relative(p, before);
  // Let an airborne pilot move past the walking stop before detaching. Using
  // the same boundary for both turns Rapier rounding into an accidental vault.
  const edge = FLATBED.width/2 - (canVault ? .29 : .42);
  const back = TAIL + (canVault ? .25 : .46);
  if (canVault && (along < back || (along < -3 && Math.abs(side) > edge))) return;
  const cab = along > -3.25 && (along > -3 || Math.abs(side) <= 1.06);
  const limit = cab ? 1 : edge;
  // A shoulder cannot cut the corner into the narrow space at the controls.
  const front = Math.abs(side) > 1.06 && along < -3 ? -3.25 : -1.75;
  return aboard(after, Math.max(back, Math.min(front, along)),
    Math.min(limit, Math.max(-limit, side)), p.y);
}
