// node_modules/.bin/esbuild scripts/level-kit-redwall.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import RAPIER from "@dimforge/rapier3d-compat";
import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import { readGlb } from "./glb-pack.mjs";
import { inPost, POST_ROOMS } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/redwall-post.ts";
import { redwall } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/redwall.ts";
import { buildDesert, desertLayout, deviceResolution } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/desert.ts";
import { atWall, brink, fromWall, redwallHeight, ROAD } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/redwall-height.ts";
import { readFileSync } from "node:fs";
import { readCrags } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/crag.ts";
import { rockGeometry } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/rock-geometry.ts";

await RAPIER.init();
const level = redwall();
assert.equal(new Set(level.objects.map(o => o.id)).size, level.objects.length);
assert(level.objects.every(o => [...o.position, ...o.rotation, ...o.scale].every(Number.isFinite)));
const terrain = level.objects.find(o => o.type === "glacier"), start = level.objects.find(o => o.type === "playerStart");
const { settings, width, depth } = desertLayout(terrain);

for (const touch of [false, true]) {
  const { heights, rows, cols } = buildDesert(width, depth, { ...settings, resolution: deviceResolution(settings.resolution, touch) }, 0, 0, "redwall");
  const dx = width / cols, dz = depth / rows, high = terrain.scale[1];
  const cell = (x, z) => Math.round((z / depth + .5) * rows) * (cols + 1) + Math.round((x / width + .5) * cols);
  const y = i => heights[(i % (cols + 1)) * (rows + 1) + Math.floor(i / (cols + 1))] * high;
  // Walk from node to node. Down any slope, up only what the hero can climb.
  const flood = (from, up = Math.tan(50 * Math.PI / 180)) => {
    const seen = new Uint8Array(heights.length), queue = [from];
    seen[from] = 1;
    while (queue.length) {
      const i = queue.pop(), c = i % (cols + 1), r = Math.floor(i / (cols + 1));
      for (const [a, b] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        if (c + a < 0 || c + a > cols || r + b < 0 || r + b > rows) continue;
        const j = i + a + b * (cols + 1);
        if (seen[j] || (y(j) - y(i)) / (a ? dx : dz) > up) continue;
        if (fromWall(((c + a) / cols - .5) * width, ((r + b) / rows - .5) * depth) < 1) continue;
        seen[j] = 1;
        queue.push(j);
      }
    }
    return seen;
  };
  const reached = flood(cell(start.position[0], start.position[2]));
  const places = { gate: atWall(0, 5), hut: [41, 102], road: ROAD.at(-2), plain: [-40, 20], ravine: [brink(0) - 45, 0] };
  for (const [name, at] of Object.entries(places)) assert(reached[cell(...at)], name + " is out of reach");
  assert(flood(cell(...places.ravine))[cell(...places.hut)], "no way back out of the ravine");
  const leaks = [];
  for (let i = 0; i < reached.length; i++) {
    const c = i % (cols + 1), r = Math.floor(i / (cols + 1));
    if (reached[i] && (!c || !r || c === cols || r === rows)) leaks.push([Math.round((c / cols - .5) * width), Math.round((r / rows - .5) * depth)]);
  }
  assert.equal(leaks.length, 0, "the edge of the land is open at " + leaks.slice(0, 12).join(" / "));
  console.log("PASS relief on a grid of", cols, "x", rows);
}

// Nothing solid stands at the start, on the way down, along the road or before the gate.
const file = readFileSync("public/3d-models/redwall/crags.bin");
const crags = readCrags(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
assert(crags.every(c => c.vertices.every(Number.isFinite) && c.indices.length > 1000));
/** A model as the game stands it: on the middle of its box. */
const models = new Map();
function solid(o) {
  let m = models.get(o.asset);
  if (!m) {
    const { doc, views } = readGlb("public" + o.asset), points = [], index = [], low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
    const visit = (i, parent) => {
      const n = doc.nodes[i], own = new Matrix4();
      if (n.matrix) own.fromArray(n.matrix); else own.compose(new Vector3(...(n.translation ?? [0, 0, 0])), new Quaternion(...(n.rotation ?? [0, 0, 0, 1])), new Vector3(...(n.scale ?? [1, 1, 1])));
      own.premultiply(parent);
      for (const { attributes, indices } of n.mesh === undefined ? [] : doc.meshes[n.mesh].primitives) {
        const a = doc.accessors[attributes.POSITION], k = doc.accessors[indices], first = points.length / 3, bytes = Uint8Array.from(views[a.bufferView]).buffer;
        const at = new Float32Array(bytes, a.byteOffset ?? 0, a.count * 3), ids = new ({ 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array })[k.componentType](Uint8Array.from(views[k.bufferView]).buffer, k.byteOffset ?? 0, k.count);
        for (let j = 0; j < a.count; j++) new Vector3().fromArray(at, j * 3).applyMatrix4(own).toArray().forEach((v, x) => { points.push(v); low[x] = Math.min(low[x], v); high[x] = Math.max(high[x], v); });
        for (const j of ids) index.push(first + j);
      }
      for (const c of n.children ?? []) visit(c, own);
    };
    for (const i of doc.scenes[doc.scene ?? 0].nodes) visit(i, new Matrix4());
    const middle = [(low[0] + high[0]) / 2, low[1], (low[2] + high[2]) / 2];
    models.set(o.asset, m = { points: points.map((v, i) => v - middle[i % 3]), index, middle });
  }
  return RAPIER.ColliderDesc.trimesh(Float32Array.from(m.points, (v, i) => v * o.scale[i % 3]), new Uint32Array(m.index));
}
const world = new RAPIER.World({ x: 0, y: 0, z: 0 }), owners = new Map();
for (const o of level.objects) {
  if (o.physics === "none" || !(["rocks", "box", "cylinder"].includes(o.type) || ["spruce", "cliff"].includes(o.landmark) || o.type === "stairs" || o.type === "glb")) continue;
  const [sx, sy, sz] = o.scale;
  let shape = o.type === "box" ? RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2) : RAPIER.ColliderDesc.cylinder(sy / 2, sx / 2);
  if (o.landmark === "spruce") shape = RAPIER.ColliderDesc.cylinder(3 * sy, .17 * sx);
  if (o.landmark === "cliff") {
    const { vertices, indices } = crags[o.variant ?? 0];
    shape = RAPIER.ColliderDesc.trimesh(vertices.map((p, i) => p * o.scale[i % 3]), indices);
  }
  if (o.type === "glb") shape = solid(o);
  if (o.type === "stairs") {
    // The kit stops bodies with the hull of the steps: a wedge that climbs to -Z.
    const [w, h, d] = [sx / 2, sy / 2, sz / 2];
    shape = RAPIER.ColliderDesc.convexHull(new Float32Array([-w, -h, d, w, -h, d, -w, -h, -d, w, -h, -d, -w, h, -d, w, h, -d]));
  }
  if (o.type === "rocks") {
    const { geometry, solidVertexCount, solidIndexCount } = rockGeometry(o.rock);
    shape = RAPIER.ColliderDesc.trimesh(Float32Array.from(geometry.attributes.position.array.subarray(0, 3 * solidVertexCount), (p, i) => p * o.scale[i % 3]),
      Uint32Array.from(geometry.index.array.subarray(0, solidIndexCount)));
  }
  const [x, y, z] = o.position;
  owners.set(world.createCollider(shape.setTranslation(x, y, z).setRotation(new Quaternion().setFromEuler(new Euler(...o.rotation)))).handle, o.name + " " + [x, z].map(Math.round));
}
world.step();
const routes = { entry: [[0, 276], [0, 240], [2, 206], [8, 160], [20, 106]], road: ROAD.slice(0, -1), gate: [[20, 106], [2, 70], [36, 34], atWall(0, 14), atWall(0, 3)] };
const problems = new Set();
for (const [name, path] of Object.entries(routes)) for (let i = 1; i < path.length; i++) {
  const [ax, az] = path[i - 1], [bx, bz] = path[i], steps = Math.ceil(Math.hypot(bx - ax, bz - az) / .5);
  for (let j = 0; j <= steps; j++) {
    const x = ax + (bx - ax) * j / steps, z = az + (bz - az) * j / steps;
    const hit = world.intersectionWithShape({ x, y: redwallHeight(x, z) + 1.5, z }, new Quaternion(), new RAPIER.Capsule(.6, .4));
    if (hit) problems.add(name + ": " + owners.get(hit.handle));
  }
}
assert.equal(problems.size, 0, [...problems].join(" / "));
console.log("PASS", level.objects.length, "objects, the ways to the post, the gate and the saddle are clear");

// Through the post: in by the gate, up to the gallery, over to the radio room, down the outer stairs, in by the wing and out again.
const rooms = [[0, -.4, 9], [0, 0, 5], [0, 0, 1], [.9, 0, -1.6], [6.8, 2.85, -1.6], [6.8, 2.85, -3.2], [-7.4, 2.85, -3.5], [-9.5, 2.85, -3.5], [-12, 2.85, 0], [-18.4, 2.85, 2.4], [-20.3, 2.85, 2.4], [-20.3, -.4, 8.6],
  [-11.2, -.5, 6.4], [-11.2, 0, 3.4], [-11.2, 0, .8], [-14, 0, .05], [-16, 0, .2], [-14, 0, .05], [-9.5, 0, .05], [-7.4, 0, .05], [-3, 0, 1], [-5, 0, 4.4], [-5, -.4, 7.5]];
const stuck = [], fits = new RAPIER.Capsule(.5, .3);
for (let i = 1; i < rooms.length; i++) {
  const a = rooms[i - 1], b = rooms[i], n = Math.ceil(Math.hypot(...a.map((v, k) => b[k] - v)) / .2);
  for (let j = 0; j <= n; j++) {
    const [x, y, z] = a.map((v, k) => v + (b[k] - v) * j / n), [wx, wy, wz] = inPost(x, y, z);
    // The floor under the feet: on the stairs the straight line of the way runs a little above or under it.
    const ray = world.castRay(new RAPIER.Ray({ x: wx, y: wy + 1, z: wz }, { x: 0, y: -1, z: 0 }), 2.2, true), floor = Math.max(redwallHeight(wx, wz), ray ? wy + 1 - ray.timeOfImpact : -Infinity);
    if (Math.abs(floor - wy) > .6) stuck.push(`${i}: floor ${(floor - wy).toFixed(2)} off at ${[x, y, z].map(v => v.toFixed(1))}`);
    const hit = world.intersectionWithShape({ x: wx, y: floor + 1.02, z: wz }, new Quaternion(), fits);
    if (hit) stuck.push(`${i}: ${owners.get(hit.handle)} at ${[x, y, z].map(v => v.toFixed(1))}`);
  }
}
assert.equal(stuck.length, 0, stuck.slice(0, 12).join("\n"));
// Nowhere does the snow come up through the floor of a room.
for (const [m, h] of POST_ROOMS) for (let i = -1; i <= 1; i += .1) for (let j = -1; j <= 1; j += .1) {
  const [x, y, z] = inPost(m[0] + h[0] * i, 0, m[2] + h[2] * j);
  assert(redwallHeight(x, z) < y - .02, "snow in the room at " + [m[0] + h[0] * i, m[2] + h[2] * j].map(v => v.toFixed(1)));
}
const shell = level.objects.find(o => o.asset?.endsWith("post-shell.glb"));
models.get(shell.asset).middle.forEach((v, i) => assert(Math.abs(v - [-6.825, -.9, .77][i]) < .01, "post.json has changed"));
console.log("PASS the post can be walked through");
