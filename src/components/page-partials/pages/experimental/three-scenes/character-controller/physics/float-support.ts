/**
 * "Floating capsule" ground support (same idea as pmndrs/ecctrl, Unity/Unreal
 * float controllers). The capsule collider starts `floatHeight` above the
 * feet, so stair steps and small ledges lower than that never touch it.
 * A critically-damped spring on vertical velocity keeps the feet on the
 * ground found by downward rays — stairs become a smooth climb, no teleports.
 *
 * Pure math, no three/rapier imports: unit-testable and simulated in Node.
 */
import { DOWN, isWalkable, WALKABLE_NORMAL_Y, type CastRay, type RayHit, type Vec3Like } from "./ray-cast";

export type FloatSupportInput = {
  /** body center y */
  y: number;
  vy: number;
  /** highest walkable ground under the capsule footprint, or null */
  groundY: number | null;
  /** center → feet distance */
  supportDistance: number;
  floatHeight: number;
  dt: number;
  /** world gravity y (negative) × body gravity scale */
  gravity: number;
  wasGrounded: boolean;
  /** player is holding a direction */
  moving: boolean;
  /** jump impulse active (rising) */
  jumping: boolean;
  /** vertical speed implied by walking along the slope (feed-forward) */
  slopeVy?: number;
  /** rapier world.numSolverIterations (substeps per step). Default 4. */
  solverIterations?: number;
};

export type FloatSupportResult = {
  grounded: boolean;
  /**
   * Body center y to place the capsule at before the step (null = leave physics
   * alone). The caller also sets vy = holdVy so the step adds no vertical motion.
   */
  y: number | null;
  holdVy: number;
};

/** spring rate (1/s) while walking: how fast the height error closes */
const SPRING = 10;

export function floatSupport(i: FloatSupportInput): FloatSupportResult {
  // Velocity that makes the coming step add exactly zero vertical motion:
  // rapier substeps gravity, so a step moves v·dt + g·dt²·(n+1)/(2n).
  const n = Math.max(1, i.solverIterations ?? 4);
  const holdVy = (-i.gravity * i.dt * (n + 1)) / (2 * n);
  if (i.groundY === null || i.jumping) return { grounded: false, y: null, holdVy };

  const feetGap = i.y - i.supportDistance - i.groundY; // >0: feet above ground
  const landing = !i.wasGrounded;
  // Standing: catch within a small band. Walking: also follow a step down.
  // Landing: catch one step early so a fast fall can't sink past the ground.
  const catchRange = landing
    ? Math.max(0.06, -i.vy * i.dt * 1.5)
    : i.moving
      ? i.floatHeight + 0.08
      : 0.12;
  if (feetGap > catchRange) return { grounded: false, y: null, holdVy };
  if (feetGap < -i.floatHeight - 0.05) return { grounded: false, y: null, holdVy };

  const slopeStep = landing ? 0 : (i.slopeVy ?? 0) * i.dt;
  const target = i.groundY + i.supportDistance + slopeStep; // where the ground will be
  // feed-forward along the slope, then close the remaining error
  const predicted = i.y + slopeStep;
  const alpha = landing ? 0.85 : 1 - Math.exp(-SPRING * i.dt);
  return { grounded: true, y: predicted + (target - predicted) * alpha, holdVy };
}

/** Sample positions (m) along the move direction for the ground estimate. */
export const GROUND_SAMPLE_OFFSETS = [-0.55, -0.3, -0.1, 0.1, 0.3, 0.55] as const;

/**
 * Fit a line through ground heights sampled along the move direction.
 * Stairs read as the ramp through their nosings, so the body glides up/down
 * them like a slope (feet IK then plants the feet on the actual treads).
 * Samples further than `maxDelta` from the center sample (ledges, pits) are ignored.
 */
export function estimateGround(
  samples: ReadonlyArray<{ d: number; y: number | null }>,
  maxDelta: number,
): { y: number; slope: number } | null {
  const valid = samples.filter((s): s is { d: number; y: number } => s.y !== null);
  if (!valid.length) return null;
  const center = valid.reduce((a, b) => (Math.abs(b.d) < Math.abs(a.d) ? b : a));
  const near = valid.filter((s) => Math.abs(s.y - center.y) <= maxDelta);
  const n = near.length;
  const md = near.reduce((a, s) => a + s.d, 0) / n;
  const my = near.reduce((a, s) => a + s.y, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (const s of near) {
    sxx += (s.d - md) * (s.d - md);
    sxy += (s.d - md) * (s.y - my);
  }
  const slope = sxx > 1e-6 ? sxy / sxx : 0;
  // value at d = 0 — never below the highest sample right under the capsule
  const atCenter = my - slope * md;
  const underFoot = near
    .filter((s) => Math.abs(s.d) <= 0.15)
    .reduce((a, s) => Math.max(a, s.y), -Infinity);
  return { y: Math.max(atCenter, underFoot - 0.2), slope: Math.max(-1.2, Math.min(1.2, slope)) };
}

/**
 * Ground under the capsule as a line along the facing direction: sample rays at
 * GROUND_SAMPLE_OFFSETS from the body center and fit them (see estimateGround).
 */
export function sampleGroundLine(
  cast: CastRay,
  pos: Vec3Like,
  facing: number,
  rayLength: number,
  maxDelta: number,
  center: RayHit | null,
) {
  const fx = Math.sin(facing);
  const fz = Math.cos(facing);
  // A distant tread can refine the slope, but cannot support the body over
  // empty space. Reuse the center ray already cast by probeGround.
  if (!center) return { ground: null, fx, fz };
  const samples: { d: number; y: number | null }[] = GROUND_SAMPLE_OFFSETS.map((d) => {
    const hit = cast({ x: pos.x + fx * d, y: pos.y, z: pos.z + fz * d }, DOWN, rayLength);
    return { d, y: isWalkable(hit) ? hit.point.y : null };
  });
  if (center.normal.y < WALKABLE_NORMAL_Y) {
    // A steep facet right under the body is still ground when it is a bump in
    // walkable ground: the side of a stone, a crack between slabs. A rock face
    // has no walkable ground at this height on the far side, so it gives none.
    const level = (side: number) => samples.some((s) =>
      s.d * side > 0 && s.y !== null && Math.abs(s.y - center.point.y) <= maxDelta);
    if (!level(-1) || !level(1)) return { ground: null, fx, fz };
  }
  samples.push({ d: 0, y: center.point.y });
  return { ground: estimateGround(samples, maxDelta), fx, fz };
}

/** Capsule volume — used to keep the body mass equal when the collider is shortened. */
export function capsuleVolume(halfHeight: number, radius: number) {
  return Math.PI * radius * radius * 2 * halfHeight + (4 / 3) * Math.PI * radius ** 3;
}
