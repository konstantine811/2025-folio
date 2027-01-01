import type { Shape } from "@dimforge/rapier3d-compat";
import { Vector3, type Vector3Like } from "three";
import type { ObstacleQuery } from "./obstacle";

const down = { x: 0, y: -1, z: 0 };
const upright = { x: 0, y: 0, z: 0, w: 1 };

function ray({ physics: { rapier, world }, body, filter }: ObstacleQuery, from: Vector3Like, dir: Vector3Like, reach: number) {
  return world.castRayAndGetNormal(new rapier.Ray(from, dir), reach, true, undefined, filter, undefined, body);
}
type Hit = NonNullable<ReturnType<typeof ray>>;
function vertical(hit: Hit | null, dir: Vector3Like) {
  return !!hit && Math.abs(hit.normal.y) < .15 && !hit.collider.isSensor() && (hit.collider.parent()?.isFixed() ?? true)
    && hit.normal.x * dir.x + hit.normal.z * dir.z < -.84;
}

/** Looking down +Z, left is +X. The heading follows the tangent of the actual collider. */
export type Side = 1 | -1;
export function beside(site: ObstacleQuery, yaw: number, side: Side, reach = 1.28) {
  const dir = { x: side * Math.cos(yaw), y: 0, z: -side * Math.sin(yaw) };
  const from = new Vector3().copy(site.at);
  const hit = ray(site, from, dir, reach);
  if (!hit || !vertical(hit, dir)) return;
  // A beam, railing or floating ledge cannot take a full stride.
  const high = ray(site, from.setY(site.at.y + .72), dir, reach);
  if (!high || !vertical(high, dir) || Math.abs(hit.timeOfImpact - high.timeOfImpact) > .14) return;
  return { side, distance: hit.timeOfImpact, yaw: Math.atan2(side * hit.normal.z, -side * hit.normal.x) };
}
export type Wall = NonNullable<ReturnType<typeof beside>>;

export const ENTRY_REACH = 1.6;
export function entryWall(site: ObstacleQuery, yaw: number, locked?: Side) {
  const left = locked !== 1 && beside(site, yaw, 1, ENTRY_REACH);
  const right = locked !== -1 && beside(site, yaw, -1, ENTRY_REACH);
  return left && (!right || left.distance < right.distance) ? left : right || undefined;
}

/** A wall may begin right at the lip. Only reserve the jump if there is a
 * clear run-up and a full stride of wall ahead. Contact is checked again
 * beside the actual body before starting the wall pose. */
export function upcomingWall(site: ObstacleQuery, yaw: number, speed: number) {
  const { at, physics: { world, rapier }, filter, body } = site;
  const dir = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const look = { ...site, at: new Vector3() };
  const reach = Math.min(2.8, speed * .45), count = Math.ceil(reach / .4);
  for (let i = 1; i <= count; i++) {
    const ahead = reach * i / count;
    look.at.copy(at).addScaledVector(dir, ahead);
    const wall = entryWall(look, yaw);
    if (wall) {
      look.at.x += Math.sin(wall.yaw) * .7;
      look.at.z += Math.cos(wall.yaw) * .7;
      if (!beside(look, wall.yaw, wall.side, ENTRY_REACH) ||
          world.castShape(at, upright, dir, new rapier.Capsule(.5, .27), 0, ahead, true, undefined, filter, undefined, body)) return;
      return wall.side;
    }
    if (floorNear(look, .32) === undefined) return;
  }
}

/** A chest-high face with a reachable lip, enough depth for the feet and a clear route over it. */
export function highEdge(site: ObstacleQuery, yaw: number) {
  const { at, support, physics: { world, rapier }, body, filter } = site;
  const feet = at.y - support;
  const dir = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const origin = new Vector3().copy(at);
  const front = ray(site, origin, dir, 3);
  if (!front || !vertical(front, dir)) return;
  const face = front.timeOfImpact;
  if (face < .32) return;
  const point = (z: number, h: number) => origin.clone().addScaledVector(dir, z).setY(feet + h);
  const top = ray(site, point(face + .12, 2.8), down, 1.1);
  if (!top || top.normal.y < .94 || top.collider.parent()?.isFixed() === false) return;
  const height = 2.8 - top.timeOfImpact;
  if (height < 1.85 || height > 2.58) return;
  // Check both palms and both feet, including on a diagonal approach.
  for (const x of [-.24, .24]) for (const z of [.13, .94]) {
    const p = point(face + z, height + .14);
    p.x += dir.z * x;
    p.z -= dir.x * x;
    const floor = ray(site, p, down, .24);
    if (!floor || floor.normal.y < .92 || floor.collider.parent()?.isFixed() === false) return;
  }
  const cast = (p: Vector3, way: Vector3Like, distance: number, shape: Shape) =>
    world.castShape(p, upright, way, shape, 0, distance, true, undefined, filter, undefined, body);
  if (cast(point(0, .36), dir, Math.max(0, face - .36), new rapier.Capsule(.01, .27)) ||
      cast(point(0, 1.15), dir, Math.max(0, face - .36), new rapier.Capsule(.45, .27)) ||
      cast(point(0, height + .98), dir, face + 1, new rapier.Capsule(.6, .29))) return;
  return { face, height, feet, origin, dir };
}
export type Edge = NonNullable<ReturnType<typeof highEdge>>;

export function floorNear(site: ObstacleQuery, reach: number) {
  const from = new Vector3().copy(site.at).setY(site.at.y - site.support + .42);
  const floor = ray(site, from, down, reach + .42);
  return floor && floor.normal.y > .68 ? from.y - floor.timeOfImpact : undefined;
}

/** Clearance for the trailing head/pack as well as the collision capsule on recovery. */
export function roomToRise(site: ObstacleQuery, yaw: number) {
  const { at, support, physics: { world, rapier }, body, filter } = site;
  const from = { x: at.x - Math.sin(yaw) * .54, y: at.y + .32, z: at.z - Math.cos(yaw) * .54 };
  const dir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  return !world.castShape(from, upright, dir, new rapier.Capsule(support - .51, .29), 0, .98, true, undefined, filter, undefined, body);
}
