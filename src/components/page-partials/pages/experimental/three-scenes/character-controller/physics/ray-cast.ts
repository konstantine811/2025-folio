import type { RapierRigidBody } from "@react-three/rapier";
import type { useRapier } from "@react-three/rapier";
import type { Collider } from "@dimforge/rapier3d-compat";

/** Surfaces with normal.y above this are walkable (≈ 50°); steeper ones are walls. */
export const WALKABLE_NORMAL_Y = 0.64;
/** Below this normal.y the ground counts as a slope (≈ 4°) and movement follows it. */
export const FLAT_NORMAL_Y = 0.997;

export type Vec3Like = { x: number; y: number; z: number };
export type RayHit = { distance: number; normal: Vec3Like; point: Vec3Like; collider?: Collider };
/** Cast a ray (unit `dir`) up to `length`; null when nothing is hit. */
export type CastRay = (origin: Vec3Like, dir: Vec3Like, length: number) => RayHit | null;

export const DOWN: Vec3Like = { x: 0, y: -1, z: 0 };
export const UP: Vec3Like = { x: 0, y: 1, z: 0 };

type RapierContext = ReturnType<typeof useRapier>;

/** Ray caster bound to a world, a collision filter and the body to ignore. */
export function createRayCaster(
  { rapier, world }: Pick<RapierContext, "rapier" | "world">,
  filter: number,
  exclude?: RapierRigidBody,
): CastRay {
  return (origin, dir, length) => {
    const hit = world.castRayAndGetNormal(
      new rapier.Ray(origin, dir),
      length,
      true,
      undefined,
      filter,
      undefined,
      exclude,
    );
    if (!hit) return null;
    const d = hit.timeOfImpact;
    return {
      distance: d,
      normal: hit.normal,
      point: { x: origin.x + dir.x * d, y: origin.y + dir.y * d, z: origin.z + dir.z * d },
      collider: hit.collider,
    };
  };
}

/** Rays of a lying body: they start this much lower, under whatever it crawls
 * beneath, and still measure the distance from the body's centre. */
export function castFromBelow(cast: CastRay, drop: number): CastRay {
  return (origin, dir, length) => {
    const down = dir.y < -.5 ? drop : 0;
    const hit = cast({ x: origin.x, y: origin.y - drop, z: origin.z }, dir, length - down);
    return hit && { ...hit, distance: hit.distance + down };
  };
}

export const isWalkable = (hit: RayHit | null): hit is RayHit =>
  !!hit && hit.normal.y >= WALKABLE_NORMAL_Y;

/** Limit only the component into a wall. The pilot can still walk along it. */
export function brakeAtWall(
  world: RapierContext["world"], body: RapierRigidBody, filter: number,
  velocity: Vec3Like, cruise: number, brakeTime: number,
) {
  const speed = Math.hypot(velocity.x, velocity.z);
  if (speed < 1e-5) return false;
  // Sweep the real capsule so a low sill is detected before the pane behind it.
  const capsule = body.collider(0);
  const clearance = .03;
  const hit = world.castShape(
    capsule.translation(), capsule.rotation(), { x: velocity.x, y: 0, z: velocity.z },
    capsule.shape, 0, brakeTime / 2 + clearance / speed, false, undefined, filter, undefined, body,
  );
  if (!hit || hit.normal1.y >= WALKABLE_NORMAL_Y) return false;
  const { x, z } = hit.normal1;
  const length = Math.hypot(x, z);
  if (length < 1e-5) return false;
  const approach = -(velocity.x * x + velocity.z * z) / length;
  if (approach <= 0) return false;

  // v² = 2ad, where d is the remaining perpendicular distance to the surface.
  const gap = Math.max(0, hit.time_of_impact * approach - clearance);
  const limit = Math.sqrt(2 * cruise * gap / brakeTime);
  if (approach <= limit) return false;
  velocity.x += (approach - limit) * x / length;
  velocity.z += (approach - limit) * z / length;
  return true;
}

/**
 * Stop the capsule from being driven up a face too steep to walk on. Holding
 * a direction resets the horizontal speed every step, and a frictionless
 * capsule pressed into a 70° rock would otherwise ride it upward at several
 * times its walking pace. Removes the part of `velocity` going into such a
 * face, so the body slides along it. True when a steep face was in the way.
 */
export function slideAlongSteep(
  world: RapierContext["world"], body: RapierRigidBody, filter: number,
  velocity: Vec3Like, dt: number,
) {
  const speed = Math.hypot(velocity.x, velocity.z);
  if (speed < 1e-5) return false;
  const capsule = body.collider(0);
  const hit = world.castShape(
    capsule.translation(), capsule.rotation(), { x: velocity.x, y: 0, z: velocity.z },
    capsule.shape, 0, 2 * dt + .03 / speed, false, undefined, filter, undefined, body,
  );
  if (!hit || hit.normal1.y >= WALKABLE_NORMAL_Y) return false;
  const { x, z } = hit.normal1;
  const length = Math.hypot(x, z);
  if (length < 1e-5) return false;
  const into = -(velocity.x * x + velocity.z * z) / length;
  if (into <= 0) return false;
  velocity.x += x / length * into;
  velocity.z += z / length * into;
  return true;
}
