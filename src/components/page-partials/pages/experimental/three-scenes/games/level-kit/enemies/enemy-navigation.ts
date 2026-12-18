import type { RapierContext } from "@react-three/rapier";
import { Quaternion, Vector3 } from "three";
import { WALKABLE_NORMAL_Y } from "../../../character-controller/physics/ray-cast";
import type { GroundQuery } from "../../../character-controller/character-animation/foot-ik-core";
import { enemySpacing } from "./enemy-spacing";
import type { Encounter } from "./level-combat";

export const RADIUS = 0.36;
const CELL = 0.72;
const STEP = 0.38;
const DOWN = { x: 0, y: -1, z: 0 };
const UPRIGHT = new Quaternion();

export function enemyTerrain(
  { world, rapier }: Pick<RapierContext, "world" | "rapier">, filter: number,
  roster?: Pick<Encounter, "living" | "stalkers">,
) {
  const ray = new rapier.Ray(new Vector3(), DOWN);
  const origin = new Vector3(), travel = new Vector3();
  // Keep the bottom of the sweep above a climbable step. A downward
  // probe at the destination separately rejects cliffs and steep faces.
  const shape = new rapier.Capsule(0.55, RADIUS);
  const ground: GroundQuery = (x, z, fromY, length) => {
    ray.origin = origin.set(x, fromY, z);
    ray.dir = DOWN;
    const hit = world.castRayAndGetNormal(ray, length, true, undefined, filter);
    if (!hit) return null;
    const { x: nx, y: ny, z: nz } = hit.normal;
    return { y: fromY - hit.timeOfImpact, nx, ny, nz };
  };
  function step(p: Vector3, dx: number, dz: number, out: Vector3) {
    const floor = ground(p.x + dx, p.z + dz, p.y + STEP, STEP + 0.62);
    if (!floor || floor.ny < WALKABLE_NORMAL_Y) return false;
    origin.set(p.x, p.y + STEP + 0.55 + RADIUS, p.z);
    travel.set(dx, floor.y - p.y, dz);
    const hit = world.castShape(origin, UPRIGHT, travel, shape, 0, 1, false, undefined, filter);
    if (hit && hit.normal1.y < WALKABLE_NORMAL_Y) return false;
    out.set(p.x + dx, floor.y, p.z + dz);
    return true;
  }
  function clear(a: Vector3, b: Vector3) {
    const distance = travel.subVectors(b, a).length();
    ray.origin = a;
    ray.dir = travel.normalize();
    return distance < 0.001 || !world.castRay(ray, distance, true, undefined, filter);
  }
  // Sweep the whole upright hunter along each section of a proposed arc.
  // Use a little sole clearance so a flat take-off surface doesn't reject it.
  const hunter = new rapier.Capsule(0.9, RADIUS);
  function flightClear(a: Vector3, b: Vector3) {
    origin.copy(a).y += 1.34;
    travel.subVectors(b, a);
    return !world.castShape(origin, UPRIGHT, travel, hunter, 0, 1, true, undefined, filter);
  }
  return { ground, step, clear, flightClear, ...enemySpacing(step, roster) };
}

export type Terrain = ReturnType<typeof enemyTerrain>;
type Cell = { x: number; z: number; p: Vector3; cost: number; score: number; prev?: Cell };
const distance = (a: Vector3, b: Vector3) => Math.hypot(a.x - b.x, a.z - b.z);

/** Bounded local A* only when a direct step fails. Test each edge against
 * the live physics world, including diagonal shortcuts and moved props.
 * Return the path in reverse order so waypoints can be popped in place. */
export function detour(start: Vector3, goal: Vector3, terrain: Terrain) {
  const first: Cell = { x: 0, z: 0, p: start.clone(), cost: 0, score: distance(start, goal) };
  const open = [first];
  const costs = new Map<number, number>([[0, 0]]);
  let best = first;
  for (let expanded = 0; open.length && expanded < 110; expanded++) {
    let index = 0;
    for (let i = 1; i < open.length; i++) if (open[i].score < open[index].score) index = i;
    const at = open.splice(index, 1)[0];
    if (at.cost > costs.get(at.x * 512 + at.z)!) continue;
    if (distance(at.p, goal) < distance(best.p, goal)) best = at;
    if (distance(best.p, goal) < CELL) break;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      if (!dx && !dz) continue;
      const x = at.x + dx, z = at.z + dz, key = x * 512 + z;
      const cost = at.cost + CELL * (dx && dz ? Math.SQRT2 : 1);
      if ((costs.get(key) ?? Infinity) <= cost + 1e-6) continue;
      const p = new Vector3();
      if (!terrain.step(at.p, dx * CELL, dz * CELL, p)) continue;
      costs.set(key, cost);
      open.push({ x, z, p, cost, score: cost + 1.15 * distance(p, goal), prev: at });
    }
  }
  const route: Vector3[] = [];
  while (best.prev) {
    route.push(best.p);
    best = best.prev;
  }
  return route;
}
