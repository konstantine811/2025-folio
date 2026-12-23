import {
  DOWN,
  isWalkable,
  UP,
  WALKABLE_NORMAL_Y,
  type CastRay,
  type RayHit,
  type Vec3Like,
} from "./ray-cast";

/** Ray offsets (m) around the capsule center for the classic ground probe. */
const PROBE_OFFSETS = [
  { x: 0, z: 0 },
  { x: 0.3, z: 0 },
  { x: -0.3, z: 0 },
  { x: 0, z: 0.3 },
  { x: 0, z: -0.3 },
] as const;

export type GroundProbe = {
  /** walkable hit straight under the center (null over a riser / gap) */
  center: RayHit | null;
  /** whatever is straight under the center, walkable or not */
  under: RayHit | null;
  /** nearest walkable hit among all probe rays */
  closest: RayHit | null;
};

/**
 * Classic controller ground probe: 5 vertical rays from the capsule center.
 * Non-walkable hits are skipped — offset rays on box stairs often hit risers
 * (vertical faces), which gave bogus snaps / jitter.
 */
export function probeGround(cast: CastRay, pos: Vec3Like, rayLength: number): GroundProbe {
  let center: RayHit | null = null;
  let closest: RayHit | null = null;
  let under: RayHit | null = null;
  for (const o of PROBE_OFFSETS) {
    const hit = cast({ x: pos.x + o.x, y: pos.y, z: pos.z + o.z }, DOWN, rayLength);
    if (o.x === 0 && o.z === 0) under = hit;
    if (!isWalkable(hit)) continue;
    if (o.x === 0 && o.z === 0) center = hit;
    if (!closest || hit.distance < closest.distance) closest = hit;
  }
  return { center, closest, under };
}

export type StepUpInput = {
  cast: CastRay;
  /** capsule center */
  pos: Vec3Like;
  /** feet (capsule bottom) height */
  feetY: number;
  /** unit move direction (horizontal) */
  dirX: number;
  dirZ: number;
  capsuleRadius: number;
  supportDistance: number;
  maxStepHeight: number;
  horizontalSpeed: number;
  targetSpeed: number;
};

/**
 * Step up onto a low vertical face right in front with a walkable top (stairs
 * built from boxes, curbs). Returns how far to lift the capsule, or null.
 */
export function findStepUp(i: StepUpInput): { lift: number; topY: number } | null {
  const { cast, pos, feetY, dirX, dirZ, capsuleRadius, maxStepHeight } = i;
  const riser = cast(
    { x: pos.x, y: feetY + 0.04, z: pos.z },
    { x: dirX, y: 0, z: dirZ },
    capsuleRadius + 0.1,
  );
  // a riser = a steep face (not a walkable ramp) right in front
  if (!riser || riser.normal.y >= WALKABLE_NORMAL_Y || riser.distance > capsuleRadius + 0.08) {
    return null;
  }

  const ahead = riser.distance + 0.12;
  const top = cast(
    { x: pos.x + dirX * ahead, y: feetY + maxStepHeight + 0.05, z: pos.z + dirZ * ahead },
    DOWN,
    maxStepHeight + 0.05,
  );
  if (!isWalkable(top)) return null;
  const rise = top.point.y - feetY;
  if (rise <= 0.025 || rise > maxStepHeight) return null;

  // only when actually pushing into the riser (stalled, or right against it)
  const pushing =
    i.horizontalSpeed < i.targetSpeed * 0.45 || riser.distance < capsuleRadius * 0.55;
  if (!pushing) return null;

  // headroom above the new spot
  if (cast(pos, UP, i.supportDistance + rise)) return null;

  return { lift: Math.min(rise + 0.004, maxStepHeight), topY: feetY + rise };
}
