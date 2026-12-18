// node_modules/.bin/esbuild scripts/level-kit-stalker.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import RAPIER from "@dimforge/rapier3d-compat";
import { Group, Vector3 } from "three";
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

// Exercise the same two player skeletons as Play. Keep the joints, skip
// graphics-only geometry and textures in the headless loader.
const skeletons = new GLTFLoader().setDRACOLoader({ preload() {} });
skeletons.register(() => ({ name: "NoPlayerMeshes", loadMesh: async () => new Group() }));
const testRig = stalkerRig(scene, animations);
const simulation = new Encounter([0, 1.2, 4]);
const mesh = testRig.model.getObjectByProperty("isSkinnedMesh", true);
const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
const fingers = [];
for (let i = 0; i < position.count; i++) {
  let slot = 0;
  for (let j = 1; j < 4; j++) if (skinWeight.getComponent(i, j) > skinWeight.getComponent(i, slot)) slot = j;
  if (/Hand|ForeArm/.test(mesh.skeleton.bones[skinIndex.getComponent(i, slot)].name)) fingers.push(i);
}
assert.ok(fingers.length > 100);
const vertex = new Vector3();
for (const [url, scale, height, yaw] of [
  ["characters/sample-hub-character", 1.5, 1.2, Math.PI], ["obrii/pilot", 0.92, 0.89, 0],
]) {
  const file = readFileSync("public/3d-models/" + url + ".glb");
  const { scene: model } = await skeletons.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.length), "");
  model.scale.setScalar(scale);
  model.rotation.y = yaw;
  for (const [attack, key, distance] of [["Claw", 22, 1.33], ["Pounce", 41, 1.54]]) {
    model.position.z = distance;
    simulation.sight.sample(model);
    const upper = simulation.sight.upperBody;
    let closest = -Infinity;
    for (let frame = 0; frame < key + 21; frame++) {
      const hit = testRig.pose(attack, frame / 30, 1 / 30, upper);
      testRig.model.updateMatrixWorld(true);
      let lead = -Infinity;
      // Test the actual skin, independently of the solver's finger markers.
      for (const i of fingers) {
        mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld);
        if (Math.abs(vertex.x) <= 0.22 && vertex.y > height - 0.3 && vertex.y < upper.head.y + 0.16) {
          lead = Math.max(lead, vertex.z - upper.chest.z);
        }
      }
      closest = Math.max(closest, lead);
      if (frame === key) {
        assert.ok(hit && lead > -0.245, url + " " + attack + " visibly reaches the torso");
        const wrist = bone(testRig, "RightHand");
        testRig.pose(attack, frame / 30, 0, upper);
        assert.ok(wrist.distanceTo(bone(testRig, "RightHand")) < 1e-5, "holding contact never accumulates IK");
      }
    }
    assert.ok(closest < -0.13, url + " " + attack + " keeps both hands outside the torso through recovery");
    testRig.pose(attack, key / 30, 0.3, upper);
    const missed = { chest: upper.chest.clone().setX(0.9), head: upper.head.clone().setX(0.9) };
    assert.equal(testRig.pose(attack, key / 30, 0, missed), null, "no contact after a sidestep");
    const reference = stalkerRig(scene, animations);
    reference.pose(attack, key / 30, 0.3);
    assert.ok(bone(reference, "RightHand").distanceTo(bone(testRig, "RightHand")) < 1e-5, "free swing restored");
    reference.dispose();
  }

  // Check the furthest launch on flat ground, with a rotated hunter. The
  // player's floating Rapier collider starts 40 cm above their soles.
  const capsule = height > 1 ? new RAPIER.Capsule(0.6, 0.4) : new RAPIER.Capsule(0.4, 0.29);
  for (const fps of [10, 60, 120]) for (const distance of [1.55, 5]) {
    const attacker = new StalkerBrain(new Vector3(-20, 0, 0), Math.PI / 2);
    const stationary = new Vector3(-20 + distance, height, 0);
    model.position.set(stationary.x, 0, 0);
    model.rotation.y = yaw + Math.PI / 2;
    simulation.sight.sample(model);
    const upper = simulation.sight.upperBody;
    let hits = 0;
    for (let i = 0; i < 2.45 * fps; i++) {
      const strike = attacker.update(1 / fps, stationary, terrain, upper);
      testRig.model.position.copy(attacker.position).y -= attacker.lift;
      testRig.model.rotation.y = attacker.yaw;
      const contact = testRig.pose(attacker.motion, attacker.time, 1 / fps, upper);
      if (!strike) continue;
      assert.equal(attacker.motion, distance > 2 ? "Pounce" : "Claw");
      assert.ok(contact, url + " " + attacker.motion + " @ " + fps);
      const dir = contact.clone().sub(attacker.strikeFrom);
      const length = dir.length();
      const ray = new RAPIER.Ray(attacker.strikeFrom, dir.normalize());
      const centre = stationary.clone().setY(height + 0.2);
      const time = capsule.castRay(ray, centre, { x: 0, y: 0, z: 0, w: 1 }, length + 0.12, true);
      assert.ok(time >= 0 && time <= length + 0.12, "contact crosses the actual player capsule");
      attacker.connected();
      hits++;
    }
    assert.equal(hits, 1, "exactly one impact including hit stop @ " + fps);
  }
  testRig.model.position.setScalar(0);
  testRig.model.rotation.y = 0;

  model.rotation.y = yaw + Math.PI / 2;
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, height, 1.5));
  world.createCollider(RAPIER.ColliderDesc.capsule(height * 0.6, height * 0.3), body);
  const head = model.getObjectByName("mixamorigHead");
  const rest = head.getWorldPosition(new Vector3());
  const hips = model.getObjectByName("mixamorigHips");
  const base = hips.getWorldPosition(new Vector3());
  assert.equal(simulation.melee(body, new Vector3(), true), true);
  assert.equal(useVitals.getState().hp, 70);
  assert.ok(body.linvel().z > 3 && !body.linvel().y);
  simulation.reaction.apply(model, 0.075);
  assert.ok(head.getWorldPosition(vertex).z > rest.z + 0.08, "recoil follows hit direction");
  assert.ok(hips.getWorldPosition(vertex).distanceTo(base) < 1e-6, "legs stay planted");
  simulation.reaction.restore();
  assert.ok(head.getWorldPosition(vertex).distanceTo(rest) < 1e-6, "pose restored");
  simulation.reset();
  world.removeRigidBody(body);
}
testRig.dispose();
console.log("PASS Both player rigs, skinned claw clearance, held contact, dodge, impulse and pose recovery");

const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic());
for (const damage of [30, 20, 20, 20, 20]) encounter.hit(body, damage);
assert.equal(useVitals.getState().hp, 0);
encounter.update(1);
assert.equal(useVitals.getState().hp, 100);
assert.equal(body.translation().z, 4);
assert.equal(encounter.melee(body, new Vector3(0, 0, 2), true), false);
assert.equal(body.linvel().z, 0, "protected player takes no impulse");
assert.equal(useVitals.getState().hp, 100, "respawn protection");
encounter.reset();
world.free();
console.log("PASS Sand hunt at 10–120 fps, hearing, pathfinding, fences, dodges, damage and respawn");
