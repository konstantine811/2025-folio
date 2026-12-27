// node_modules/.bin/esbuild scripts/level-kit-stalker.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import { checkEnemyFall, checkGunBurst } from "./level-kit-fall-check.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import RAPIER from "@dimforge/rapier3d-compat";
import { Group, MathUtils, MeshStandardMaterial, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createStalkerPreview } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/default-level.ts";
import { contentItemByKey, createObject, cloneObject, migrateLevel } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-objects.ts";
import { buildDesert } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/desert.ts";
import { DesertTracks, DesertTrail } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/desert-tracks.ts";
import { StalkerTracks } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/stalker-tracks.ts";
import { enemyTerrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-navigation.ts";
import { Encounter, RESPAWN_DELAY, useVitals } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/level-combat.ts";
import { biteRange, STALKER_PROFILE, StalkerBrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/stalker-brain.ts";
import { SPRINT_STRIDE, SPRINT_CYCLE } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/stalker-motion.ts";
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
for (const [name, end] of [["Idle", 130], ["SandWalk", 121], ["Bound", 78], ["Claw", 76], ["Bite", 125], ["Scream", 84], ["Pounce", 64]]) {
  if (name === "Bound" || name === "Pounce") {
    const clip = animations.find(c => c.name === "Stalker_" + name);
    assert.ok(Math.abs(clip.duration * 30 - end) < 0.01);
  }
  for (let frame = 0; frame < end; ++frame) {
    a.pose(name, frame / 30, 1 / 30);
    assert.ok(Number.isFinite(bone(a, "Head").y));
    if (name === "Bound" && frame === 36) {
      assert.ok(bone(a, "Hips").y > rest.y + 1.5);
      assert.ok(bone(a, "Hips").z < 0.4, "in-place clip, no double travel");
    }
    if (name === "Claw" && frame === 31) assert.ok(bone(a, "RightHand").z > 1.2, "the claws reach ahead on contact");
    if (name === "Bite" && frame === 50) assert.ok(bone(a, "Head").z > 1, "the teeth reach the prey");
    // The recorded feet stay on the floor of this much larger body.
    if (frame > 12 && ["Idle", "SandWalk", "Claw", "Bite", "Scream"].includes(name)) {
      const soles = ["Left", "Right"].map(side => bone(a, side + "ToeBase").y);
      assert.ok(Math.min(...soles) > 0.03 && Math.min(...soles) < 0.13, name + " stands on the floor at " + frame);
    }
  }
  assert.ok(bone(b, "Hips").equals(rest), "no cross-talk between clones");
}
// Finish blending out of the previous clip before sampling a full stride.
a.pose("Sprint", 0, 0.15);
for (const [leg, phase] of [["Left", 0], ["Right", 0.5]]) {
  let planted;
  let knee, heel = 0;
  for (let i = 0; i <= 48; i++) {
    a.pose("Sprint", ((phase + i / 48) % 1) * SPRINT_CYCLE, SPRINT_CYCLE / 48);
    const nextKnee = bone(a, leg + "Leg");
    if (knee) assert.ok(nextKnee.distanceTo(knee) < 0.26, "no knee flip during recovery");
    knee = nextKnee;
    const foot = bone(a, leg + "Foot");
    heel = Math.max(heel, foot.y);
    if (i > 12) continue;
    foot.z += SPRINT_STRIDE * i / 48;
    planted ??= foot;
    assert.ok(foot.distanceTo(planted) < 0.015, "no sliding on " + leg + " stance");
    assert.ok(Math.abs(bone(a, leg + "ToeBase").y - 0.07) < 0.03);
  }
  assert.ok(heel > 0.95, "heel folds up under hip in flight");
}
assert.ok(bone(b, "Hips").equals(rest), "sprint is isolated from other actors");
a.dispose();
b.dispose();
console.log("PASS Stalker level round-trip, five GLB actions and independent skeletons");

await RAPIER.init();
checkEnemyFall(RAPIER, "stalker", () => stalkerRig(scene, animations));
const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
const terrain = enemyTerrain({ world, rapier: RAPIER }, 0xffffffff);
const dunes = demo.objects.find(o => o.type === "desert");
const spawn = demo.objects.find(o => o.type === "enemy");
const [x, y, z] = dunes.scale;
const duneField = buildDesert(x, z, dunes.desert);
const { rows, cols, heights } = duneField;
const field = world.createCollider(RAPIER.ColliderDesc.heightfield(rows, cols, Float32Array.from(heights), { x, y, z }));
world.step();
for (const fps of [10, 15, 30, 60, 120]) {
  const p = new Vector3(...spawn.position);
  p.y = terrain.ground(p.x, p.z, p.y + 0.38, 100).y;
  const agent = new StalkerBrain(p, spawn.rotation[1], 0.6);
  const player = new Vector3(...demo.spawn);
  player.y = terrain.ground(player.x, player.z, 10, 100).y + 1.2;
  const phases = new Set(), impacts = [], contacts = [];
  let hit = false, start = 0;
  for (let i = 0; i < fps * 8; ++i) {
    const previous = agent.motion;
    const strike = agent.update(1 / fps, player, terrain);
    if (agent.cue && agent.cue !== "windup") contacts.push(agent.cue);
    if (agent.motion !== previous) {
      if (["Pounce", "Claw", "Bite"].includes(previous)) assert.ok(hit, "attack connected");
      start = i;
      hit = false;
    }
    if (strike) {
      assert.ok(!hit, "one hit per attack at " + fps + " fps");
      const duration = (i - start) / fps;
      if (agent.motion === "Pounce") assert.ok(duration > 0.6 && duration <= 1.2, "extended running jump");
      else assert.ok(duration >= 0.6 && duration <= 0.8, "readable windup before the claws or the teeth");
      if (!impacts.length) assert.ok(i / fps < 1.6, "close the gap across the dunes");
      impacts.push(agent.motion);
      hit = true;
      agent.connected();
    }
    phases.add(agent.motion);
  }
  assert.ok(phases.has("Sprint") && phases.has("Pounce"), "launch the attack directly from a sprint");
  assert.deepEqual(impacts.slice(0, 2), ["Pounce", "Claw"]);
  assert.deepEqual(contacts, ["step", "takeoff", "land"], "one cue per contact at " + fps + " fps");
  assert.ok(impacts.includes("Bite"), "bites every third time");
  assert.ok(impacts.length >= 4, "keep pressure on a stationary target");
}
{
  const trail = new DesertTrail(duneField.settings);
  const tile = new DesertTracks(duneField, dunes);
  tile.material = new MeshStandardMaterial();
  const detach = trail.register(tile);
  const pack = new StalkerTracks([trail], []);
  const [marks, grains] = pack.group.children;
  const viewer = new Vector3(0, 1, 0);
  const advance = dt => { trail.advance(dt, viewer); pack.advance(dt, viewer); };
  function step(kind, x, z, side = 1, query = terrain.ground) {
    const y = terrain.ground(x, z, 10, 20).y;
    pack.contact(kind, new Vector3(x, y, z), new Vector3(x, y, z+.2), side, y, viewer, query);
  }
  step("land", 18, 0, 1, () => assert.fail("no distant ground queries"));
  step("land", 0, 0, 1, () => ({ y:4, nx:0, ny:1, nz:0 }));
  advance(.05);
  assert.ok(!marks.visible && !grains.visible && !tile.group.children.length, "no sand on a platform");
  step("sprint", .25, .25);
  step("takeoff", -.25, .25, -1);
  advance(.1);
  const liveGrains=()=>grains.geometry.drawRange.count/6;
  assert.ok(grains.visible && liveGrains()===20 && marks.visible);
  assert.equal(tile.group.children.length, 0, "running uses one decal batch without rebuilding terrain");
  const { uv, position, color } = marks.geometry.attributes;
  const vertices = position.count/96;
  assert.equal(uv.getX(0), 1-uv.getX(vertices), "opposite feet");
  for (let i=0; i<2*vertices; i++) {
    const y=terrain.ground(position.getX(i),position.getZ(i),10,20).y;
    assert.ok(Math.abs(position.getY(i)-y-.002)<.0001, "follow the dune, including across triangles");
  }
  advance(2.4);
  assert.ok(color.getW(0)<color.getW(vertices-1), "wind crosses the paw");
  advance(.6);
  assert.ok(!marks.visible && !grains.visible);

  const original=duneField.geometry.index.array.slice();
  for (let i=0; i<8; i++) for (const side of [-1,1]) step("land", i-4, 1+side*.3, side);
  advance(.1);
  assert.equal(tile.prints.length, 4, "deep impressions have a separate, pack-wide cap");
  assert.ok(marks.visible && liveGrains()===128, "remaining landings use decals and pooled grains");
  advance(.07);
  let deepest=0;
  const q=new Vector3();
  for (const mesh of tile.group.children) {
    const pos=mesh.geometry.attributes.position;
    for (let i=0; i<pos.count; i++) {
      q.fromBufferAttribute(pos,i).multiply({x,y,z});
      const before=q.y;
      if (trail.project(q,Infinity)) deepest=Math.max(deepest,q.y-before);
    }
  }
  assert.ok(deepest>.023 && deepest<=.06, "landing depresses real sand more than a regular step");
  viewer.set(40,1,0);
  advance(.016);
  assert.equal(tile.group.children.length,0);
  assert.deepEqual(duneField.geometry.index.array,original);
  viewer.set(0,1,0);
  advance(.016);
  assert.ok(!marks.visible && !tile.group.children.length, "no distant replay of monster contacts");
  const heel = new Vector3(.5,0,.5);
  trail.project(heel,Infinity);
  assert.ok(trail.stamp(heel,heel.clone().setZ(.65),1));
  for (let i=0; i<120; i++) {
    step("sprint", i%8, 2);
    advance(.01);
  }
  assert.equal(pack.marks.filter(m=>m.delay).length,96);
  step("land",.5,.5);
  advance(3.1);
  assert.ok(!marks.visible && !grains.visible);
  assert.equal(tile.prints.length,1,"a player's overlapping step keeps its own lifetime");
  pack.dispose();
  detach();
  tile.clear();
  tile.material.dispose();
  duneField.geometry.dispose();
  const flat = new StalkerTracks([], [{position:[0,0,0], rotation:[0,0,0], scale:[12,.15,12]}]);
  const at = new Vector3();
  flat.contact("walk", at, new Vector3(0,0,.2), 1, 0, viewer, () => ({ y:0, nx:0, ny:1, nz:0 }));
  flat.advance(.1, viewer);
  assert.ok(Math.abs(flat.group.children[0].geometry.attributes.position.getY(0)-.152)<.0001);
  flat.dispose();
  console.log("PASS Stalker paw placement, spray, wind, landing depth, player isolation, range and pack budgets");
}
world.removeCollider(field, true);
const box = (x, y, z, w, h, d) => world.createCollider(
  RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, y, z));
box(0, -0.1, 0, 80, 0.2, 80);
box(0, 1.6, 0, 5, 3.2, 0.7);
box(9, 0.6, -0.3, 6, 1.2, 0.6);
box(20, 2.95, 0, 7, 0.2, 12);
world.step();

// Check motion in world metres independently of the source animation.
{
  const hunter = new StalkerBrain(new Vector3(-15, 0, -25), 0);
  const target = new Vector3(-15, 1.2, 0);
  const fps = 60, air = [];
  let launch = false, fullSpeed = false;
  for (let f = 0; f < 180; f++) {
    const previous = hunter.motion;
    const before = hunter.position.z;
    if (hunter.update(1 / fps, target, terrain)) break;
    const speed = (hunter.position.z - before) * fps;
    if (f === 0) assert.ok(speed > 0 && speed < 1, "push from rest");
    if (hunter.motion === "Sprint" && speed >= 8.59) fullSpeed = true;
    if (previous === "Sprint" && hunter.motion === "Pounce") {
      assert.ok(speed > 6.8, "carry the run into take-off");
      launch = true;
    }
    if (hunter.position.y > 0.01) air.push(hunter.position.clone());
  }
  assert.ok(launch && fullSpeed && air.length >= 28);
  let fall;
  for (let i = 2; i < air.length; i++) {
    const delta = air[i].clone().add(air[i - 2]).addScaledVector(air[i - 1], -2).multiplyScalar(fps ** 2);
    fall ??= delta.y;
    assert.ok(fall < -12 && fall > -9.81 * 3 - 0.001, "a long pounce flies low, never heavier than the player: " + fall);
    assert.ok(Math.abs(delta.y - fall) < 0.001, "one even arc");
    assert.ok(Math.abs(delta.z) < 0.001, "no midair acceleration on a clear jump");
  }
}
const player = new Vector3(0, 1.2, 4);
const agent = new StalkerBrain(new Vector3(0, 0, -4), 0);
const encounter = new Encounter([0, 1.3, 4], 40);
encounter.hunters.add(agent);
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
      assert.equal(b.motion, "Bound");
      assert.ok(b.position.y > 1.2, "clear fence with the physical body");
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
{ // Stepping out of the jaws ends the bite at once. Rounds in flight do not stop the leap itself.
  const open = { ground: (x, z) => ({ y: 0, ny: 1 }), clear: () => true, packSight: () => undefined, advance: (b, x, z, out) => { out.copy(b.position).add(new Vector3(x, 0, z)); return true; } };
  const bite = away => {
    const b = new StalkerBrain(new Vector3(), 0), prey = new Vector3(0, 1, 1.4);
    b.start("Bite");
    let t = 0;
    for (; b.motion === "Bite" && t < 3; t += 1 / 60) { if (away && t > 0.3) prey.z += 5 / 60; b.update(1 / 60, prey, open); }
    return t;
  };
  assert.ok(bite(false) > 1.5, "holds on to a still player");
  assert.ok(bite(true) < 0.75, "lets go of a player who runs: " + bite(true));
}
const claw = new StalkerBrain(new Vector3(30, 0, 0), 0);
player.set(30, 1.2, 1.5);
for (let i = 0; i < 30 && claw.motion !== "Claw"; ++i) claw.update(1 / 60, player, terrain);
assert.equal(claw.motion, "Claw");
box(30, 1.5, 0.9, 2, 3, 0.2);
world.step();
for (let i = 0; i < 110 && claw.motion === "Claw"; ++i) {
  assert.equal(claw.update(1 / 60, player, terrain), false, "late cover blocks attack");
}
assert.equal(claw.motion, "Idle");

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
  for (const [attack, key, distance] of [["Claw", 31, 1.33], ["Bite", 29, 0], ["Pounce", 41, 1.54]]) {
    model.position.z = distance;
    simulation.sight.sample(model);
    const upper = simulation.sight.upperBody;
    if (attack === "Bite") {
      model.position.z = biteRange(STALKER_PROFILE.mouth, MathUtils.lerp(upper.chest.y, upper.head.y, .62));
      simulation.sight.sample(model);
    }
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
        assert.ok(hit && lead > (attack === "Bite" ? -0.255 : -0.245), url + " " + attack + " visibly reaches the torso");
        if (attack === "Bite") {
          const head = bone(testRig, "Head"), skull = bone(testRig, "HeadTop_End").sub(head), length = skull.length();
          const ahead = new Vector3(0, 0, 1).addScaledVector(skull, -skull.z / length ** 2).normalize();
          const mouth = head.addScaledVector(skull, .3).addScaledVector(ahead, .42 * length);
          const neck = upper.chest.clone().lerp(upper.head, .62), gap = mouth.distanceTo(neck);
          if (process.env.LOG) console.log("bite", url, "mouth", mouth.toArray().map(v => +v.toFixed(2)), "neck", neck.toArray().map(v => +v.toFixed(2)), +gap.toFixed(3));
          assert.ok(gap < .16, url + " the teeth stop " + gap + " m from the neck");
        }
        const wrist = bone(testRig, "RightHand");
        testRig.pose(attack, frame / 30, 0, upper);
        assert.ok(wrist.distanceTo(bone(testRig, "RightHand")) < 1e-5, "holding contact never accumulates IK");
      }
    }
    // A bite holds on to the prey, so its fingers may close on the chest.
    assert.ok(closest < (attack === "Bite" ? -0.05 : -0.13), url + " " + attack + " keeps both hands outside the torso through recovery");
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
  for (const fps of [10, 60, 120]) for (const distance of [1.55, 5, 9.8]) {
    const attacker = new StalkerBrain(new Vector3(-20, 0, 0), Math.PI / 2);
    const stationary = new Vector3(-20 + distance, height, 0);
    model.position.set(stationary.x, 0, 0);
    model.rotation.y = yaw + Math.PI / 2;
    simulation.sight.sample(model);
    const upper = simulation.sight.upperBody;
    let hits = 0, attacking = false;
    for (let i = 0; i < 2.45 * fps; i++) {
      const strike = attacker.update(1 / fps, stationary, terrain, upper);
      testRig.model.position.copy(attacker.position).y -= attacker.lift;
      testRig.model.rotation.y = attacker.yaw;
      const contact = testRig.pose(attacker.motion, attacker.time, 1 / fps, upper);
      if (attacking && attacker.motion === "Idle") break;
      attacking ||= attacker.motion === "Pounce" || attacker.motion === "Claw";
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

  // A hunter should catch a straight sprint even at the lower frame cap.
  for (const fps of [10, 30, 60, 120]) {
    const predator = new StalkerBrain(new Vector3(-15, 0, -28), 0, 0.78);
    const runner = new Vector3(-15, height, -13);
    model.rotation.y = 0;
    testRig.model.rotation.y = 0;
    let impact = false, burst = false;
    for (let i = 0; i < fps * 6; i++) {
      runner.z += 8 / fps;
      model.position.copy(runner).setY(0);
      simulation.sight.sample(model);
      const before = predator.position.z;
      const strike = predator.update(1 / fps, runner, terrain, simulation.sight.upperBody);
      if (predator.motion === "Sprint" && (predator.position.z - before) * fps > 10.8) burst = true;
      testRig.model.position.copy(predator.position).y -= predator.lift;
      const contact = testRig.pose(predator.motion, predator.time, 1 / fps, simulation.sight.upperBody);
      if (!strike) continue;
      assert.equal(predator.motion, "Pounce");
      assert.ok(i / fps < 5.5, "catch a fleeing player with a 15 m head start");
      impact = !!contact;
      break;
    }
    assert.ok(impact && burst, url + " running intercept @ " + fps);
  }
  testRig.model.position.setScalar(0);
  testRig.model.rotation.y = 0;

  model.rotation.y = yaw;
  checkGunBurst(model, url, 0.11);
  model.rotation.y = yaw + Math.PI / 2;
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, height, 1.5));
  world.createCollider(RAPIER.ColliderDesc.capsule(height * 0.6, height * 0.3), body);
  const head = model.getObjectByName("mixamorigHead");
  const rest = head.getWorldPosition(new Vector3());
  const hips = model.getObjectByName("mixamorigHips");
  const base = hips.getWorldPosition(new Vector3());
  assert.equal(simulation.melee(body, new Vector3(), true, -0.7), true);
  assert.equal(useVitals.getState().hp, 70);
  const splash = useVitals.getState().splash;
  assert.deepEqual(splash, { heavy: true, side: -0.7, mark: undefined });
  simulation.hit(body);
  assert.equal(useVitals.getState().splash, splash, "rifle hits do not replay claw blood");
  assert.ok(body.linvel().z > 3 && !body.linvel().y);
  simulation.reaction.apply(model, 0.075);
  assert.ok(head.getWorldPosition(vertex).z > rest.z + 0.08, "recoil follows hit direction");
  assert.ok(hips.getWorldPosition(vertex).distanceTo(base) < 1e-6, "legs stay planted");
  simulation.reaction.restore();
  assert.ok(head.getWorldPosition(vertex).distanceTo(rest) < 1e-6, "pose restored");
  simulation.reset();
  body.setLinvel({ x: 2, y: 0, z: 0 }, true);
  const bullet = new Vector3(0, 0, -1);
  simulation.hit(body, 7, undefined, bullet);
  simulation.reaction.apply(model, 0.092);
  assert.ok(head.getWorldPosition(vertex).z < rest.z - 0.03, "machine gun recoil while moving");
  assert.equal(body.linvel().x, 2, "gunfire preserves player movement");
  simulation.reaction.restore();
  simulation.reaction.apply(model, 0.1);
  const travel = head.getWorldPosition(vertex).sub(rest);
  assert.ok(Math.hypot(travel.x, travel.y) > 0.07, url + " visible from behind at 10 fps");
  simulation.reset();
  assert.ok(head.getWorldPosition(vertex).distanceTo(rest) < 1e-6);
  assert.equal(useVitals.getState().splash, null);
  world.removeRigidBody(body);
}
testRig.dispose();
console.log("PASS Both player rigs, skinned claw clearance, held contact, dodge, impulse and pose recovery");
console.log("PASS Sprint stance, take-off momentum, ballistic flight and interception of a runner at 8 m/s");

const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic());
for (let i = 0; i < 5; i++) encounter.melee(body, new Vector3(0, 0, -1), false, 0.9);
assert.equal(useVitals.getState().hp, 0);
assert.deepEqual(useVitals.getState().splash, { heavy: false, side: 0.9, mark: undefined });
encounter.update(RESPAWN_DELAY);
assert.equal(useVitals.getState().hp, 100);
assert.equal(body.translation().z, 4);
assert.equal(encounter.melee(body, new Vector3(0, 0, 2), true), false);
assert.equal(body.linvel().z, 0, "protected player takes no impulse");
assert.equal(useVitals.getState().hp, 100, "respawn protection");
assert.equal(useVitals.getState().splash, null, "respawn clears the screen and blocks blood while protected");
encounter.reset();
world.free();
console.log("PASS Sand hunt at 10–120 fps, hearing, pathfinding, fences, dodges, damage and respawn");
