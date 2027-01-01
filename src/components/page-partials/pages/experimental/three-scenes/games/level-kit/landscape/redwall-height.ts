import { createNoise2D } from "simplex-noise";
import type { Vec3 } from "../level.types";

/** The valley under the wall, in metres. North is -Z, the player comes from +Z. */
export const REDWALL_SIZE: Vec3 = [520, 100, 640];
/** Foot of the gate, and the line of the wall through it: along `u` into the
 * distance, `n` points from the wall to the valley. */
export const GATE: [x: number, z: number] = [75, -5];
const TURN = 20 * Math.PI / 180;
export const WALL = { yaw: TURN, u: [-Math.sin(TURN), -Math.cos(TURN)], n: [-Math.cos(TURN), Math.sin(TURN)] } as const;
/** Wheel tracks from the eastern pass, by the hut, over the northern saddle. */
export const ROAD: [x: number, z: number][] = [[112, 172], [88, 138], [58, 116], [20, 106], [-24, 88], [-60, 34],
  [-84, -48], [-113, -138], [-146, -216], [-160, -312]];
/** The way the wheels really went: the same points on a smooth curve, a few metres apart. */
export const TRACK = smooth(ROAD, 12);
/** Off the road: into the garage, and the last drive of the truck that stands in the yard. */
export const SPURS = [
  smooth([[40, 96.6], [38.8, 100], [31, 104], [20, 105.4], [9, 102]], 8),
  smooth([[62.2, 102], [56, 105.3], [49, 109.4], [43, 112], [34, 110.2]], 8),
];
function smooth(points: [x: number, z: number][], parts: number) {
  const out: [x: number, z: number][] = [], at = (i: number) => points[Math.max(0, Math.min(points.length - 1, i))];
  for (let i = 0; i < points.length - 1; i++) for (let k = 0; k < parts; k++) {
    const t = k / parts, [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const on = (j: 0 | 1) => .5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3);
    out.push([on(0), on(1)]);
  }
  out.push(points[points.length - 1]);
  return out;
}
/** The post by the road. */
export const POST: [x: number, z: number] = [38, 90];
/** Floor of the ravine on the left. It climbs back to the crest in the south. */
export const RAVINE = -42;

const { sin, abs, hypot, max, min } = Math;
let seed = 90417;
const noise = createNoise2D(() => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296));
function rise(from: number, to: number, n: number) {
  const t = max(0, min(1, (n - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/** Metres from the face of the wall, positive in the valley. */
export const fromWall = (x: number, z: number) => (x - GATE[0]) * WALL.n[0] + (z - GATE[1]) * WALL.n[1];
/** Metres along the wall, zero at the gate. */
export const alongWall = (x: number, z: number) => (x - GATE[0]) * WALL.u[0] + (z - GATE[1]) * WALL.u[1];
/** A point `along` the wall and `out` from its face. */
export const atWall = (along: number, out: number): [x: number, z: number] =>
  [GATE[0] + along * WALL.u[0] + out * WALL.n[0], GATE[1] + along * WALL.u[1] + out * WALL.n[1]];

export function fromRoad(x: number, z: number) {
  let near = Infinity;
  for (let i = 1; i < TRACK.length; i++) {
    const [ax, az] = TRACK[i - 1], [bx, bz] = TRACK[i];
    // A segment is at most 8 m long.
    if (abs(x - ax) - 9 > near || abs(z - az) - 9 > near) continue;
    const dx = bx - ax, dz = bz - az;
    const t = max(0, min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    near = min(near, hypot(x - ax - t * dx, z - az - t * dz));
  }
  return near;
}

/** The brink of the ravine, west of the road all the way. */
export const brink = (z: number) => -58 - .29 * (200 - z) - 7 * sin(z * .047) - 4 * sin(z * .113 + 1);

export function redwallHeight(x: number, z: number) {
  const drift = noise(x * .031, z * .027), weather = noise(x * .011, z * .012);
  const wall = fromWall(x, z), road = fromRoad(x, z);
  // The road and the yard of the post are level.
  const open = min(rise(3, 15, road), rise(17, 34, hypot(x - POST[0], z - POST[1])));
  // A shallow bowl. Snow banks up against the wall, except before the gate.
  let h = (weather * 2.4 + drift * 1.1 + noise(x * .09, z * .12) * .22) * (.3 + .7 * open);
  h += 13 * rise(-120, -262, z);
  const along = alongWall(x, z), gate = rise(16, 38, abs(along));
  h += (1 - rise(2, 34, wall)) * (4.5 + 3.5 * noise(along * .021, 4)) * gate * rise(4, 24, road);
  h += 9 * (1 - rise(.1, 1, hypot((along - 118) / 52, (wall - 30) / 27))) * open;
  // Ploughed road: a flat bed, and the ridge the blade leaves on each side.
  h += (1 - open) * -.35 + .45 * rise(3, 6.5, road) * (1 - rise(6.5, 12, road)) * rise(14, 24, hypot(x - POST[0], z - POST[1]));
  // The crest the valley opens from.
  const crest = rise(128, 212, z) * (1 - rise(70, 118, x));
  h += 22 * crest - 5 * rise(228, 285, z);

  // Over the brink. The ravine narrows north and ramps back up in the south.
  const ramp = max(0, min(1, (z - 34) / 158));
  const bed = RAVINE + (h - RAVINE) * ramp + (1 - ramp) * (3.2 * drift + 10 * rise(-120, -280, z));
  const over = brink(z) - x + 5 * drift;
  h += (bed - h) * rise(0, 21, over);

  // Walls of the throat, then the rim. Both are too steep to climb.
  const throat = rise(226, 262, z);
  h += (rise(0, 9, abs(x - 2 * sin(z * .09)) - 9 - 2 * drift) * 27 + rise(6, 30, abs(x) - 9) * 26) * throat;
  const rim = max(-x - 226, abs(z) - 300, x - 236) + 4 * weather + 2 * drift;
  h += rise(-3, 13, rim) * (34 + 14 * weather);
  return h;
}
