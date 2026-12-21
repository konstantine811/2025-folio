// node_modules/.bin/esbuild scripts/level-kit-weapons.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import RAPIER from "@dimforge/rapier3d-compat";
import { Box3, Group, Matrix4, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { createStalkerPreview } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/default-level.ts";
import { migrateLevel } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-objects.ts";
import { enemyTerrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-navigation.ts";
import { dropWeapon, exchange, nearestDrop, useLoot } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/weapon-loot.ts";
import { Encounter, useVitals } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/level-combat.ts";
import { StalkerBrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/stalker-brain.ts";
import { armedProfile, robotRig, robotURL } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/robot-rig.ts";
import { CUT_TIME, SAW_ATTACKS, SAW_BITE, SAW_PERIOD, WEAPONS, loaded } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/weapons.ts";
import { RIFLE_POINTS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-config.ts";
import { equipWeapon, pressTrigger, setSawGuard, resetRifle, resistSawCut, rifleRuntime, startReload, stepRifle, toggleRifle, useRifle } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-store.ts";
import { buildRifleGrip } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-grip.ts";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { buildSawMotion, SAW_URLS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/saw-motion.ts";
import { createSawChain } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/saw-chain.ts";
import { registerTarget } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-targets.ts";
import { crowdKick, sawContact } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/saw-contact.ts";
import { solveSawGrip } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-ik.ts";

const level = createStalkerPreview("robot");
level.objects[1].weapon = "machineGun";
level.objects[2].weapon = "saw";
assert.deepEqual(migrateLevel(JSON.parse(JSON.stringify(level))).objects.map(o => o.weapon), [undefined,"machineGun","saw"]);
level.objects[2].weapon = "unknown";
assert.equal(migrateLevel(level).objects[2].weapon, undefined);

await RAPIER.init();
const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
world.createCollider(RAPIER.ColliderDesc.cuboid(40, 0.1, 40).setTranslation(0, -0.1, 0));
world.step();
const terrain = enemyTerrain({ world, rapier: RAPIER }, 0xffffffff);
const player = new Vector3(0, 1, 0);
dropWeapon("one", "saw", new Vector3(0, 0, 1), 0, terrain);
dropWeapon("two", "machineGun", new Vector3(0, 0, 4), 0, terrain);
assert.equal(nearestDrop(player, { clear: () => false }), null);
assert.equal(nearestDrop(new Vector3(0, 1, 8), terrain), null);
const saw = nearestDrop(player, terrain);
assert.equal(saw.weapon, "saw");
equipWeapon({ weapon: "ak", ammo: 7 });
startReload();
exchange(saw);
assert.equal(useRifle.getState().reloading, false);
assert.equal(useRifle.getState().weapon, "saw");
startReload();
assert.equal(rifleRuntime.reload, -1);
rifleRuntime.trigger = true;
stepRifle(0);
rifleRuntime.trigger = false;
let contacts = 0;
for (let i = 1; i <= 60; i++) {
  stepRifle(1 / 60);
  if (rifleRuntime.cut) {
    assert.ok(i / 60 >= CUT_TIME / SAW_ATTACKS[0].rate && i / 60 < CUT_TIME / SAW_ATTACKS[0].rate + 1 / 60);
    contacts++;
    rifleRuntime.cut = false;
  }
}
assert.equal(contacts, 1);
assert.equal(rifleRuntime.shots, 0);
exchange(nearestDrop(player, terrain));
assert.equal(useRifle.getState().ammo, 7);
player.z = 4;
exchange(nearestDrop(player, terrain));
rifleRuntime.trigger = true;
for (let i = 0; i < 120; i++) stepRifle(1 / 120);
assert.equal(rifleRuntime.shots, 12);
assert.equal(useRifle.getState().ammo, 48);
exchange(nearestDrop(player, terrain));
assert.equal(nearestDrop(player, terrain).ammo, 48);
exchange(nearestDrop(player, terrain));
startReload();
stepRifle(10);
assert.equal(useRifle.getState().ammo, 60);
equipWeapon(loaded("saw"));
rifleRuntime.trigger = true;
stepRifle(0);
toggleRifle();
toggleRifle();
stepRifle(0.3);
assert.ok(!rifleRuntime.cut);
resetRifle();
for (const fps of [10, 30, 60, 120]) {
  for (const hit of [false, true]) {
    equipWeapon(loaded("saw"));
    rifleRuntime.trigger = true;
    stepRifle(0);
    let strikes = 0;
    let elapsed = 0;
    while (elapsed < 2 && rifleRuntime.cooldown) {
      stepRifle(1 / fps);
      elapsed += 1 / fps;
      if (rifleRuntime.cut) {
        strikes++;
        assert.equal(rifleRuntime.sinceShot, CUT_TIME);
        rifleRuntime.cut = false;
        if (hit) resistSawCut();
      }
      if (!rifleRuntime.sinceShot) break;
    }
    assert.equal(strikes, 1);
    const period = SAW_PERIOD / SAW_ATTACKS[0].rate + (hit ? SAW_BITE * 0.84 : 0);
    assert.ok(elapsed >= period - 1e-6 && elapsed < period + 1 / fps);
    resetRifle();
  }
}
console.log("PASS loadouts, drops, swaps, retained ammo, reload and one contact per cut");

for (const fps of [10, 30, 60, 120]) {
  equipWeapon(loaded("saw"));
  pressTrigger();
  const order = [];
  for (let i = 0; i < fps * 9 && order.length < 6; i++) {
    stepRifle(1 / fps);
    if (!rifleRuntime.cut) continue;
    order.push(SAW_ATTACKS[rifleRuntime.attack].kind);
    rifleRuntime.cut = false;
    resistSawCut();
  }
  assert.deepEqual(order, ["diagonal", "reverse", "thrust", "overhead", "spin", "diagonal"]);
}
equipWeapon(loaded("saw"));
pressTrigger();
stepRifle(1 / 60);
rifleRuntime.trigger = false;
rifleRuntime.groundCut = { target: "crawler", point: new Vector3(0, 0.25, 0.8) };
let groundContacts = 0;
for (let i = 0; i < 90; i++) {
  stepRifle(1 / 60);
  if (!rifleRuntime.cut) continue;
  assert.equal(rifleRuntime.groundCut?.target, "crawler");
  rifleRuntime.cut = false;
  groundContacts++;
  resistSawCut();
}
assert.equal(groundContacts, 1);
assert.equal(rifleRuntime.groundCut, undefined, "ground attack ends after recovery");
const encounter = new Encounter([0, 1, 0]);
const defender = { translation: () => player, linvel: () => new Vector3(), mass: () => 1, applyImpulse() {} };
const front = player.clone().add(new Vector3(0, 0, 1));
const back = player.clone().add(new Vector3(0, 0, -1));
equipWeapon(loaded("saw"));
setSawGuard(true);
stepRifle(0.2);
assert.equal(encounter.melee(defender, front, false), false);
assert.equal(rifleRuntime.deflect, 1);
assert.equal(useVitals.getState().hp, 100);
assert.equal(encounter.melee(defender, back, false), true);
assert.equal(encounter.hit(defender), true);
assert.equal(useVitals.getState().hp, 70);
pressTrigger();
stepRifle(0.1);
assert.equal(rifleRuntime.sinceShot, Infinity);
setSawGuard(false);
stepRifle(0.15);
assert.equal(rifleRuntime.sinceShot, 0);
rifleRuntime.trigger = false;
setSawGuard(true);
stepRifle(0.18);
assert.equal(encounter.melee(defender, front, false), true, "wind-up leaves the player open");
stepRifle(0.36);
assert.ok(rifleRuntime.cut);
rifleRuntime.cut = false;
for (let i = 0; i < 60; i++) stepRifle(1/60);
assert.equal(encounter.melee(defender, front, true), false);
toggleRifle();
assert.ok(!useRifle.getState().blocking && !rifleRuntime.guard);
encounter.reset();
equipWeapon(loaded("saw"));
pressTrigger();
rifleRuntime.trigger = false;
stepRifle(0.016);
stepRifle(CUT_TIME / SAW_ATTACKS[0].rate);
rifleRuntime.cut = false;
stepRifle(0.6);
pressTrigger();
rifleRuntime.trigger = false;
stepRifle(0.18);
assert.equal(rifleRuntime.attack, 1, "tap during recovery queues the reverse strike");
resetRifle();
console.log("PASS five attacks, recovery buffer, frontal guard, rear hits and gunfire");

globalThis.self = globalThis;
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(() => ({ name: "KHR_texture_basisu", loadTexture: async () => null }));
loader.register(() => ({ name: "EXT_texture_webp", loadTexture: async () => null }));
const load = async url => {
  const b = readFileSync("public" + url);
  return loader.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), "");
};
function checkSawHands(model, holder, label) {
  for (const [side, sign] of [["Right", 1], ["Left", -1]]) {
    const names = ["Index", "Middle", "Ring", "Pinky"];
    const joints = names.map(name => model.getObjectByName("mixamorig" + side + "Hand" + name + "1")).filter(Boolean);
    assert.ok(joints.length);
    const centre = new Vector3();
    for (const joint of joints) centre.add(holder.worldToLocal(joint.getWorldPosition(new Vector3())));
    centre.divideScalar(joints.length);
    const labelAt = label + " " + side + " " + centre.toArray().join(", ");
    assert.ok(Math.abs(centre.z - sign * 0.06) < 0.002, labelAt);
    assert.ok(centre.x * sign > 0.02 && Math.hypot(centre.x, centre.y + 0.005) < 0.055, labelAt);
  }
}

function checkChain(scene) {
  const held = scene.clone(true);
  const cutters = held.getObjectByName("chain");
  const joints = held.getObjectByName("chainJoints");
  assert.equal(cutters.count, 46);
  assert.equal(joints.count, cutters.count);
  const matrix = new Matrix4();
  const point = (mesh, i) => {
    mesh.getMatrixAt(i, matrix);
    return new Vector3().setFromMatrixPosition(matrix);
  };
  const rest = point(cutters, 10);
  const advance = createSawChain(held);
  advance(1/60, Infinity);
  const idle = point(cutters, 10);
  advance(1/60, CUT_TIME);
  const rev = point(cutters, 10);
  assert.ok(idle.z < rest.z && idle.z - rev.z > 3 * (rest.z - idle.z));
  assert.deepEqual(point(scene.getObjectByName("chain"), 10), rest, "a dropped saw must stay still");
  // One complete lap, including both bends, at idle and at contact speed.
  for (const fps of [10, 30, 60, 120]) {
    const model = scene.clone(true);
    const teeth = model.getObjectByName("chain");
    const pins = model.getObjectByName("chainJoints");
    const step = createSawChain(model);
    let previous = point(teeth, 10);
    const first = previous.clone();
    const speed = Math.min(25, 0.44 * fps);
    for (let frame = 0; frame < Math.ceil(teeth.count * fps / speed); ++frame) {
      step(1 / fps, CUT_TIME);
      const current = point(teeth, 10);
      assert.ok(Math.abs(current.distanceTo(previous) - 0.0362 * speed / fps) < 0.0002);
      const pin = point(pins, 10);
      assert.ok(Math.abs(current.distanceTo(pin) - 0.0181) < 0.0003);
      assert.ok(Math.abs(point(teeth, 11).distanceTo(pin) - 0.0181) < 0.0003);
      previous = current;
    }
    assert.ok(previous.distanceTo(first) < 0.017);
  }
  console.log("PASS chain idle, acceleration, continuous joints and independent models at 10–120 fps");
}

const { scene, animations } = await load(robotURL(1));
const upper = { chest: new Vector3(0, 1.3, 8), head: new Vector3(0, 1.65, 8) };
for (const weapon of ["saw", "machineGun"]) {
  const asset = await load(WEAPONS[weapon].url);
  if (weapon === "saw") checkChain(asset.scene);
  const bounds = new Box3().setFromObject(asset.scene);
  assert.ok(bounds.getSize(new Vector3()).z > 0.87);
  const rig = robotRig(scene, animations, weapon);
  if (weapon === "saw") {
    const sources = SAW_URLS.map(url => {
      const b = readFileSync("public" + decodeURI(url));
      return new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), "");
    });
    rig.mount.sword = buildSawMotion(rig.model, sources, false);
  }
  rig.mount.holder.add(asset.scene);
  const ai = new StalkerBrain(new Vector3(), 0, 0.2, weapon, armedProfile(weapon));
  player.z = 8;
  let strike = false;
  for (let i = 0; i < 60 * 8; ++i) {
    strike = ai.update(1/60, player, terrain, upper);
    rig.model.position.copy(ai.position);
    rig.model.rotation.y = ai.yaw;
    const contact = rig.pose(ai.motion, ai.time, 1/60, upper, ai.pivot);
    assert.notEqual(ai.motion, "Pounce");
    if (weapon === "saw") checkSawHands(rig.model, rig.mount.holder, ai.motion + " " + i);
    if (strike) {
      assert.ok(contact);
      break;
    }
  }
  assert.ok(ai.visible);
  assert.equal(strike, weapon === "saw");
  if (weapon === "machineGun") {
    assert.ok(ai.position.length() < 0.01);
    const muzzle = rig.mount.holder.localToWorld(RIFLE_POINTS.muzzle.clone());
    assert.ok(muzzle.z > 0.4 && muzzle.y > 0.8 && muzzle.y < 2.4, muzzle.toArray().join());
  }
  if (weapon === "saw") {
    const attacks = new Set();
    for (let n = 0; n < SAW_ATTACKS.length; n++) {
      for (let i = 0; i <= 72; ++i) {
        rig.pose("Claw", i / 30, 1/60, upper);
        checkSawHands(rig.model, rig.mount.holder, "robot swipe " + i);
        if (i === 39) {
          assert.equal(rig.mount.swingTime, CUT_TIME);
          attacks.add(rig.mount.attack);
        }
      }
    }
    assert.equal(attacks.size, SAW_ATTACKS.length);
  }
  rig.pose("Die", 1, 0.1);
  assert.equal(rig.mount.holder.visible, false);
  rig.dispose();
}
console.log("PASS both BlenderKit models, robot grip, pursuit, gunner distance and death");
loader.setDRACOLoader({ preload() {} });
loader.register(() => ({ name: "skeleton", loadMesh: async () => new Group() }));
for (const [url, scale] of [["characters/sample-hub-character", 1.5], ["obrii/pilot", 0.92]]) {
  const { scene: model } = await load("/3d-models/" + url + ".glb");
  model.scale.setScalar(scale);
  const bones = new Map();
  model.traverse(o => { if (o.isBone) bones.set(o.name.replace(/^mixamorig/i,"").toLowerCase(), o); });
  const grip = buildRifleGrip(bones);
  const holder = new Group();
  grip.right.hand.add(holder);
  holder.matrixAutoUpdate = false;
  holder.matrix.copy(grip.saw.holder);
  const sides = [];
  for (let frame = 0; frame <= SAW_PERIOD * 100; ++frame) {
    const t = frame / 100;
    solveSawGrip(model, grip, t, 1);
    checkSawHands(model, holder, url + " " + frame);
    if (t !== 0.32 && t !== CUT_TIME && t !== 0.63) continue;
    const tip = holder.localToWorld(new Vector3(0, 0, 1.065));
    if (t === CUT_TIME) assert.ok(tip.z > 1, tip.toArray().join());
    sides.push(tip.x);
  }
  assert.ok(sides[0] < sides[1] && sides[1] < sides[2]);
}
console.log("PASS both hands stay on the saw throughout the robot and player swings");
const ray = new RAPIER.Ray(new Vector3(), new Vector3());
const cut = dir => sawContact(world, ray, 0xffffffff, player, dir);
player.z = 0;
for (const [id, x, z] of [["near", 0.48, 1.25], ["far", 0, 1.95]]) {
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, 1, z));
  body.userData = { target: id };
  world.createCollider(RAPIER.ColliderDesc.capsule(0.6, 0.32), body);
}
world.step();
const forward = new Vector3(0, 0, 1);
assert.equal(cut(forward).target, "near");
assert.equal(cut(forward).damage, WEAPONS.saw.damage);
assert.equal(cut(forward).saw, true);
let pushes = 0;
const frontAim = { feet: new Vector3(0.48, 0, 1.25), alive: () => true, canKick: () => true, kick(dir) {
  assert.ok(dir.z > 0.9 && dir.y === 0);
  pushes++;
} };
const stopFront = registerTarget("near", () => assert.fail("no saw damage on kick"), frontAim);
const checkKick = id => crowdKick(world, ray, 0xffffffff, player, forward, id);
assert.equal(checkKick(), undefined, "single enemy does not trigger kick");
const stopSide = registerTarget("side", () => {}, {
  ...frontAim, feet: new Vector3(-1.3, 0, 0.7), kick() { assert.fail("pushed two enemies"); },
});
assert.equal(checkKick()?.target, "near");
assert.equal(crowdKick(world, ray, 0xffffffff, player, forward.clone().negate()), undefined);
equipWeapon(loaded("saw"));
pressTrigger();
rifleRuntime.trigger = false;
let followup = false;
for (let i = 0; i < 175; i++) {
  stepRifle(1 / 60, () => checkKick()?.target);
  if (!rifleRuntime.cut) continue;
  rifleRuntime.cut = false;
  if (rifleRuntime.kick) checkKick(rifleRuntime.kick).push();
  else {
    assert.equal(rifleRuntime.attack, 0, "kick preserves combo order");
    followup = true;
  }
}
assert.equal(pushes, 1);
assert.ok(followup);
resetRifle();
frontAim.feet.z = 3;
assert.equal(checkKick("near"), undefined, "cannot kick a target that dodged");
frontAim.feet.z = 1.25;
stopSide();
assert.equal(checkKick("near")?.target, "near", "locked kick can finish after the crowd disperses");
assert.equal(cut(new Vector3(0, 0, -1)), undefined);
world.createCollider(RAPIER.ColliderDesc.cuboid(1.5, 1, 0.1).setTranslation(0, 1, 0.6));
world.step();
assert.equal(cut(forward), undefined);
assert.equal(checkKick("near"), undefined, "wall stops a kick");
stopFront();
console.log("PASS single kick in crowd, no saw damage, follow-up, dodge and cover");
console.log("PASS melee direction, nearest target and wall occlusion");
world.free();
