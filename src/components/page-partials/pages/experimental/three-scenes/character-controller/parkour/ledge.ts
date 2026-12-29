import { Vector3 } from "three";
import type { ObstacleQuery } from "./obstacle";

/** An edge the hands can hold. */
export type Ledge = {
  /** On the edge, in front of the body: on the face, at the height of the top. */
  point: Vector3;
  /** Facing the wall. */
  yaw: number;
  /** There is a wall for the feet too. Otherwise the legs hang free. */
  braced: boolean;
  /** Natural rock is uneven: how much higher and deeper than `point` each hand holds. */
  left: Hold;
  right: Hold;
};
type Hold = { up: number; ahead: number };

const STEP = .1;
/** Half the way between the hands, with the palms. */
const HANDS = .3;
/** Each hand may be this much off the middle, up or into the wall. */
const UNEVEN = .08;
/** A steeper approach slides along the wall instead. */
const SQUARE = Math.cos(50 * Math.PI / 180);
/** Feet on the wall, this far under the edge. */
const FEET = [.75, 1.05];

/** `size`: of the body, 1 for the pilot, whose metres all the others are. */
type Search = { x: number; z: number; yaw: number; reach: number; low: number; high: number; want: number; size: number };

/** The edge nearest to the wanted height, straight ahead of a point in the air. */
function edgeAhead({ physics: { world, rapier }, filter, body }: ObstacleQuery, { x, z, yaw, reach, low, high, want }: Search): Ledge | undefined {
  const dir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  let best: Ledge | undefined;
  for (let y = low; y <= high; y += STEP) {
    const wall = world.castRayAndGetNormal(new rapier.Ray({ x, y, z }, dir), reach, true, undefined, filter, undefined, body);
    const owner = wall?.collider.parent();
    if (!wall || wall.timeOfImpact < .02 || (owner && !owner.isFixed()) || Math.abs(wall.normal.y) > .4) continue;
    const across = Math.hypot(wall.normal.x, wall.normal.z);
    if (-(wall.normal.x * dir.x + wall.normal.z * dir.z) / across < SQUARE) continue;
    const far = wall.timeOfImpact + .07, over = STEP + .05;
    const top = world.castRayAndGetNormal(new rapier.Ray({ x: x + dir.x * far, y: y + over, z: z + dir.z * far }, { x: 0, y: -1, z: 0 }), over + .02, true, undefined, filter, undefined, body);
    // A start inside the wall means that it goes on upwards.
    if (!top || top.timeOfImpact < .01 || top.normal.y < .8) continue;
    const height = y + over - top.timeOfImpact;
    if (best && Math.abs(height - want) >= Math.abs(best.point.y - want)) continue;
    best = {
      point: new Vector3(x + dir.x * wall.timeOfImpact, height, z + dir.z * wall.timeOfImpact),
      yaw: Math.atan2(-wall.normal.x, -wall.normal.z), braced: false, left: { up: 0, ahead: 0 }, right: { up: 0, ahead: 0 },
    };
  }
  return best;
}

/** The edge with room for both hands, the body and, if there is a wall, the feet. */
export function findLedge(query: ObstacleQuery, search: Search, shifts = [0, .12, -.12, .24, -.24]): Ledge | undefined {
  const { physics: { world, rapier }, filter, body } = query;
  const first = edgeAhead(query, search);
  if (!first) return;
  const { yaw } = first, { size } = search, dx = Math.sin(yaw), dz = Math.cos(yaw);
  const beside = (side: number) => edgeAhead(query, {
    x: first.point.x - dx * .4 + dz * side, z: first.point.z - dz * .4 - dx * side, yaw, reach: .65,
    low: first.point.y - .16, high: first.point.y + .16, want: first.point.y, size,
  });
  for (const shift of shifts) {
    const ledge = shift ? beside(shift) : first;
    if (!ledge) continue;
    const left = beside(shift + HANDS * size), right = left && beside(shift - HANDS * size);
    if (!left || !right) continue;
    ledge.yaw = yaw;
    const { point } = ledge;
    const hold = ({ point: { x, y, z } }: Ledge) => ({ up: y - point.y, ahead: (x - point.x) * dx + (z - point.z) * dz });
    ledge.left = hold(left);
    ledge.right = hold(right);
    // The body hangs midway between its hands. An arm makes up for a little more.
    const up = (ledge.left.up + ledge.right.up) / 2, ahead = (ledge.left.ahead + ledge.right.ahead) / 2;
    point.set(point.x + dx * ahead, point.y + up, point.z + dz * ahead);
    ledge.left = { up: ledge.left.up - up, ahead: ledge.left.ahead - ahead };
    ledge.right = { up: ledge.right.up - up, ahead: ledge.right.ahead - ahead };
    if (Math.abs(ledge.left.up) > UNEVEN || Math.abs(ledge.left.ahead) > UNEVEN) continue;
    const room = { x: point.x - dx * .4 * size, y: point.y - .85 * size, z: point.z - dz * .4 * size };
    if (world.intersectionWithShape(room, { x: 0, y: 0, z: 0, w: 1 }, new rapier.Capsule(.4 * size, .19 * size), undefined, filter, undefined, body)) continue;
    ledge.braced = FEET.every(down => world.castRay(new rapier.Ray({ x: point.x - dx * .3, y: point.y - down * size, z: point.z - dz * .3 },
      { x: dx, y: 0, z: dz }), .6, true, undefined, filter, undefined, body));
    return ledge;
  }
}

/** How far behind the edge a body can stand up, or undefined. */
export function standAbove({ physics: { world, rapier }, filter, body, support }: ObstacleQuery, { point, yaw }: Ledge, size: number) {
  const dx = Math.sin(yaw), dz = Math.cos(yaw);
  for (const inside of [.36, .24, .14]) {
    const at = { x: point.x + dx * inside, y: point.y + .3, z: point.z + dz * inside };
    const top = world.castRay(new rapier.Ray(at, { x: 0, y: -1, z: 0 }), .5, true, undefined, filter, undefined, body);
    if (!top || Math.abs(top.timeOfImpact - .3) > .12) continue;
    at.y = point.y + support + .12;
    if (!world.intersectionWithShape(at, { x: 0, y: 0, z: 0, w: 1 }, new rapier.Capsule(support - .1 - .24 * size, .24 * size), undefined, filter, undefined, body)) return inside;
  }
}
