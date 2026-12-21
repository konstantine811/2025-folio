import type { RapierContext } from "@react-three/rapier";
import { Quaternion, Vector3 } from "three";
import { WALKABLE_NORMAL_Y } from "../../../character-controller/physics/ray-cast";
import type { GroundQuery } from "../../../character-controller/character-animation/foot-ik-core";
import { enemySpacing } from "./enemy-spacing";
import { NavGraph, type PathOptions } from "./enemy-pathfinding";
import type { Encounter } from "./level-combat";

export const RADIUS = 0.36;
const MARGIN = 0.15;
const STEP = 0.38;
const DOWN = { x: 0, y: -1, z: 0 };
const UPRIGHT = new Quaternion();

export function enemyTerrain(
  { world, rapier }: Pick<RapierContext, "world" | "rapier">, filter: number,
  roster?: Pick<Encounter, "guards" | "hunters">,
) {
  const ray = new rapier.Ray(new Vector3(), DOWN);
  const origin = new Vector3(), travel = new Vector3();
  // Keep the bottom of the sweep above a climbable step. A downward
  // probe at the destination separately rejects cliffs and steep faces.
  const shape = new rapier.Capsule(0.55, RADIUS);
  // Routes keep a margin from walls, so an actor a little off its waypoint
  // can still walk the next leg. Same sole height and top as `shape`.
  const wide = new rapier.Capsule(0.55 - MARGIN, RADIUS + MARGIN);
  const ground: GroundQuery = (x, z, fromY, length) => {
    ray.origin = origin.set(x, fromY, z);
    ray.dir = DOWN;
    const hit = world.castRayAndGetNormal(ray, length, true, undefined, filter);
    if (!hit) return null;
    const { x: nx, y: ny, z: nz } = hit.normal;
    return { y: fromY - hit.timeOfImpact, nx, ny, nz };
  };
  function step(p: Vector3, dx: number, dz: number, out: Vector3, margin = false) {
    const floor = ground(p.x + dx, p.z + dz, p.y + STEP, STEP + 0.62);
    if (!floor || floor.ny < WALKABLE_NORMAL_Y) return false;
    origin.set(p.x, p.y + STEP + 0.55 + RADIUS, p.z);
    travel.set(dx, floor.y - p.y, dz);
    const hit = world.castShape(origin, UPRIGHT, travel, margin ? wide : shape, 0, 1, false, undefined, filter);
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
  const graph = new NavGraph(step, ground, RADIUS, () => roster ? [roster.guards, roster.hunters] : []);
  return {
    ground, step, clear, flightClear, ...enemySpacing(step, roster),
    path: (start: Vector3, goal: Vector3, options?: PathOptions) => graph.plan(start, goal, options),
    wander: graph.wander.bind(graph),
    forgetLeap: graph.forgetLeap.bind(graph),
  };
}

export type Terrain = ReturnType<typeof enemyTerrain>;
