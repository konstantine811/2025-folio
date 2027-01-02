// node_modules/.bin/esbuild scripts/level-kit-truck.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import RAPIER from "@dimforge/rapier3d-compat";
import { Euler, Quaternion, Vector3 } from "three";
import { TRUCK, TruckDrive } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/vehicle/truck-drive.ts";
import { readFileSync } from "node:fs";
import { mixLoops, TruckEngine } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/vehicle/truck-engine.ts";
import { TRUCK_TAKES } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/audio/truck-voice.ts";
import { redwallHeight, ROAD } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/redwall-height.ts";

await RAPIER.init();
const DT = 1 / 60, xyz = ([x, y, z]) => ({ x, y, z });
export function truck(world, at, turn = new Quaternion()) {
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(...at).setRotation(turn));
  TRUCK.hull.forEach(({ half, at }, i) => {
    const shape = RAPIER.ColliderDesc.cuboid(...half).setTranslation(...at).setDensity(0);
    if (!i) shape.setMassProperties(TRUCK.mass, xyz(TRUCK.balance.map((v, k) => v - at[k])), xyz(TRUCK.inertia), { x: 0, y: 0, z: 0, w: 1 });
    world.createCollider(shape, body);
  });
  return { body, drive: new TruckDrive(world, body) };
}
const flat = () => {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.createCollider(RAPIER.ColliderDesc.cuboid(900, 1, 900).setTranslation(0, -1, 0));
  return world;
};
const upright = body => new Vector3(0, 1, 0).applyQuaternion(new Quaternion().copy(body.rotation())).y;
const run = (world, { drive, body }, seconds, pedals, each) => {
  for (let i = 0; i < seconds / DT; i++) { drive.step(DT, pedals); world.step(); each?.(i * DT, body); }
};
const go = { gas: 1, turn: 0, brake: false }, coast = { gas: 0, turn: 0, brake: false };

{
  const world = flat(), t = truck(world, [0, 0, 0]);
  run(world, t, 3);
  const at = t.body.translation();
  console.log("rest: y", at.y.toFixed(3), "hubs", t.drive.wheels.map(w => w.y.toFixed(3)).join(" "), "drift", Math.hypot(at.x, at.z).toFixed(3));
  assert(Math.abs(at.y) < .05 && Math.hypot(at.x, at.z) < .05, "does not stand as the model does");
  let to10;
  run(world, t, 12, go, time => { if (!to10 && t.drive.speed > 10) to10 = time; });
  console.log("10 m/s after", to10?.toFixed(1), "s, top", t.drive.speed.toFixed(1), "m/s, aside", t.body.translation().x.toFixed(2), "ahead", t.body.translation().z.toFixed(0));
  assert(t.body.translation().z > 60 && Math.abs(t.body.translation().x) < 1, "does not go straight on");
  assert(to10 > 2 && to10 < 6.5 && t.drive.speed < 18);
  const from = t.body.translation().z;
  let stopped;
  run(world, t, 6, { gas: -1, turn: 0, brake: false }, time => { if (!stopped && t.drive.speed < .3) stopped = [time, t.body.translation().z - from]; });
  console.log("stops in", stopped?.map(v => v.toFixed(1)).join(" s / "), "m, then backs at", t.drive.speed.toFixed(1));
  assert(stopped && stopped[1] < 40 && t.drive.speed < -2 && t.drive.speed > -6);
}
for (const turn of [1, -1]) {
  // A full lock at any speed slides. It never rolls over, and left is left.
  const world = flat(), t = truck(world, [0, 0, 0]);
  run(world, t, 8, go);
  const x = t.body.translation().x;
  let low = 1;
  run(world, t, 4, { gas: 1, turn, brake: false }, () => { low = Math.min(low, upright(t.body)); });
  run(world, t, 3, { gas: 1, turn: -turn, brake: true }, () => { low = Math.min(low, upright(t.body)); });
  console.log("bend", turn, "x", (t.body.translation().x - x).toFixed(1), "lowest upright", low.toFixed(3));
  assert(low > .96, "rolls over in a bend");
  const slow = flat(), s = truck(slow, [0, 0, 0]);
  run(slow, s, 2, go);
  run(slow, s, 3, { gas: .4, turn, brake: false });
  const nose = new Vector3(0, 0, 1).applyQuaternion(new Quaternion().copy(s.body.rotation()));
  assert(s.body.translation().x * turn > .5, "turns the wrong way");
  console.log("  slow: x", s.body.translation().x.toFixed(1), "nose", nose.x.toFixed(2), nose.z.toFixed(2));
}
{
  // Let go on a slope of ten degrees it stays where it was parked.
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }), tilt = new Quaternion().setFromEuler(new Euler(.17, 0, 0));
  world.createCollider(RAPIER.ColliderDesc.cuboid(90, 1, 90).setTranslation(0, -1, 0).setRotation(tilt));
  const t = truck(world, [0, .05, 0], tilt);
  run(world, t, 1);
  const a = { ...t.body.translation() };
  run(world, t, 4);
  const b = t.body.translation();
  console.log("slope drift", Math.hypot(a.x - b.x, a.z - b.z).toFixed(3));
  assert(Math.hypot(a.x - b.x, a.z - b.z) < .15, "rolls away from the parking place");
}
{
  // On its side it gets up by itself.
  const world = flat(), t = truck(world, [0, 2, 0], new Quaternion().setFromEuler(new Euler(0, 0, 1.6)));
  run(world, t, 7, coast);
  assert(upright(t.body) > .97, "stays on its side");
}
{
  // Along the real road, from the post to the gate side, steering by the next point.
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }), W = 520, D = 640, step = 1.3, nx = Math.round(W / step), nz = Math.round(D / step), heights = new Float32Array((nx + 1) * (nz + 1));
  for (let c = 0; c <= nx; c++) for (let r = 0; r <= nz; r++) heights[c * (nz + 1) + r] = redwallHeight((c / nx - .5) * W, (r / nz - .5) * D);
  world.createCollider(RAPIER.ColliderDesc.heightfield(nz, nx, heights, { x: W, y: 1, z: D }));
  const way = ROAD.slice(2), yaw = Math.atan2(way[1][0] - way[0][0], way[1][1] - way[0][1]);
  const t = truck(world, [way[0][0], redwallHeight(...way[0]) + .4, way[0][1]], new Quaternion().setFromEuler(new Euler(0, yaw, 0)));
  let next = 1, worst = 1, air = 0, fast = 0, time = 0;
  for (; time < 120 && next < way.length - 1; time += DT) {
    const at = t.body.translation(), [x, z] = way[next];
    if (Math.hypot(x - at.x, z - at.z) < 9) { next++; continue; }
    const nose = new Vector3(0, 0, 1).applyQuaternion(new Quaternion().copy(t.body.rotation())), want = Math.atan2(x - at.x, z - at.z) - Math.atan2(nose.x, nose.z);
    const turn = Math.max(-1, Math.min(1, 2 * Math.atan2(Math.sin(want), Math.cos(want))));
    t.drive.step(DT, { gas: t.drive.speed < (Math.abs(turn) > .5 ? 6 : 13) ? 1 : 0, turn, brake: false });
    world.step();
    worst = Math.min(worst, upright(t.body)); fast = Math.max(fast, t.drive.speed);
    if (t.drive.wheels.every(w => !w.ground)) air += DT;
  }
  console.log("road: point", next, "of", way.length - 1, "in", time.toFixed(0), "s, top", fast.toFixed(1), "lowest upright", worst.toFixed(2), "in the air", air.toFixed(1), "s");
  assert.equal(next, way.length - 1, "does not get along the road");
  assert(worst > .8);
}
{
  // The engine one hears: revs climb in every gear, fall at each change, and come down to idle at rest.
  const engine = new TruckEngine(), gears = [];
  let v = 0, top = 0, last = 0, falls = 0;
  for (let t = 0; t < 14; t += DT) {
    v += 3.2 * (1 - (v / 17) ** 2) * DT;
    engine.step(DT, v, 1);
    if (gears.at(-1) !== engine.gear) gears.push(engine.gear);
    if (engine.revs < last - 8 && !falls) falls = 1;
    top = Math.max(top, engine.revs); last = engine.revs;
  }
  assert.deepEqual(gears, [0, 1, 2, 3]);
  assert(top > 2200 && top < 2900 && falls && engine.load > .9, "revs " + top);
  for (let t = 0; t < 6; t += DT) engine.step(DT, v = Math.max(0, v - 5 * DT), 0);
  assert(engine.gear === 0 && Math.abs(engine.revs - 890) < 15 && engine.load < .01);
  for (let t = 0; t < 2; t += DT) engine.step(DT, -3, -1);
  assert(engine.gear === 0 && engine.load > .9, "backs without load");
  // Two neighbours at most, as loud together as one alone, and never bent out of their own voice.
  for (let revs = 890; revs <= 2850; revs += 20) {
    const heard = mixLoops(revs).filter(loop => loop.gain > 0);
    assert(heard.length <= 2 && Math.abs(heard.reduce((sum, { gain }) => sum + gain ** 2, 0) - 1) < 1e-6, revs + " rpm");
    assert(heard.every(({ rate }) => rate > .6 && rate < 1.65));
  }
  const file = readFileSync("public/sound/level-kit/truck.flac"), info = file.readBigUInt64BE(18), seconds = Number(info & 0xfffffffffn) / Number(info >> 44n);
  const takes = Object.values(TRUCK_TAKES).sort((a, b) => a[0] - b[0]);
  takes.forEach(([start, size], i) => assert(start + size < (takes[i + 1]?.[0] ?? seconds), "sounds overlap in truck.flac"));
}
console.log("PASS truck");
