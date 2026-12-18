// node_modules/.bin/esbuild scripts/level-kit-stalker.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import RAPIER from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createStalkerPreview } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/default-level.ts";
import { contentItemByKey, createObject, cloneObject, migrateLevel } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-objects.ts";
import { buildDesert } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/desert.ts";
import { enemyTerrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-navigation.ts";
import { Encounter, useVitals } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/level-combat.ts";
import { StalkerBrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/stalker-brain.ts";
import { STALKER_URL, stalkerRig } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/stalker-rig.ts";

const demo = createStalkerPreview();
const guard = createObject(contentItemByKey("enemy").make(), [0, 0, 4]);
const hunter = createObject(contentItemByKey("stalker").make(), [0, 0, 6]);
const level = migrateLevel(JSON.parse(JSON.stringify({ ...demo, objects: [guard, cloneObject(hunter)] })));
assert.equal(level.objects[0].enemyKind, undefined);
assert.equal(level.objects[1].type, "enemy");
assert.equal(level.objects[1].enemyKind, "stalker");

const loader = new GLTFLoader();
loader.register(() => ({ name: "RigTest", loadTexture: async () => null }));
const bytes = readFileSync("public" + STALKER_URL);
const { scene, animations } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), "");
const a = stalkerRig(scene, animations), b = stalkerRig(scene, animations);
const bone = (rig, name) => rig.model.getObjectByName("mixamorig" + name).getWorldPosition(new Vector3());
const rest = bone(a, "Hips");
for (const [name, end] of [["Idle", 96], ["SandWalk", 72], ["Bound", 78], ["Claw", 56], ["Pounce", 64]]) {
  const clip = animations.find(c => c.name === "Stalker_" + name);
  assert.ok(Math.abs(clip.duration * 30 - end) < 0.01);
  for (let frame = 0; frame < end; ++frame) {
    a.pose(name, frame / 30, 1 / 30);
    assert.ok(Number.isFinite(bone(a, "Head").y));
    if (name === "Bound" && frame === 36) {
      assert.ok(bone(a, "Hips").y > rest.y + 1.5);
      assert.ok(bone(a, "Hips").z < 0.4, "in-place clip, no double travel");
    }
    if (name === "Claw" && frame === 23) assert.ok(bone(a, "RightHand").z > 1.2);
  }
  assert.ok(bone(b, "Hips").equals(rest), "no cross-talk between clones");
}
a.dispose();
b.dispose();
console.log("PASS Stalker level round-trip, five GLB actions and independent skeletons");

await RAPIER.init();
const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
const terrain = enemyTerrain({ world, rapier: RAPIER }, 0xffffffff);
const dunes = demo.objects.find(o => o.type === "desert");
const spawn = demo.objects.find(o => o.type === "enemy");
const [x, y, z] = dunes.scale;
const { rows, cols, heights } = buildDesert(x, z, dunes.desert);
const field = world.createCollider(RAPIER.ColliderDesc.heightfield(rows, cols, Float32Array.from(heights), { x, y, z }));
world.step();
for (const fps of [10, 15, 30, 60, 120]) {
  const p = new Vector3(...spawn.position);
  p.y = terrain.ground(p.x, p.z, p.y + 0.38, 100).y;
  const agent = new StalkerBrain(p, spawn.rotation[1], 0.6);
  const player = new Vector3(...demo.spawn);
  player.y = terrain.ground(player.x, player.z, 10, 100).y + 1.2;
  const phases = new Set(), impacts = [];
  for (let i = 0; i < fps * 8; ++i) {
    if (agent.update(1 / fps, player, terrain)) impacts.push(agent.motion);
    phases.add(agent.motion);
  }
  assert.ok(phases.has("SandWalk") && phases.has("Bound"));
  assert.deepEqual(impacts, ["Pounce", "Claw"], "one hit per attack at " + fps + " fps");
}
world.removeCollider(field, true);
const box = (x, y, z, w, h, d) => world.createCollider(
  RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, y, z));
box(0, -0.1, 0, 80, 0.2, 80);
box(0, 1.6, 0, 5, 3.2, 0.7);
box(9, 0.6, -0.3, 6, 1.2, 0.6);
box(20, 2.95, 0, 7, 0.2, 12);
world.step();
// Starting 5 m away makes the hunter step into pouncing range. At high
// frame rates there is very little movement beyond the exact contact key.
for (const height of [0.89, 1.2]) for (const fps of [10, 60, 120]) {
  const stationary = new Vector3(-20, height, 5);
  const attacker = new StalkerBrain(new Vector3(-20, 0, 0), 0);
  let strike;
  for (let i = 0; i < 3 * fps; i++) {
    if (attacker.update(1 / fps, stationary, terrain)) strike = attacker.motion;
  }
  assert.equal(strike, "Pounce", "edge of reach, player centre " + height + " @ " + fps);
}
const player = new Vector3(0, 1.2, 4);
const agent = new StalkerBrain(new Vector3(0, 0, -4), 0);
const encounter = new Encounter([0, 1.3, 4], 40);
encounter.stalkers.add(agent);
for (let i = 0; i < 120; ++i) assert.equal(agent.update(1 / 60, player, terrain), false);
assert.equal(agent.contact, null, "solid wall hides player");
encounter.playerShot(player, new Vector3());
assert.equal(agent.contact, "sound");
player.x = 0.5;
agent.update(1 / 60, player, terrain);
assert.equal(agent.lastKnown.x, 0, "hearing records one position");
let found = false;
for (let i = 0; i < 60 * 15; ++i) {
  found = agent.update(1 / 60, player, terrain);
  const { x, z } = agent.position;
  assert.ok(Math.abs(z) > 0.35 || Math.abs(x) > 2.85, "go around wall");
  if (found) break;
}
assert.ok(found, "hearing led to reacquisition and a strike");

for (const x of [9, 20]) {
  const b = new StalkerBrain(new Vector3(x, 0, -4), 0);
  let crossed = false;
  for (let i = 0; i < 100; i++) {
    b.update(1 / 30, player.set(x, 1.2, 4), terrain);
    if (x === 20) assert.equal(b.lift, 0, "no leap into a low ceiling");
    if (x === 9 && Math.abs(b.position.z + 0.3) < 0.3) {
      assert.ok(b.lift > 1.2, "clear fence");
      crossed = true;
    }
  }
  if (x === 9) assert.ok(crossed);
}
for (const [motion, range] of [["Pounce", 4], ["Claw", 1.5]]) {
  const b = new StalkerBrain(new Vector3(-10, 0, 0), 0);
  player.set(-10, 1.2, range);
  let dodged = false;
  for (let i = 0; i < 150; i++) {
    assert.equal(b.update(1 / 60, player, terrain), false, "miss after sidestep");
    if (dodged && b.motion !== motion) break;
    if (!dodged && b.motion === motion) {
      player.x += 3;
      dodged = true;
    }
  }
  assert.ok(dodged);
  assert.equal(b.position.x, -10, "committed attack does not steer");
}
const claw = new StalkerBrain(new Vector3(30, 0, 0), 0);
player.set(30, 1.2, 1.5);
for (let i = 0; i < 45; ++i) claw.update(1 / 60, player, terrain);
assert.equal(claw.motion, "Claw");
box(30, 1.5, 0.9, 2, 3, 0.2);
world.step();
for (let i = 0; i < 80; ++i) assert.equal(claw.update(1 / 60, player, terrain), false, "late cover blocks attack");

const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic());
for (const damage of [30, 20, 20, 20, 20]) encounter.hit(body, damage);
assert.equal(useVitals.getState().hp, 0);
encounter.update(1);
assert.equal(useVitals.getState().hp, 100);
assert.equal(body.translation().z, 4);
encounter.hit(body, 30);
assert.equal(useVitals.getState().hp, 100, "respawn protection");
encounter.reset();
world.free();
console.log("PASS Sand hunt at 10–120 fps, hearing, pathfinding, fences, dodges, damage and respawn");
