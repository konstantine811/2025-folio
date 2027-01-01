// node_modules/.bin/esbuild scripts/level-kit-hang.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
// The pilot on edges over real Rapier blocks: what the hands can hold, that they
// stay on it, that the body never jumps, and where each key leads.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import RAPIER from "@dimforge/rapier3d-compat";
import { Group, Texture, Vector3 } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { Hang, HANG_CLIPS, MIRRORED } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/parkour/hang.ts";
import { Landing, LANDING_CLIPS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/parkour/landing.ts";
import { recordedPoser } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/parkour/recorded-pose.tsx";
import { obriiPilotRig } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/obrii-pilot-rig.ts";
import { rockGeometry } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/rock-geometry.ts";
import { rockSettings } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/rocks.ts";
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
const poser = recordedPoser(scene, { urls: HANG_CLIPS, mirrored: MIRRORED }, fbx(HANG_CLIPS));
const falls = recordedPoser(scene, { urls: LANDING_CLIPS }, fbx(LANDING_CLIPS));
const SUPPORT = obriiPilotRig.centre, dt = 1 / 60;
const root = new Group();
root.add(scene);
root.scale.setScalar(obriiPilotRig.scale);
root.updateMatrixWorld(true);
const bone = (name, out = new Vector3()) => root.getObjectByName("mixamorig" + name).getWorldPosition(out);
const IDLE = { side: 0, up: false, down: false, jump: false };

function yard(blocks, at = [0, 0, -.8]) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = dt;
  const box = (x, y, z, w, h, d) => world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, y, z).setCollisionGroups(SCENERY_GROUPS), world.createRigidBody(RAPIER.RigidBodyDesc.fixed()));
  box(0, -.1, 0, 60, .2, 60);
  // x of the middle, height of the top, width; front face at z = 0
  for (const [x, top, w, h = top, d = 1] of blocks) box(x, top - h / 2, d / 2, w, h, d);
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(at[0], at[1] + SUPPORT, at[2]).lockRotations().setGravityScale(3));
  world.createCollider(RAPIER.ColliderDesc.capsule(obriiPilotRig.capsuleHalfHeight, obriiPilotRig.capsuleRadius).setCollisionGroups(groups(0, [1, 2])), body);
  world.step();
  body.setTranslation({ x: at[0], y: at[1] + SUPPORT, z: at[2] }, true);
  body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  root.rotation.y = 0;
  const hang = new Hang();
  hang.motions = poser.motions;
  hang.scale = poser.scale(root);
  const query = () => ({ physics: { rapier: RAPIER, world }, filter: SCENERY_QUERY, body, at: body.translation(), support: SUPPORT });
  const worst = { hand: 0, jump: 0, both: 0 };
  let before;
  /** Hold the keys for some seconds. */
  const go = (seconds, input = {}) => {
    for (let t = 0; t < seconds - 1e-6; t += dt) {
      root.rotation.y = hang.step(dt, { ...IDLE, ...input }) ?? root.rotation.y;
      world.step();
      const { x, y, z } = body.translation();
      root.position.set(x, y - SUPPORT, z);
      root.updateMatrixWorld(true);
      poser.restore();
      hang.show(dt);
      poser.apply(root, hang, false);
      root.updateMatrixWorld(true);
      if (!hang.active) { before = undefined; continue; }
      const hips = bone("Hips");
      if (before && hang.age > .2) worst.jump = Math.max(worst.jump, hips.distanceTo(before));
      before = hips;
      // Hand over hand: one of the two is always on an edge, and the drawn wrist is where it should be.
      if (hang.over) worst.both = Math.max(worst.both, Math.min(...["Left", "Right"].map(side => {
        const wrist = bone(side + "Hand");
        return Math.min(...[hang.ledge, hang.next].map(({ point, yaw, [side.toLowerCase()]: own }) => Math.max(Math.abs(wrist.y - point.y - own.up + .12),
          Math.abs((point.x - wrist.x) * Math.sin(yaw) + (point.z - wrist.z) * Math.cos(yaw) + own.ahead - .06))));
      })));
      if (hang.clip === "braced" || hang.clip === "free") for (const side of ["Left", "Right"]) {
        const wrist = bone(side + "Hand"), { point, yaw } = hang.ledge, own = hang.ledge[side.toLowerCase()];
        worst.hand = Math.max(worst.hand, Math.abs(wrist.y - point.y - own.up + .12),
          Math.abs((point.x - wrist.x) * Math.sin(yaw) + (point.z - wrist.z) * Math.cos(yaw) + own.ahead - .06));
      }
    }
  };
  const tap = (input, wait = 1.6) => { go(.05, input); go(wait); };
  return { world, body, hang, go, tap, query, worst, begin: (air = false) => hang.begin(query(), { yaw: 0, speed: 0, air }), at: () => body.translation() };
}
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a.toFixed(3)} instead of ${b}`);
const sound = (y, what, most = .06) => {
  assert.ok(y.worst.hand < most, `${what}: a hand is ${y.worst.hand.toFixed(3)} off the edge`);
  assert.ok(y.worst.both < Math.max(.1, most * 1.6), `${what}: both hands are off the edge, by ${y.worst.both.toFixed(3)}`);
  assert.ok(y.worst.jump < .16, `${what}: the body jumps ${y.worst.jump.toFixed(3)} in a frame`);
};

// Too low and too high are left to the other moves and the plain jump.
for (const [top, held] of [[1, false], [1.6, true], [2.2, true], [2.6, true], [3, true], [3.6, true], [4, false]]) assert.equal(yard([[0, top, 5]]).begin(), held, `edge at ${top}`);
// A roof over the head keeps the hands from an edge above it.
{ const y = yard([[0, 3.4, 5]]);
  y.world.createCollider(RAPIER.ColliderDesc.cuboid(2, .1, .3).setTranslation(0, 2.5, -.8).setCollisionGroups(SCENERY_GROUPS));
  y.world.step();
  assert.equal(y.begin(), false, "through a roof"); }
// No room for both hands.
assert.equal(yard([[0, 2.2, .4]]).begin(), false);

for (const top of [1.6, 2.2, 2.6, 3, 3.6]) {
  const y = yard([[0, top, 5]]);
  assert.ok(y.begin());
  y.go(1.3);
  assert.equal(y.hang.clip, "braced");
  y.go(.9, { side: 1 }); y.go(.9);
  near(y.at().x, .56 * 2, .6, "way along the edge");
  sound(y, "edge at " + top);
  y.tap({ up: true });
  assert.equal(y.hang.active, false);
  near(y.at().y - SUPPORT, top, .1, "standing on top");
  assert.ok(y.at().z > .2);
}
{ // On top the feet stay where they are set down: no slide in the crouch, small steps out of it.
  const y = yard([[0, 2.2, 5]]);
  y.begin(); y.go(1.3); y.go(dt, { up: true });
  const last = {};
  let slid = 0, stood = false;
  for (let t = 0; t < 1.8; t += dt) {
    y.go(dt);
    if (y.hang.active && y.hang.time < 1.06) continue;
    stood ||= !y.hang.active;
    for (const side of ["Left", "Right"]) {
      const toe = bone(side + "ToeBase"), was = last[side];
      const planted = y.hang.active || y.hang.foothold(side.toLowerCase()) === 1;
      if (was && planted) slid += Math.hypot(toe.x - was.x, toe.z - was.z);
      last[side] = toe;
    }
  }
  assert.ok(stood && slid < .07, `feet slide ${slid.toFixed(3)} on top`);
}
{ // The end of the edge stops the hands when the next face is too narrow to hold.
  const y = yard([[0, 2.2, 2, 2.2, .4]]);
  y.begin(); y.go(1.3); y.go(5, { side: -1 });
  assert.ok(y.hang.active && y.at().x > -.8 && y.at().x < -.3, "stops at " + y.at().x);
}
for (const side of [1, -1]) { // Round the outer corners, all the way about the box, and up at the end.
  const y = yard([[0, 2.4, 2.4, 2.4, 2]]), faces = new Set();
  let inside = -9;
  y.begin(); y.go(1.3);
  for (let t = 0; t < 30; t += .1) {
    y.go(.1, { side });
    faces.add(Math.round(y.hang.ledge.yaw / (Math.PI / 2) + 8) % 4);
    const hips = bone("Hips");
    inside = Math.max(inside, Math.min(1.2 - Math.abs(hips.x), 1 - Math.abs(hips.z - 1)));
  }
  assert.ok(y.hang.active && faces.size === 4, `faces ${[...faces]}`);
  assert.ok(inside < -.1, `the pelvis is ${inside.toFixed(2)} deep in the box`);
  y.go(1.5);
  sound(y, "round a box");
  y.tap({ up: true });
  near(y.at().y - SUPPORT, 2.4, .1, "on top of the box");
}
{ // And round an inner corner.
  const y = yard([[0, 2.4, 4]]);
  y.world.createCollider(RAPIER.ColliderDesc.cuboid(.5, 1.2, 2).setTranslation(1.7, 1.2, -1.9).setCollisionGroups(SCENERY_GROUPS), y.world.createRigidBody(RAPIER.RigidBodyDesc.fixed()));
  y.world.step();
  y.begin(); y.go(1.3); y.go(6, { side: 1 }); y.go(2.2);
  assert.ok(y.hang.active && Math.abs(y.hang.ledge.yaw - Math.PI / 2) < .01 && y.at().z < -.6, "inner corner " + y.hang.ledge.yaw + " " + y.at().z);
  sound(y, "inner corner");
}
{ // A leap over a gap to another height, and back.
  const y = yard([[0, 2.4, 1.6], [2, 2.65, 1.6]], [.35, 0, -.8]);
  y.begin(); y.go(1.3);
  y.tap({ side: 1, jump: true });
  near(y.hang.ledge.point.y, 2.65, .01, "next hold");
  assert.ok(y.at().x > 1.4);
  y.tap({ side: -1, jump: true });
  near(y.hang.ledge.point.y, 2.4, .01, "hold before");
  sound(y, "leap");
}
{ // From a wall to a beam: the legs come off it, and go back.
  const y = yard([[0, 2.5, 2], [2.5, 2.5, 3, .35]], [.4, 0, -.8]);
  y.begin(); y.go(1.3); y.go(2.6, { side: 1 }); y.go(1.4);
  assert.equal(y.hang.clip, "free");
  assert.ok(bone("LeftFoot").y < 1.05, "legs hang down");
  y.go(3.6, { side: -1 }); y.go(1.4);
  assert.equal(y.hang.clip, "braced");
  sound(y, "beam");
}
for (const top of [1.5, 1.7, 1.9, 2.2]) { // Under a low roof the legs are drawn up instead of going through the floor.
  const y = yard([[0, top, 5, .3]]);
  assert.ok(y.begin(), "low roof at " + top);
  let low = 9, jump = 0, before;
  const watch = (seconds, input) => { for (let t = 0; t < seconds; t += dt) {
    y.go(dt, input);
    if (!y.hang.active || (y.hang.clip === "jump" && y.hang.time < .64)) { before = undefined; continue; }
    const feet = ["LeftToeBase", "RightToeBase", "LeftFoot", "RightFoot", "LeftLeg", "RightLeg"].map(name => bone(name));
    low = Math.min(low, ...feet.map((p, i) => p.y - (i > 1 ? .08 : 0)));
    if (before) jump = Math.max(jump, ...feet.map((p, i) => p.distanceTo(before[i])));
    before = feet;
  } };
  watch(2.6); watch(1.6, { side: 1 }); watch(1.2);
  if (process.env.INFO) console.log("low roof", top, low.toFixed(3), jump.toFixed(3), bone("Hips").y.toFixed(2), bone("LeftLeg").y.toFixed(2));
  assert.equal(y.hang.clip, "free");
  assert.ok(low > .03, `roof at ${top}: the legs are at ${low.toFixed(3)}`);
  assert.ok(jump < .16, `roof at ${top}: a foot jumps ${jump.toFixed(3)}`);
  sound(y, "low roof at " + top);
}
{ // Up a climbing wall, one hold down, and to the top.
  const y = yard([[0, 4.2, 6, 4.2, 1]]);
  const hold = (x, top) => y.world.createCollider(RAPIER.ColliderDesc.cuboid(.8, .07, .07).setTranslation(x, top - .07, -.07).setCollisionGroups(SCENERY_GROUPS));
  hold(0, 2); hold(.6, 2.75); hold(0, 3.45);
  y.world.step();
  y.begin(); y.go(1.3);
  const heights = [2.75, 3.45].map(top => { y.tap({ up: true }); near(y.hang.ledge.point.y, top, .01, "hold above"); });
  assert.equal(heights.length, 2);
  y.tap({ down: true }); near(y.hang.ledge.point.y, 2.75, .01, "hold below");
  // Down with the jump key goes to a hold farther below. The key held stops at the last one, pressed again it lets go.
  y.tap({ up: true }); y.tap({ down: true, jump: true }); near(y.hang.ledge.point.y, 2, .01, "hold farther below");
  y.tap({ up: true }); y.tap({ up: true }); y.go(5, { down: true }); y.go(.5);
  assert.ok(y.hang.active, "the last hold is kept"); near(y.hang.ledge.point.y, 2, .01, "last hold");
  y.tap({ up: true });
  y.tap({ up: true }); y.tap({ up: true }); near(y.hang.ledge.point.y, 4.2, .01, "top");
  y.tap({ up: true }, 1.6);
  near(y.at().y - SUPPORT, 4.2, .1, "on the wall");
  sound(y, "climbing wall");
}
{ // Natural rock, from the ground to the top: up, or along the lip until there is a way up.
  for (const [size, seed] of [["M", 173], ["M", 312], ["M", 846], ["L", 312], ["S", 173]]) for (const x of [-2.4, -1.2, 0, 1.2, 2.4]) {
    const { geometry, solidIndexCount, solidVertexCount } = rockGeometry(rockSettings({ shape: "crag", size, seed, debris: 20 }));
    const y = yard([]), turned = new Float32Array(geometry.attributes.position.array.subarray(0, solidVertexCount * 3));
    let front = Infinity;
    for (let i = 0; i < turned.length; i += 3) { turned[i] *= -1; turned[i + 2] *= -1; }
    y.world.createCollider(RAPIER.ColliderDesc.trimesh(turned, new Uint32Array(geometry.index.array.slice(0, solidIndexCount))).setCollisionGroups(SCENERY_GROUPS));
    y.world.step();
    for (const h of [1.2, 1.9, 2.4]) front = Math.min(front, -12 + (y.world.castRay(new RAPIER.Ray({ x, y: h, z: -12 }, { x: 0, y: 0, z: 1 }), 30, true, undefined, undefined, undefined, y.body)?.timeOfImpact ?? 30));
    y.body.setTranslation({ x, y: SUPPORT, z: front - .6 }, true);
    const held = y.begin();
    assert.ok(held, `${size} ${seed} at ${x}: no hold from the ground`);
    y.go(1.3);
    const top = geometry.boundingBox.max.y;
    let side = 1, moves = 0, turns = 0;
    while (y.hang.active && moves++ < 90) {
      const { x: px, y: py } = y.hang.ledge.point;
      y.tap({ up: true });
      if (!y.hang.active || y.hang.ledge.point.y > py + .1) continue;
      y.go(.7, { side }); y.go(.6);
      if (Math.abs(y.hang.ledge?.point.x - px) < .1) { y.tap({ side, jump: true }); if (Math.abs(y.hang.ledge?.point.x - px) < .1) { side = -side; turns++; } }
    }
    assert.ok(!y.hang.active && y.at().y - SUPPORT > top - .5, `${size} ${seed} at ${x}: stuck at ${y.at().y - SUPPORT} of ${top}`);
    sound(y, `rock ${size} ${seed} at ${x}`, .08);
    y.world.free();
  }
}
{ // Let go: the body is its own again.
  const y = yard([[0, 2.4, 5]]);
  const before = y.body.collider(0).collisionGroups();
  y.begin(); y.go(1.3); y.go(1.4, { down: true });
  assert.equal(y.hang.active, false);
  assert.equal(y.body.collider(0).collisionGroups(), before);
  assert.equal(y.body.gravityScale(), 3);
  near(y.at().y - SUPPORT, 0, .1, "back on the ground");
}
{ // Caught in the air.
  const y = yard([[0, 2.9, 4]], [0, 1, -.7]);
  assert.ok(y.begin(true));
  y.go(1.2);
  assert.equal(y.hang.clip, "braced");
  sound(y, "catch");
}
{ // From a box over a gap to a higher one: standing and on the run, the hands catch the edge.
  const leap = (gap, top, speed = 0, from = 1, fill = 0) => {
    const y = yard([[0, top, 4]], [0, from, -gap - .5]);
    const slab = (h, z0, z1) => y.world.createCollider(RAPIER.ColliderDesc.cuboid(2, h / 2, (z1 - z0) / 2).setTranslation(0, h / 2, (z0 + z1) / 2).setCollisionGroups(SCENERY_GROUPS), y.world.createRigidBody(RAPIER.RigidBodyDesc.fixed()));
    slab(from, -gap - 3, -gap);
    if (fill) slab(fill, -gap, 0);
    y.world.step();
    return { ...y, went: y.hang.begin(y.query(), { yaw: 0, speed, air: false, gap: true }) };
  };
  for (const [gap, top, speed] of [[1, 3, 0], [1.6, 3, 0], [1.7, 2.4, 0], [1.6, 2.1, 0], [2.4, 3, 5], [2.6, 2.6, 5.5]]) {
    const y = leap(gap, top, speed), what = `leap over ${gap} to ${top} at ${speed}`;
    assert.ok(y.went, what);
    y.go(2.2);
    assert.equal(y.hang.clip, "braced", what);
    sound({ worst: { ...y.worst, jump: Math.max(0, y.worst.jump - .02) } }, what);
    y.tap({ up: true });
    near(y.at().y - SUPPORT, top, .1, what + ": on top");
  }
  assert.equal(leap(2.2, 3).went, false, "too far on the spot");
  assert.equal(leap(3.4, 3, 5.5).went, false, "too far on the run");
  assert.equal(leap(2, 4.8).went, false, "too high");
  assert.equal(leap(2, 3, 0, 1, .8).went, false, "no gap: walk up to it");
}
{ // Falls: nothing for a jump, a heavy landing on the spot, a roll on the move, none into a wall.
  const land = (height, moving, wall) => {
    const y = yard(wall ? [[0, 2, 5]] : [], [0, 0, wall ? -1.2 : -3]), landing = new Landing();
    landing.motions = falls.motions;
    landing.scale = falls.scale(root);
    const query = at => ({ ...y.query(), at });
    const floor = { ...y.at() };
    landing.watch(query({ ...floor, y: floor.y + height }), false, moving, 0);
    landing.watch(query(floor), true, moving, 0);
    let way = 0, seconds = 0;
    for (let lead; (lead = landing.guide(dt, true, false)); seconds += dt) way += lead.vz * dt;
    return { clip: landing.clip, way, seconds };
  };
  assert.equal(land(1.9, 0).clip, undefined);
  const roll = land(4, 0), hard = land(4, null);
  assert.equal(roll.clip, "roll");
  assert.ok(roll.way > 2 && roll.way < 3.2 && roll.seconds < 1.1, JSON.stringify(roll));
  assert.equal(hard.clip, "hard");
  assert.ok(hard.way === 0 && hard.seconds < 1.3);
  assert.equal(land(4, 0, true).clip, "hard");
}
console.log("hang: ok");
