// node_modules/.bin/esbuild scripts/level-kit-leap.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
// The pilot from block to block over real Rapier boxes: which gaps are leapt, that the
// left foot comes down on the far one and stays there, and how the body arrives.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import RAPIER from "@dimforge/rapier3d-compat";
import { Group, Texture, Vector3 } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { Leap, LEAP_CLIPS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/parkour/leap.ts";
import { recordedPoser } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/parkour/recorded-pose.tsx";
import { obriiPilotRig } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/obrii-pilot-rig.ts";
import { SCENERY_GROUPS, SCENERY_QUERY, groups } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/physics-layers.ts";

globalThis.self ??= globalThis;
const warn = console.warn;
console.warn = (...a) => /Rapier|deprecated|FBXLoader|polygon|skinning/i.test(String(a[0])) || warn(...a);
await RAPIER.init();
const buffer = path => { const b = readFileSync("public" + path); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
for (const name of ["skip-textures", "EXT_texture_webp", "KHR_texture_basisu"]) loader.register(() => ({ name, loadTexture: async () => new Texture() }));
const { scene } = await loader.parseAsync(buffer(obriiPilotRig.modelPath), "");
const fbx = urls => { const read = new Map(); return Object.values(urls).map(u => read.get(u) ?? (read.set(u, new FBXLoader().parse(buffer(u), "")), read.get(u))); };
const poser = recordedPoser(scene, { urls: LEAP_CLIPS }, fbx(LEAP_CLIPS));
const SUPPORT = obriiPilotRig.centre, dt = 1 / 60;
const root = new Group();
root.add(scene);
root.scale.setScalar(obriiPilotRig.scale);
root.updateMatrixWorld(true);
const bone = (name, out = new Vector3()) => root.getObjectByName("mixamorig" + name).getWorldPosition(out);


/** Blocks along z: [near face, far face, top]. The pilot stands on the first at z = 0. */
function course(blocks, { speed = 0, extra = [] } = {}) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = dt;
  const box = (x, y, z, w, h, d) => world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, y, z).setCollisionGroups(SCENERY_GROUPS), world.createRigidBody(RAPIER.RigidBodyDesc.fixed()));
  box(0, -.1, 0, 60, .2, 60);
  for (const [near, far, top] of blocks) box(0, top / 2, (near + far) / 2, 1.2, top, far - near);
  for (const [x, y, z, w, h, d] of extra) box(x, y, z, w, h, d);
  const floor = blocks[0][2];
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, floor + SUPPORT, 0).lockRotations().setGravityScale(3));
  world.createCollider(RAPIER.ColliderDesc.capsule(obriiPilotRig.capsuleHalfHeight, obriiPilotRig.capsuleRadius).setCollisionGroups(groups(0, [1, 2])), body);
  world.step();
  body.setTranslation({ x: 0, y: floor + SUPPORT, z: 0 }, true);
  body.setLinvel({ x: 0, y: 0, z: speed }, true);
  const leap = new Leap();
  leap.motions = poser.motions;
  leap.scale = poser.scale(root);
  const query = () => ({ physics: { rapier: RAPIER, world }, filter: SCENERY_QUERY, body, at: body.translation(), support: SUPPORT });
  const seen = { jump: 0, slide: 0, reach: 0, foot: Infinity, sunk: 0 };
  let before, planted;
  const go = (seconds, pace = 0, jump = false) => {
    for (let t = 0; t < seconds - 1e-6; t += dt) {
      leap.step(dt, pace, jump);
      world.step();
      const { x, y, z } = body.translation();
      root.position.set(x, y - SUPPORT, z);
      root.updateMatrixWorld(true);
      poser.restore();
      leap.show(dt);
      poser.apply(root, leap, false);
      root.updateMatrixWorld(true);
      if (!leap.active) { before = undefined; continue; }
      const hips = bone("Hips"), foot = bone("LeftFoot");
      if (before && leap.since > .15) seen.jump = Math.max(seen.jump, hips.distanceTo(before) - leap.speed * dt);
      before = hips;
      if (leap.time > .1 && leap.time < .6) seen.reach = Math.max(seen.reach, foot.z - hips.z);
      if (leap.time >= .6) {
        planted ??= foot;
        seen.slide = Math.max(seen.slide, Math.hypot(foot.x - planted.x, foot.z - planted.z));
        seen.foot = foot;
      }
    }
  };
  return { leap, body, go, seen, begin: (yaw = 0) => leap.begin(query(), { yaw, speed }), at: () => body.translation(), free: () => world.free() };
}
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a.toFixed(3)} instead of ${b}`);

const H = 2.4;
let runs = 0;
for (const [gap, rise, speed, pace, back = .7] of [
  [1.2, 0, 0, 0], [1.2, .3, 0, 0], [.6, 0, 0, 0], [1.2, -.8, 0, 0], [1.2, .9, 0, 0],
  [1.2, 0, 2, 2], [1.2, .3, 2, 2], [1.8, 0, 2, 2], [1.2, 0, 2, 0],
  [1.3, 0, 5, 5], [3, 0, 5, 5], [3, .6, 5, 5], [3, -1.2, 5, 5], [2, 0, 5, 0], [2.5, 0, 5, 5, 1.8],
]) {
  const what = `gap ${gap}, ${rise} higher, at ${speed} m/s`, y = course([[-2, back, H], [back + gap, back + gap + 2.4, H + rise]], { speed });
  assert.ok(y.begin(), what + ": no leap");
  for (let t = 0; y.leap.active && t < 2; t += dt) y.go(dt, pace);
  assert.ok(!y.leap.active, what + ": never lands");
  if (process.env.INFO) console.log(what.padEnd(40), JSON.stringify(y.seen, (k, v) => typeof v === "number" ? +v.toFixed(3) : v));
  else {
    const { jump, slide, reach, foot } = y.seen;
    near(foot.y - H - rise, .1, .05, what + ": sole on the block");
    assert.ok(foot.z > back + gap + .08 && foot.z < back + gap + .35, `${what}: foot at ${foot.z - back - gap} past the edge`);
    assert.ok(slide < .02, `${what}: the foot slides ${slide}`);
    assert.ok(reach > .5, `${what}: the leg reaches out only ${reach}`);
    assert.ok(jump < .08, `${what}: the body jumps ${jump} in a frame`);
  }
  if (!pace) {
    y.go(.8);
    near(y.at().y - SUPPORT, H + rise, .06, what + ": standing");
    near(y.at().z, back + gap + .25, .3, what + ": place on the block");
    assert.equal(y.leap.weight(), 0);
  }
  y.free();
  runs++;
}
// What is left to the plain jump and the other moves.
for (const [why, blocks, options] of [
  ["no gap", [[-2, 6, H]]], ["a low step down", [[-2, .7, .4]]], ["an edge to catch", [[-2, .7, 1.3], [3, 5, 2.9]], { speed: 5 }], ["too high", [[-2, .7, H], [1.9, 4, H + 1.4]]],
  ["a wall between", [[-2, .7, H], [1.9, 4, H]], { extra: [[0, 3, 1.3, 2, 6, .2]] }],
  ["a ceiling", [[-2, .7, H], [1.9, 4, H]], { extra: [[0, H + 1.5, 2.6, 3, .3, 2]] }],
]) assert.equal(course(blocks, options).begin(), false, why);
// A block out of reach: down between the two.
for (const [far, speed] of [[4, 0], [7, 5]]) {
  const y = course([[-2, .7, H], [far, far + 2, H]], { speed });
  assert.ok(y.begin() && y.leap.gap.fall, "out of reach at " + speed);
}
// Down to the floor from a height: off the edge, the leg out, a real fall and a landing on that foot.
for (const [height, speed, pace, back = .5] of [[.8, 0, 0], [1.2, 0, 0, 1.1], [1.4, 2, 2], [2.4, 0, 0], [2.4, 2, 2, 1.2], [1.2, 5, 5], [2.4, 5, 5, 2], [2.4, 5, 0]]) {
  const what = `down ${height} at ${speed} m/s`, y = course([[-2, back, height]], { speed });
  assert.ok(y.begin(), what + ": no leap");
  let low = Infinity, sole = Infinity, dip = 0, air = 0, stand = 0;
  const watch = () => {
    for (const side of ["Left", "Right"]) low = Math.min(low, bone(side + "Foot").y);
    if (y.leap.active && y.leap.time >= .6) { sole = Math.min(sole, Math.abs(bone("LeftFoot").y - .1)); dip = Math.max(dip, stand - bone("Hips").y); }
    if (y.leap.falling) { air += dt; stand = bone("Hips").y; }
  };
  for (let t = 0; y.leap.active && t < 2; t += dt) { y.go(dt, pace); watch(); }
  assert.ok(!y.leap.active, what + ": never lands");
  const { slide, reach, jump } = y.seen;
  if (process.env.INFO) console.log(what.padEnd(40), JSON.stringify({ low, sole, dip, air, slide, reach, jump, foot: y.seen.foot.z - back }, (k, v) => typeof v === "number" ? +v.toFixed(3) : v));
  else {
    assert.ok(low > .02, `${what}: a foot goes to ${low}`);
    assert.ok(sole < .04 && y.seen.foot.z > back + .2, `${what}: the foot is not on the floor`);
    assert.ok(slide < .02, `${what}: the foot slides ${slide}`);
    assert.ok(reach > .5, `${what}: the leg reaches out only ${reach}`);
    assert.ok(dip > .05, `${what}: the knees take nothing up`);
    near(air, Math.sqrt(.8 / 29.43) + Math.sqrt(2 * (height + .4) / 29.43), .04, what + ": seconds in the air");
  }
  if (!pace) {
    y.go(.8);
    near(y.at().y - SUPPORT, 0, .06, what + ": standing");
    assert.equal(y.leap.weight(), 0);
  }
  y.free();
  runs++;
}
{ // From high up the body is let go in the air with its speed, and the fall counts from the top.
  const y = course([[-2, .5, 5]], { speed: 5 }), top = y.at().y;
  assert.ok(y.begin());
  while (y.leap.active) { if (y.leap.falling) near(y.leap.top(y.at().y), top + .4, .01, "top of the fall"); y.go(dt, 5); }
  assert.ok(y.at().y > 3 && y.body.linvel().y < -6 && y.body.linvel().z > 4.5 && y.body.gravityScale() === 3, "let go in the air");
}
{ // A strike from above takes the body as soon as it is past the edge.
  const y = course([[-2, .5, 2.4]], { speed: 5 });
  assert.ok(y.begin());
  y.leap.yields = () => true;
  while (y.leap.active) y.go(dt, 5);
  assert.ok(y.at().z > .85 && y.at().z < 1.1 && y.at().y > 2.4, "past the edge and still high");
}
{ // A little off the line still finds the block, and a second press leads on to the next.
  const y = course([[-2, .7, H], [1.9, 4.1, H]], { speed: 2 });
  assert.ok(y.begin(.25));
  y.go(.2, 2, true); y.go(.1, 2); y.go(.05, 2, true);
  assert.equal(y.leap.takeQueued(), false);
  while (y.leap.active) y.go(dt, 2);
  assert.equal(y.leap.takeQueued(), true);
  assert.equal(y.leap.takeQueued(), false);
}
console.log("PASS", runs, "leaps from block to block and down to the floor");
