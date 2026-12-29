import type { RapierContext } from "@react-three/rapier";
import type { RigidBody } from "@dimforge/rapier3d-compat";
import type { Vector3Like } from "three";

/** What stands in front of the player, measured from the soles. Metres. */
export type Obstacle = {
  /** Way over it, square to its face where the approach allows. */
  yaw: number;
  /** From the body's axis to the face. */
  face: number;
  height: number;
  /** Infinity: the top goes on past what was measured. */
  depth: number;
  /** Height of the ground this far along the way, or undefined over a drop. */
  ground: (along: number) => number | undefined;
};

export type ObstacleQuery = {
  physics: Pick<RapierContext, "world" | "rapier">;
  filter: number;
  body: RigidBody;
  /** Body centre and its height above the soles. */
  at: Vector3Like;
  support: number;
};

/** Heights of the rays that look for a face. */
const LEVELS = [.3, .5, .75, 1, 1.25];
/** Lower is a step the player walks up, higher is a wall. */
const LOWEST = .34, HIGHEST = 1.5;
const CEILING = HIGHEST + .25, DROP = 1.3, STEP = .08, FAR = 3;
/** A steeper approach than this slides along the face instead. */
const SQUARE = Math.cos(50 * Math.PI / 180);

/**
 * Measure the scenery ahead with rays, so every block, model or rock works
 * without a trigger volume of its own. Moving bodies are left alone: the way
 * over them would not stay where it was measured.
 */
export function findObstacle({ physics: { world, rapier }, filter, body, at, support }: ObstacleQuery, heading: number, reach: number): Obstacle | undefined {
  const feet = at.y - support;
  const look = (yaw: number, length: number) => {
    const dir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
    let best;
    for (const level of LEVELS) {
      const hit = world.castRayAndGetNormal(new rapier.Ray({ x: at.x, y: feet + level, z: at.z }, dir), length, true, undefined, filter, undefined, body);
      if (hit && Math.abs(hit.normal.y) < .5 && (!best || hit.timeOfImpact < best.timeOfImpact)) best = hit;
    }
    return best;
  };
  const seen = look(heading, reach);
  const owner = seen?.collider.parent();
  if (!seen || (owner && !owner.isFixed())) return;
  const across = Math.hypot(seen.normal.x, seen.normal.z);
  if (-(seen.normal.x * Math.sin(heading) + seen.normal.z * Math.cos(heading)) / across < SQUARE) return;
  // Square up to the face. Past its corner, keep the way the player goes.
  let yaw = Math.atan2(-seen.normal.x, -seen.normal.z);
  let front = look(yaw, reach);
  if (!front || front.collider.handle !== seen.collider.handle) {
    yaw = heading;
    front = seen;
  }
  const face = front.timeOfImpact, dx = Math.sin(yaw), dz = Math.cos(yaw);
  const ground = (along: number) => {
    const hit = world.castRay(new rapier.Ray({ x: at.x + dx * along, y: feet + CEILING, z: at.z + dz * along }, { x: 0, y: -1, z: 0 }), CEILING + DROP, true, undefined, filter, undefined, body);
    return hit ? CEILING - hit.timeOfImpact : undefined;
  };
  let height = 0, depth = Infinity;
  const edge = ground(face + .16) ?? 0;
  for (let along = .04; along < FAR; along += STEP) {
    const top = ground(face + along) ?? -DROP;
    if (top < height - .3) {
      depth = along - STEP / 2;
      break;
    }
    height = Math.max(height, top);
    if (height > HIGHEST) return;
  }
  // Stairs and leaning rocks rise gradually: those are walked or jumped.
  if (height < LOWEST || edge < height - .22) return;
  return { yaw, face, height, depth, ground };
}

/** Is there room for the body along the whole way and where it ends? */
export function clearWay({ physics: { world, rapier }, filter, body, at, support }: ObstacleQuery, o: Obstacle, end: number, rise: number) {
  const dir = { x: Math.sin(o.yaw), y: 0, z: Math.cos(o.yaw) };
  const upright = { x: 0, y: 0, z: 0, w: 1 };
  const feet = at.y - support;
  const over = { x: at.x, y: feet + o.height + .42, z: at.z };
  if (world.castShape(over, upright, dir, new rapier.Ball(.26), 0, end, true, undefined, filter, undefined, body)) return false;
  const stand = { x: at.x + dir.x * end, y: feet + rise + support + .12, z: at.z + dir.z * end };
  return !world.intersectionWithShape(stand, upright, new rapier.Capsule(support - .34, .26), undefined, filter, undefined, body);
}
