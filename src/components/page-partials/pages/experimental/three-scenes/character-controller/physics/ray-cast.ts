import type { RapierRigidBody } from "@react-three/rapier";
import type { useRapier } from "@react-three/rapier";

/** Surfaces with normal.y above this are walkable (≈ 50°); steeper ones are walls. */
export const WALKABLE_NORMAL_Y = 0.64;
/** Below this normal.y the ground counts as a slope (≈ 4°) and movement follows it. */
export const FLAT_NORMAL_Y = 0.997;

export type Vec3Like = { x: number; y: number; z: number };
export type RayHit = { distance: number; normal: Vec3Like; point: Vec3Like };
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
    };
  };
}

export const isWalkable = (hit: RayHit | null): hit is RayHit =>
  !!hit && hit.normal.y >= WALKABLE_NORMAL_Y;
