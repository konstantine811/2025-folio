// node_modules/.bin/esbuild scripts/level-kit-dummy.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat --external:draco3d | node --input-type=module
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import RAPIER from "@dimforge/rapier3d-compat";
import { BufferAttribute, BufferGeometry, Texture, Vector3 } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { dummyRig, dummySize, DUMMY_MODELS, DUMMY_URLS } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/dummy-rig.ts";
import { bodyDouble, strideRatio } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/body-double.ts";
import { dummyClimb } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/dummy-climb.ts";
import { enemyPhase } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-tactics.ts";
import { levelDemo } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-demos.ts";
import { guardGuide, hunterGuide } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/dummy-guides.ts";
import { blowOf, dummySettings, kickImpulse, partName } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/dummy-settings.ts";
import { enemyTerrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-navigation.ts";
import { LiveBody } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/live-body.ts";
import { SCENERY_GROUPS, SCENERY_QUERY } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/physics-layers.ts";
import { masonry } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/wall/fracture.ts";
import { contentItemByKey, createObject } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-objects.ts";

import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { createEnemyRig, enemyClips } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-animation.ts";
import { EnemyBrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-brain.ts";
import { robotProfile, robotRig, robotURL, ROBOT_SCALE } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/robot-rig.ts";
import { resized, STALKER_PROFILE, StalkerBrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/stalker-brain.ts";
import { STALKER_SCALE } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/stalker-motion.ts";
import { stalkerRig, STALKER_URL } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/stalker-rig.ts";
import { dummyScale } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/dummy-rig.ts";
import { Encounter, useVitals } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/level-combat.ts";
import { usePlaySession } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/play-session.ts";
import { usePlayerPositionStore } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/physics-world/usePlayerPositionStore.ts";
import { URLS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-animation.ts";
import { RIFLE_MODEL } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-config.ts";

globalThis.window ??= globalThis;
await RAPIER.init();
const buffer = path => { const b = readFileSync("public" + path); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
globalThis.self ??= globalThis;
const draco = await createRequire(import.meta.url)("draco3d").createDecoderModule();
const loader = new GLTFLoader().setDRACOLoader({
  preload() {},
  decodeDracoFile(buffer, done, ids) {
    const decoder = new draco.Decoder(), mesh = new draco.Mesh();
    const geometry = new BufferGeometry();
    try {
      assert.ok(decoder.DecodeArrayToMesh(new Int8Array(buffer), buffer.byteLength, mesh).ok());
      for (const [name, id] of Object.entries(ids)) {
        const attr = decoder.GetAttributeByUniqueId(mesh, id);
        const size = attr.num_components(), count = size * mesh.num_points();
        const ptr = draco._malloc(count * 4);
        decoder.GetAttributeDataArrayForAllPoints(mesh, attr, draco.DT_FLOAT32, count * 4, ptr);
        const data = new Float32Array(draco.HEAPF32.buffer, ptr, count).slice();
        draco._free(ptr);
        geometry.setAttribute(name, new BufferAttribute(name === "skinIndex" ? new Uint16Array(data) : data, size));
      }
      const count = 3 * mesh.num_faces(), ptr = draco._malloc(count * 4);
      decoder.GetTrianglesUInt32Array(mesh, count * 4, ptr);
      geometry.setIndex(new BufferAttribute(new Uint32Array(draco.HEAPF32.buffer, ptr, count).slice(), 1));
      draco._free(ptr);
      done(geometry);
    } finally {
      draco.destroy(mesh);
      draco.destroy(decoder);
    }
  },
});
for (const name of ["skip-textures", "EXT_texture_webp", "KHR_texture_basisu"]) loader.register(() => ({ name, loadTexture: async () => new Texture() }));
const models = {};
for (const [look, url] of Object.entries(DUMMY_MODELS)) models[look] = (await loader.parseAsync(buffer(url), "")).scene;
let look;
const sources = DUMMY_URLS.map(url => new FBXLoader().parse(buffer(decodeURI(url)), ""));

function stage(options = {}, floor = [20, 0.1, 20], yaw = 0.7) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.numSolverIterations = 8;
  world.createCollider(RAPIER.ColliderDesc.cuboid(...floor).setTranslation(0, -0.1, 0).setCollisionGroups(SCENERY_GROUPS));
  world.step();
  const terrain = enemyTerrain({ world, rapier: RAPIER }, SCENERY_QUERY);
  const rig = dummyRig(models[look], sources, look, dummySize(look, "pilot", "d"));
  const live = new LiveBody({ world, rapier: RAPIER }, rig, dummySettings(options), new Vector3(), yaw);
  const at = name => rig.root.getObjectByName("mixamorig" + name).getWorldPosition(new Vector3());
  const bone = name => rig.root.getObjectByName("mixamorig" + name);
  const run = (seconds, each) => {
    for (let i = 0; i < seconds * 60; i++) {
      live.think(1 / 60, terrain);
      live.pull(world.timestep);
      world.step();
      live.record();
      live.draw(1);
      const { x, y, z } = live.hips;
      assert(Number.isFinite(x + y + z), "finite pose");
      each?.((i + 1) / 60);
    }
  };
  const hit = (part, dir, impulse) => live.strike(bone(part), at(part), new Vector3(...dir).normalize(), impulse);
  return { world, live, rig, at, run, hit };
}
const flat = v => Math.hypot(v.x, v.z);
const report = process.argv.includes("--log") || process.env.LOG;
const log = (...a) => report && console.log(...a);

/** Same order as Play: think, draw the physical pose, fit the four extremities,
 * then expose the moving surface for the next step. Compare the same frames
 * with and without the fit, including the moments between handholds. */
function checkClimbing(stalker, robot, hero, fps) {
  const level = levelDemo("crowd");
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.numSolverIterations = 8;
  world.createCollider(RAPIER.ColliderDesc.cuboid(20, .1, 20).setTranslation(0, -.1, 0).setCollisionGroups(SCENERY_GROUPS));
  world.step();
  const encounter = new Encounter(level.spawn);
  const terrain = enemyTerrain({ world, rapier: RAPIER }, SCENERY_QUERY, encounter);
  const player = new Vector3(...level.spawn).setY(hero === "wood" ? 1.5 : 1.1);
  usePlayerPositionStore.getState().setPosition(player);
  const height = hero === "wood" ? 2.42 : 1.74;
  encounter.sight.upperBody = { chest: player.clone().setY(height * .78), head: player.clone().setY(height * .94) };
  const pack = level.objects.filter(o => o.type === "enemy").map(o => {
    const role = o.dummy.role, bot = role === "robot";
    const rig = dummyRig(models.wood, sources, "wood", dummySize("wood", hero, o.id));
    const fit = dummyClimb(rig.root);
    const rest = (bot ? robot : stalker).scene;
    const actor = bot ? robotRig(rest, robot.animations) : stalkerRig(rest, stalker.animations);
    const ratio = strideRatio(rest, bot ? ROBOT_SCALE : STALKER_SCALE, rig);
    const profile = resized(bot ? robotProfile : STALKER_PROFILE, ratio);
    const start = new Vector3(...o.position);
    const brain = new StalkerBrain(start.clone(), o.rotation[1], enemyPhase(o.id), o.id, profile);
    const guide = hunterGuide(brain, actor, bodyDouble(rest, actor.model, rig), { terrain, encounter, sfx: () => null }, ratio);
    terrain.place(brain);
    const live = new LiveBody({ world, rapier: RAPIER }, rig, dummySettings({ role }), start, brain.yaw, guide);
    const pads = ["LeftHand", "RightHand", "LeftFoot", "RightFoot"].map(name => {
      const joint = rig.root.getObjectByName("mixamorig" + name);
      let tip;
      joint.traverse(b => { if (/ToeBase|middle1/i.test(b.name)) tip = b; });
      return () => new Vector3().setFromMatrixPosition(joint.matrixWorld).lerp(new Vector3().setFromMatrixPosition(tip.matrixWorld), .5);
    });
    return { role, brain, guide, live, fit, pads, rig };
  });
  assert.equal(pack.length, 14);
  const dt = 1 / fps, close = (.06 * height) ** 2;
  let frames = 0, before = 0, after = 0, soles = 0, palms = 0, top = 0, ms = 0;
  let hit, landed = false;
  const roles = new Set();
  for (let frame = 0; frame < 8 * fps; frame++) {
    // A half-second shader compilation while the group rushes in. Rapier
    // catches up in full, the render tick is clamped as in DummyBody.
    const stall = fps === 30 && frame === 9;
    const delta = stall ? .1 : dt;
    for (let step = 0; step < (stall ? 30 : 60 / fps); step++) {
      for (const a of pack) a.live.pull(world.timestep);
      world.step();
      for (const a of pack) a.live.record();
    }
    for (const { role, brain, guide, live, fit, pads, rig } of pack) {
      live.think(delta, terrain);
      if (stall) assert(live.standing, "a delayed frame cannot knock down a runner");
      brain.down = !live.standing;
      live.draw(1);
      const layer = brain.supports;
      const measure = layer && !layer.falling && layer.age > .28;
      const raw = measure && pads.map(at => at());
      const hips = rig.hips.matrixWorld.clone();
      const tick = performance.now();
      fit(brain, delta);
      ms += performance.now() - tick;
      assert(rig.hips.matrixWorld.equals(hips), "no procedural bending of the trunk");
      if (brain.down) { assert(!brain.handholds); continue; }
      assert(brain.handholds.length >= 12 && brain.handholds.length <= 20);
      assert(brain.handholds.every(p => Number.isFinite(p.x + p.y + p.z)));
      if (brain === hit && !layer) landed = true;
      if (!measure) continue;
      frames++;
      top = Math.max(top, layer.tier);
      assert(!layer.contacts.some(p => brain.handholds.includes(p)), "never grab one's own mesh");
      const touching = p => layer.contacts.some(q => p.distanceToSquared(q) < close);
      before += raw.some(touching);
      const placed = pads.map((at, i) => {
        const p = at();
        assert(p.distanceTo(raw[i]) < height * .2, "limited adjustment to the recording");
        return touching(p);
      });
      palms += placed[0] || placed[1];
      soles += placed[2] || placed[3];
      after += placed.some(Boolean);
      if (placed.some(Boolean)) roles.add(role);
      if (!hit && frame > 4 * fps && layer.air > brain.size && placed.some(Boolean)) {
        hit = brain;
        guide.hurt(false);
        assert(layer.falling, "a hit breaks the hold");
      }
    }
  }
  log("climb", { hero, fps, frames, before, after, palms, soles, top, fitMs: ms / (8 * fps) });
  assert(frames > fps && top >= 2 && top <= 3 && landed, "stacked, then dropped back to the ground");
  assert(after > before + frames * .12 && soles > fps && palms > fps, "closer contact across the stride");
  assert.deepEqual(roles, new Set(["stalker", "robot"]));
  assert.equal(useVitals.getState().hp, 100);
  for (const a of pack) { a.guide.leave(); a.live.dispose(); a.rig.dispose(); }
  world.free();
}

/** Sparring partners: each role hunts a still player in its own way and leaves no wound. */
async function checkRoles() {
  loader.setMeshoptDecoder(MeshoptDecoder);
  const load = async url => loader.parseAsync(buffer(url), "");
  const [stalker, robot, rifle] = await Promise.all([STALKER_URL, robotURL(1), RIFLE_MODEL].map(load));
  const rifles = URLS.map(url => new FBXLoader().parse(buffer(decodeURI(url)), ""));
  const wood = models.wood, clips = enemyClips(wood, rifles);
  const roles = {
    guard: [wood, dummyScale("wood"), (at, rig, st) => { const a = createEnemyRig(wood, rifle.scene, clips, 0.3); return [guardGuide(new EnemyBrain(at, 0, 0.3), a, bodyDouble(wood, a.root, rig), st, strideRatio(wood, dummyScale("wood"), rig)), a.root]; }],
    stalker: [stalker.scene, STALKER_SCALE, (at, rig, st) => { const a = stalkerRig(stalker.scene, stalker.animations); return [hunterGuide(new StalkerBrain(at, 0, 0.3, "", resized(STALKER_PROFILE, strideRatio(stalker.scene, STALKER_SCALE, rig))), a, bodyDouble(stalker.scene, a.model, rig), st), a.model]; }],
    robot: [robot.scene, ROBOT_SCALE, (at, rig, st) => { const a = robotRig(robot.scene, robot.animations); return [hunterGuide(new StalkerBrain(at, 0, 0.3, "", resized(robotProfile, strideRatio(robot.scene, ROBOT_SCALE, rig))), a, bodyDouble(robot.scene, a.model, rig), st), a.model]; }],
  };
  usePlaySession.setState({ playStatus: "ready", playMenu: null });
  checkClimbing(stalker, robot, "pilot", 60);
  checkClimbing(stalker, robot, "wood", 30);
  const player = new Vector3(0.4, 1.1, 14);
  for (const [role, [rest, scale, make]] of Object.entries(roles)) {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.numSolverIterations = 8;
    world.createCollider(RAPIER.ColliderDesc.cuboid(40, 0.1, 40).setTranslation(0, -0.1, 0).setCollisionGroups(SCENERY_GROUPS));
    world.step();
    const encounter = new Encounter([0, 1.1, 14]);
    const terrain = enemyTerrain({ world, rapier: RAPIER }, SCENERY_QUERY, encounter);
    const rig = dummyRig(wood, sources, "wood", dummySize("wood", "pilot", role));
    const size = strideRatio(rest, scale, rig);
    const [guide, actor] = make(new Vector3(), rig, { terrain, encounter, sfx: () => null });
    const live = new LiveBody({ world, rapier: RAPIER }, rig, dummySettings(), new Vector3(), 0, guide);
    usePlayerPositionStore.getState().setPosition(player);
    encounter.sight.upperBody = { chest: new Vector3(0.4, 1.35, 14), head: new Vector3(0.4, 1.7, 14) };
    const spot = (model, name) => model.getObjectByName("mixamorig" + name).getWorldPosition(new Vector3());
    const seen = new Set(), worst = { hand: 0, sole: 0, low: 9 };
    let fell = 0, tracked = 0, frames = 0, when, far = 0, top = 0;
    const tick = () => {
      live.think(1 / 60, terrain); live.pull(world.timestep); world.step(); live.record(); live.draw(1);
      assert(Number.isFinite(live.hips.x + live.hips.y));
      seen.add(guide.brain.motion ?? guide.brain.mode);
      if (live.mode === "down") fell++;
    };
    for (let i = 0; i < 60 * 12; i++) {
      tick();
      top = Math.max(top, guide.position.y);
      far = Math.max(far, Math.hypot(guide.position.x, guide.position.z));
      if (i < 60) continue;
      actor.updateMatrixWorld(true);
      frames++;
      const pelvis = live.muscles[0], error = live.hipsNow.distanceTo(pelvis.at);
      if (error > tracked) { tracked = error; when = `${guide.brain.motion} ${(guide.brain.time ?? 0).toFixed(2)}`; }
      for (const side of ["Left", "Right"]) {
        // The hands keep the direction of the enemy's, the ankles its place.
        const gap = spot(rig.root, side + "Foot").distanceTo(spot(actor, side + "Foot"));
        if (gap > worst.sole) worst.sole = gap;
        worst.low = Math.min(worst.low, spot(rig.root, side + "ToeBase").y);
        worst.hand = Math.max(worst.hand, spot(rig.root, side + "Hand").distanceTo(spot(actor, side + "Hand")));
      }
    }
    log("role", role, { size: +size.toFixed(2), seen: [...seen].join(), fell, tracked: +tracked.toFixed(2), when, far: +far.toFixed(1), top: +top.toFixed(2), foot: +worst.sole.toFixed(2), hand: +worst.hand.toFixed(2), lowToe: +worst.low.toFixed(2), hp: useVitals.getState().hp });
    assert.equal(fell, 0, role + " trips on its own");
    assert(far > 3, role + " comes for the player");
    assert.equal(useVitals.getState().hp, 100, role + " does no harm");
    for (const motion of { guard: ["engage"], stalker: ["Sprint", "Claw"], robot: ["Sprint", "Claw"] }[role]) assert(seen.has(motion), role + " " + motion);
    // Knocked over it stops thinking, gets up and comes back.
    const bone = rig.root.getObjectByName("mixamorigSpine2");
    live.strike(bone, bone.getWorldPosition(new Vector3()), new Vector3(0, 0, -1), 420);
    let up = 0, deep = 9, part;
    for (let i = 0; i < 60 * 9; i++) { tick(); if (!up && live.mode === "stand") up = i / 60; for (const n of ["Head", "Hips", "LeftHand", "RightFoot"]) { const { y } = spot(rig.root, n); if (y < deep) { deep = y; part = `${n} at ${(i / 60).toFixed(2)} ${live.mode}`; } } }
    log("  fall", role, { up, deep: +deep.toFixed(2), part, mode: live.mode, motion: guide.brain.motion ?? guide.brain.mode });
    assert(up > 1 && live.standing && deep > -0.1, role + " gets up");
    guide.leave();
  }
}
await checkRoles();
// White, and as tall as the hero to within a few centimetres of their own.
for (const [name, source] of Object.entries(models)) for (const hero of ["wood", "pilot"]) {
  const sizes = ["a", "b", "c", "d"].map(id => {
    const { root } = dummyRig(source, sources, name, dummySize(name, hero, id));
    const point = new Vector3();
    let top = 0;
    root.updateMatrixWorld(true);
    root.traverse(mesh => {
      if (!mesh.isSkinnedMesh) return;
      for (let i = 0; i < mesh.geometry.attributes.position.count; i += 5) top = Math.max(top, mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld).y);
    });
    return top;
  });
  log("height", name, "beside", hero, sizes.map(v => v.toFixed(2)).join());
  const tall = { wood: 2.42, pilot: 1.74 }[hero];
  assert(sizes.every(v => Math.abs(v - tall) < 0.05 * tall) && new Set(sizes).size > 1, "as tall as the hero");
}
for (look of Object.keys(models)) {
log("== " + look);
{ // The soles stay as flat as in the recording, at once and after getting up.
  const s = stage();
  const twin = dummyRig(models[look], sources, look, dummySize(look, "pilot", "d"));
  const pitch = (rig, side) => {
    const [ankle, toe] = ["Foot", "ToeBase"].map(end => rig.root.getObjectByName("mixamorig" + side + end).getWorldPosition(new Vector3()));
    return { toe: toe.y, angle: Math.atan2(toe.y - ankle.y, Math.hypot(toe.x - ankle.x, toe.z - ankle.z)) * 180 / Math.PI };
  };
  const check = when => {
    twin.sample(s.live.clock);
    twin.root.updateMatrixWorld(true);
    for (const side of ["Left", "Right"]) {
      const now = pitch(s.rig, side), take = pitch(twin, side);
      log("soles", when, side, "tilt", (now.angle - take.angle).toFixed(1), "lift", (now.toe - take.toe).toFixed(3), "recorded toe", take.toe.toFixed(3));
      assert(Math.abs(now.angle - take.angle) < 4, when + ": tilted foot " + (now.angle - take.angle).toFixed(1));
      assert(Math.abs(now.toe - take.toe) < 0.03, when + ": foot off the floor");
    }
  };
  s.run(2);
  check("standing");
  s.hit("Spine2", [0, 0, 1], 400);
  s.run(8);
  assert(s.live.standing);
  check("after a fall");
  s.hit("Spine1", [0, 0, 1], 150);
  s.run(4);
  check("after a step");
}
{ // Stands on its feet for a while, still and upright.
  const s = stage();
  const tall = s.at("Head").y;
  let sway = 0;
  s.run(1);
  const head = s.at("Head");
  s.run(4, () => { sway = Math.max(sway, s.at("Head").distanceTo(head)); });
  log("stand", { tall, head: s.at("Head").y, sway, foot: s.at("LeftFoot").y, slide: flat(s.live.hips) });
  assert.equal(s.live.mode, "stand");
  assert(Math.abs(s.at("Head").y - tall) < 0.06, "keeps its height");
  assert(sway < 0.06, "no jitter");
}

const bullet = blowOf({ damage: 14 }, "machineGun").impulse;
{ // One round moves the shoulder it hit, along the shot, and springs back.
  const s = stage();
  s.run(1);
  const [left, right] = [s.at("LeftArm"), s.at("RightArm")];
  s.hit("LeftArm", [0, 0, 1], bullet);
  let near = 0, twist = 0;
  s.run(0.4, () => {
    const back = s.at("LeftArm").z - left.z;
    near = Math.max(near, back);
    twist = Math.max(twist, back - (s.at("RightArm").z - right.z));
  });
  s.run(1.5);
  log("bullet", { near, twist, width: left.distanceTo(right), back: s.at("LeftArm").distanceTo(left), mode: s.live.mode });
  assert(near > 0.05 && twist > 0.07 * left.distanceTo(right), "the struck shoulder goes back");
  assert(s.at("LeftArm").distanceTo(left) < 0.08 && s.live.standing, "and returns");
}
{ // A leg takes the weight out from under it more than the chest does.
  const drop = part => {
    const s = stage();
    s.run(1);
    const y = s.live.hips.y;
    let low = y;
    // Without the catching steps, which lower the hips by themselves.
    s.live.stepBack = () => false;
    for (let i = 0; i < 3; i++) { s.hit(part, [0, 0, 1], bullet * 1.5); s.run(0.1, () => { low = Math.min(low, s.live.hips.y); }); }
    s.run(0.6, () => { low = Math.min(low, s.live.hips.y); });
    return y - low;
  };
  const leg = drop("LeftLeg"), chest = drop("Spine2");
  log("drop", { leg, chest });
  assert(leg > chest, "shot knee sags");
}
{ // A strong push is caught by steps: some foot always stands still. Then a full series puts it down.
  const s = stage();
  s.run(1);
  assert(!s.hit("Spine1", [0, 0, 1], 170));
  const track = [];
  s.run(1.4, () => track.push([s.at("LeftFoot").z, s.at("RightFoot").z]));
  // For a sixth of a second at a time one foot stands and the other passes it.
  const stood = [0, 0];
  for (let i = 10; i < 60; i++) {
    const moved = [0, 1].map(foot => Math.abs(track[i][foot] - track[i - 10][foot]));
    for (const foot of [0, 1]) if (moved[foot] < 0.06 && moved[1 - foot] > 0.25) stood[foot]++;
  }
  log("kick steps", JSON.stringify({ back: s.live.hips.z, stood, mode: s.live.mode, head: s.at("Head").y }));
  assert(s.live.hips.z > 0.45 && s.live.hips.z < 2 && s.live.standing, "steps back");
  assert(stood[0] > 1 && stood[1] > 1, "on alternate feet, without sliding");
  s.run(3);
  assert(s.live.standing && s.at("Head").y > 1.4);
  const sword = blowOf({ blade: true, damage: 32 }, "sword").impulse;
  let fell = false;
  for (const impulse of [sword, sword, sword * 1.4 + kickImpulse(true)]) { fell = s.hit("Spine2", [0.4, 0, 1], impulse); s.run(0.6); }
  assert(fell, "a full series knocks it over");
}
{ // The boot throws it: off the floor, metres away, down, and up again.
  const s = stage();
  s.run(1);
  assert(s.live.throwOff(new Vector3(0, 0, 1), kickImpulse(false)));
  let air = 0, rose = 0, deep = 9;
  s.run(7, t => {
    if (t < 1) air = Math.max(air, Math.min(s.at("LeftFoot").y, s.at("RightFoot").y));
    deep = Math.min(deep, s.at("Head").y, s.at("Hips").y);
    if (!rose && s.live.standing) rose = t;
  });
  log("kick throw", JSON.stringify({ air, rose, deep, far: flat(s.live.hips) }));
  assert(air > 0.25 && flat(s.live.hips) > 1.8 && flat(s.live.hips) < 6 && rose > 2 && deep > -0.05, "flies and gets up");
  assert(!stage({ mass: 200, balance: 1 }).live.throwOff(new Vector3(0, 0, 1), kickImpulse(false)), "too heavy to throw");
}
for (const [name, dir, part] of [["back", [0, 0, 1], "Spine2"], ["face", [0, 0, -1], "Spine2"], ["side", [1, 0, 0], "Head"], ["blast", [0.5, 0.6, 0.5], "Hips"]]) {
  // Falls, lies on the floor, then stands up to its full height, whichever way it fell.
  const s = stage({}, undefined, Math.PI);
  s.run(0.5);
  const tall = s.at("Head").y;
  assert(s.hit(part, dir, name === "blast" ? 480 : 400), name + " falls");
  let low = 9, deep = 9, fast = 0, before;
  s.run(1.6, () => { low = Math.min(low, s.at("Head").y); });
  assert(low < 0.55, name + " reaches the floor");
  let rose = 0;
  before = s.at("Head");
  s.run(6, t => {
    for (const part of ["Head", "Hips", "LeftHand", "RightHand", "LeftFoot", "RightFoot"]) deep = Math.min(deep, s.at(part).y);
    const head = s.at("Head");
    fast = Math.max(fast, head.distanceTo(before) * 60);
    before = head;
    if (!rose && s.live.standing) rose = t;
  });
  log(name, { low, deep, fast, rose, head: s.at("Head").y, tall });
  assert(s.live.standing && Math.abs(s.at("Head").y - tall) < 0.08, name + " stands up again");
  assert(deep > -0.08, name + " stays above the floor");
  assert(fast < 6, name + " rises without a jump");
}
for (const yaw of [0, Math.PI, 2.4]) { // The body faces where its marker points.
  const s = stage({}, undefined, yaw);
  s.run(0.5);
  const toes = s.at("LeftToeBase").sub(s.at("LeftFoot")).add(s.at("RightToeBase")).sub(s.at("RightFoot"));
  assert(toes.x * Math.sin(yaw) + toes.z * Math.cos(yaw) > 0.1, "faces backwards at " + yaw);
}
{ // Heavier, and steadier, means less movement. A blow of no force does nothing.
  const push = options => { const s = stage(options); s.run(0.5); s.hit("Spine1", [0, 0, 1], 150); s.run(1.2); return s.live.hips.z; };
  const light = push({ mass: 50, balance: 1 }), heavy = push({ mass: 160 }), none = push({ force: 0 });
  log("mass", { light, heavy, none });
  assert(light > heavy * 1.5 && Math.abs(none) < 0.05);
}
{ // `rise: 0` stays down. Pushed over a ledge it comes back to the marker.
  const s = stage({ rise: 0 });
  s.run(0.3);
  s.hit("Spine2", [0, 0, 1], 500);
  s.run(9);
  assert.equal(s.live.mode, "down");
  const e = stage({}, [1.2, 0.1, 1.2]);
  e.run(0.3);
  e.hit("Spine2", [0, 0, 1], 500);
  let lowest = 0;
  e.run(5, () => { lowest = Math.min(lowest, e.live.hips.y); });
  log("ledge", { lowest, mode: e.live.mode });
  assert(lowest < -10 && flat(e.live.hips) < 0.3 && e.live.standing, "respawns");
}
{ // A sword driven down into a body on the floor makes it jump and keeps it there longer.
  const s = stage();
  s.run(0.5);
  s.hit("Spine2", [0, 0, 1], 400);
  s.run(1.5);
  assert.equal(s.live.mode, "down");
  const feet = s.at("LeftFoot").y, head = s.at("Head").y;
  s.hit("Spine1", [0, -1, 0.3], blowOf({ blade: true, damage: 20 * 3.2 }, "sword").impulse);
  let jump = 0, nod = 0, rose = 0;
  s.run(5, t => { jump = Math.max(jump, s.at("LeftFoot").y - feet); nod = Math.max(nod, t < 0.5 ? s.at("Head").y - head : 0); if (!rose && s.live.mode !== "down") rose = t; });
  log("slam", { jump: +jump.toFixed(3), nod, rose });
  assert(jump + nod > 0.08 && jump + nod < 0.75, "the body folds around the blade");
  assert(rose > 1, "and stays down for a while");
}
}

assert.equal(partName("mixamorigLeftForeArm"), "Передпліччя · ліва сторона");
assert.equal(partName("mixamorigSpine2"), "Торс");
assert.equal(blowOf({ damage: 90 }, "ak").name, "Вибух");
assert.equal(blowOf({ damage: 2 }, "ak").name, "Вогонь");

// Upright blocks crumble, slabs and moving crates do not, and Details can overrule.
const make = (key, patch) => ({ ...createObject(contentItemByKey(key).make(), [0, 0, 0]), ...patch });
for (const key of ["cube", "wall", "pillar"]) assert(masonry(make(key)), key);
for (const key of ["floor", "platform", "crate", "sphere"]) assert(!masonry(make(key)), key);
assert(!masonry(make("wall", { breakable: false })) && masonry(make("platform", { breakable: true })));
assert(!masonry(make("wall", { id: "gh9-depot-wall" })), "the greenhouse keeps its own choice");
console.log("PASS training dummy: roles without harm, stance, blows, steps, falls, getting up, weight, ledge; crumbling blocks");
