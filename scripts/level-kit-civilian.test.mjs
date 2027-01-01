// node_modules/.bin/esbuild scripts/level-kit-civilian.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
// Peaceful people of the market: they stroll without sliding feet, keep apart, run from shots,
// go back to their place, and a touch bends the part of the body it lands on.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import RAPIER from "@dimforge/rapier3d-compat";
import { Texture, Vector3 } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { usePlayerPositionStore } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/physics-world/usePlayerPositionStore.ts";
import { rifleRuntime } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-store.ts";
import { Civilian, CIVILIAN_URLS, civilianGuide, civilianPose } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/civilian.ts";
import { dummyRig, dummySize, DUMMY_MODELS, DUMMY_URLS } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/dummy-rig.ts";
import { dummySettings } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/dummy-settings.ts";
import { enemyTerrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-navigation.ts";
import { LiveBody } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/live-body.ts";
import { parkourYard } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/parkour-yard.ts";
import { SCENERY_GROUPS, SCENERY_QUERY } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/physics-layers.ts";
import { usePlaySession } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/play-session.ts";

globalThis.window ??= globalThis;
globalThis.self ??= globalThis;
const warn = console.warn;
console.warn = (...a) => /deprecated|FBXLoader|polygon|skinning/i.test(String(a[0])) || warn(...a);
// The same market every time.
let seed = 7;
Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
await RAPIER.init();
const buffer = path => { const b = readFileSync("public" + decodeURI(path)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
for (const name of ["skip-textures", "EXT_texture_webp", "KHR_texture_basisu"]) loader.register(() => ({ name, loadTexture: async () => new Texture() }));
const LOOK = "pilot", { scene } = await loader.parseAsync(buffer(DUMMY_MODELS[LOOK]), "");
const fbx = url => new FBXLoader().parse(buffer(url), "");
const rises = DUMMY_URLS.map(fbx), takes = CIVILIAN_URLS.map(fbx);
usePlaySession.setState({ playStatus: "ready", playMenu: false });
const dt = 1 / 60;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const log = (...a) => process.env.LOG && console.log(...a);

function ground(boxes = []) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.numSolverIterations = 8;
  world.createCollider(RAPIER.ColliderDesc.cuboid(60, .1, 60).setTranslation(0, -.1, 0).setCollisionGroups(SCENERY_GROUPS));
  for (const [x, z, w, d] of boxes) world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, .5, d / 2).setTranslation(x, .5, z).setCollisionGroups(SCENERY_GROUPS));
  world.step();
  return { world, terrain: enemyTerrain({ world, rapier: RAPIER }, SCENERY_QUERY) };
}
const person = (terrain, crowd, at, yaw, strolls, id) => {
  const rig = dummyRig(scene, rises, LOOK, dummySize(LOOK, "pilot", id));
  const who = new Civilian(at, yaw, strolls, id, crowd);
  return { rig, who, guide: civilianGuide(who, civilianPose(scene, LOOK, rig, rises[0], takes), { terrain, encounter: { civilians: crowd } }) };
};
const player = at => usePlayerPositionStore.getState().setPosition(at);

{ // Feet on the ground keep their spot while walking and while running.
  const { terrain } = ground(), crowd = new Set();
  const { rig, who, guide } = person(terrain, crowd, new Vector3(), 0, true, "a");
  player(new Vector3(0, 1, -40));
  for (const [name, speed, limit] of [["walk", 1.2, .35], ["run", 3.3, .8]]) {
    const slides = [];
    let last;
    for (let i = 0; i < 240; i++) {
      who.speed = speed;
      who.phase += speed * dt / ((name === "walk" ? 1.72 : 2.9) * rig.standing / 1.03);
      who.position.z += speed * dt;
      rig.root.position.copy(who.position);
      guide.pose();
      rig.root.updateMatrixWorld(true);
      const feet = ["LeftToeBase", "RightToeBase"].map(n => rig.root.getObjectByName("mixamorig" + n).getWorldPosition(new Vector3()));
      const low = feet[0].y < feet[1].y ? 0 : 1;
      if (last?.low === low && feet[low].y < .05) slides.push(flat(feet[low], last.feet[low]) / dt);
      last = { feet, low };
    }
    slides.sort((a, b) => a - b);
    const mid = slides[Math.floor(slides.length / 2)];
    log(name, "slides at", mid?.toFixed(2), "m/s,", slides.length, "frames", (rig.standing).toFixed(2));
    assert.ok(slides.length > 40 && mid < limit, `${name}: feet slide at ${mid} m/s`);
  }
}
{ // Turning on the spot: the feet step round one after the other, and the one that stands does not swivel.
  const { terrain } = ground();
  player(new Vector3(0, 1, -40));
  for (const angle of [.6, Math.PI / 2, -Math.PI / 2, 2.9]) {
    const crowd = new Set(), { rig, who, guide } = person(terrain, crowd, new Vector3(), 0, false, "turn" + angle);
    const model = rig.model, bone = name => model.getObjectByName("mixamorig" + name);
    // Somebody to look at.
    who.facing = who.gaze = angle;
    let slid = 0, lifted = [0, 0], last, low;
    for (let i = 0; i < 200; i++) {
      guide.step(dt);
      rig.root.position.copy(who.position);
      rig.root.rotation.y = who.yaw;
      guide.pose();
      rig.root.updateMatrixWorld(true);
      const feet = ["LeftToeBase", "RightToeBase"].map(n => bone(n).getWorldPosition(new Vector3()));
      low ??= feet.map(f => f.y);
      feet.forEach((f, k) => { lifted[k] = Math.max(lifted[k], f.y - low[k]); });
      if (last) for (const k of [0, 1]) if (who.pivot && feet[k].y - low[k] < .012 && last[k].y - low[k] < .012) slid = Math.max(slid, flat(feet[k], last[k]) / dt);
      last = feet;
    }
    log("turn", angle.toFixed(1), "slides", slid.toFixed(2), "m/s, lifts", lifted.map(x => x.toFixed(2)).join(" "), "yaw", who.yaw.toFixed(2));
    assert.ok(Math.abs(Math.atan2(Math.sin(who.yaw - angle), Math.cos(who.yaw - angle))) < .31, "faces the other way");
    assert.ok(Math.min(...lifted) > .03 && slid < .45, `steps round: lift ${lifted}, slide ${slid}`);
  }
}
{ // The whole market for two minutes: everybody goes somewhere, nobody walks through anybody.
  const level = parkourYard(), people = level.objects.filter(o => o.type === "enemy" && o.position[2] < -10);
  const { world, terrain } = ground(level.objects.filter(o => o.name === "Ятка").map(o => [o.position[0] - Math.sign(o.position[0]) * .55, o.position[2], .72, 3]));
  player(new Vector3(0, 1, 20));
  const crowd = new Set();
  const all = people.map(o => new Civilian(new Vector3(...o.position), o.rotation[1], o.dummy.role === "stroll", o.id, crowd));
  all.forEach(c => crowd.add(c));
  const walked = new Map(all.map(c => [c, 0])), before = new Map(all.map(c => [c, c.position.clone()]));
  let touching = 0, top = 0;
  const hero = new Vector3(0, 1, 20);
  for (let i = 0; i < 120 * 60; i++) {
    for (const c of all) {
      const yaw = c.yaw;
      c.update(dt, hero, terrain, 1);
      const step = flat(c.position, before.get(c));
      walked.set(c, walked.get(c) + step);
      top = Math.max(top, step / dt);
      if (step > 1e-4) assert.ok(Math.cos(c.yaw - Math.atan2(c.position.x - before.get(c).x, c.position.z - before.get(c).z)) > .99, "walks where they look");
      assert.ok(Math.abs(c.yaw - yaw) < 3.5 * dt, "turns at a human pace");
      before.get(c).copy(c.position);
    }
    for (let a = 0; a < all.length; a++) for (let b = a + 1; b < all.length; b++) if (flat(all[a].position, all[b].position) < .36) touching++;
  }
  const strollers = all.filter(c => c.strolls), sellers = all.filter(c => !c.strolls);
  const trips = strollers.map(c => walked.get(c));
  log("walked", trips.map(x => x.toFixed(0)).join(" "), "touching", (touching / 7200).toFixed(3), "per frame, top", top.toFixed(2));
  assert.ok(Math.min(...trips) > 12, "everybody goes about: " + Math.min(...trips));
  assert.ok(top < 1.5 && touching / 7200 < .04, `calm ${top}, in each other ${touching / 7200}`);
  assert.ok(sellers.every(c => flat(c.position, c.home) < .01), "sellers stay");
  assert.ok(strollers.every(c => flat(c.position, c.home) < 14), "and nobody leaves");
  // A shot nearby: the strollers run away from it, and later they are calm again.
  hero.set(0, 1, -20);
  const near = strollers.map(c => flat(c.position, hero));
  rifleRuntime.shots++;
  top = 0;
  for (let i = 0; i < 150; i++) for (const c of all) { c.update(dt, hero, terrain, 1); top = Math.max(top, c.speed); }
  const gained = strollers.map((c, i) => flat(c.position, hero) - near[i]);
  log("fled", gained.map(x => x.toFixed(1)).join(" "), "at", top.toFixed(1));
  assert.ok(top > 2.6 && gained.filter(x => x > 1.5).length >= strollers.length * .6, "run away");
  for (let i = 0; i < 900; i++) for (const c of all) c.update(dt, hero, terrain, 1);
  assert.ok(strollers.every(c => c.speed < 1.6), "calm again");
  world.free();
}
{ // A hand on the shoulder: that part gives way first, the body steps aside, stays up and goes back.
  const { world, terrain } = ground(), crowd = new Set();
  player(new Vector3(0, 1, 30));
  const { rig, who, guide } = person(terrain, crowd, new Vector3(), 0, false, "b");
  const bone = name => rig.root.getObjectByName("mixamorig" + name), at = name => bone(name).getWorldPosition(new Vector3());
  // The picture alone, then the body that takes over from it.
  guide.step(dt); rig.root.position.copy(guide.position); guide.pose(); rig.root.updateMatrixWorld(true);
  const picture = ["Head", "LeftHand", "RightFoot"].map(at);
  const live = new LiveBody({ world, rapier: RAPIER }, rig, dummySettings({ role: "stay" }), guide.position, guide.yaw, guide);
  live.settle();
  const run = (seconds, each) => {
    for (let i = 0; i < seconds * 60; i++) {
      live.think(dt, terrain);
      each?.(i * dt);
      live.pull(world.timestep); world.step(); live.record(); live.draw(1);
    }
  };
  live.think(dt, terrain); live.draw(1);
  assert.ok(live.atEase, "at ease from the start");
  ["Head", "LeftHand", "RightFoot"].forEach((name, i) => assert.ok(at(name).distanceTo(picture[i]) < .02, name + " jumps by " + at(name).distanceTo(picture[i])));
  run(1);
  const rest = { shoulder: at("LeftArm"), hips: at("Hips"), feet: live.feet.clone() }, dir = new Vector3(-1, 0, 0);
  let lead = 0, far = 0;
  run(.8, t => {
    live.leanOn(bone("LeftArm"), at("LeftArm"), dir, 1.2, dt);
    if (t < .4) lead = Math.max(lead, (rest.shoulder.x - at("LeftArm").x) - (rest.hips.x - at("Hips").x));
    far = Math.max(far, rest.feet.x - live.feet.x);
  });
  log("shoulder ahead of the hips by", lead.toFixed(3), "stepped", far.toFixed(2));
  assert.ok(lead > .04, "the touched part gives way first: " + lead);
  assert.ok(far > .2 && far < 1.6, "steps aside " + far);
  assert.ok(live.standing && !live.atEase, "on its feet");
  run(1.5);
  assert.ok(live.standing, "does not fall afterwards");
  run(6);
  log("back within", flat(live.feet, who.home).toFixed(2), live.atEase);
  assert.ok(live.atEase && flat(live.feet, who.home) < .35, "goes back to the place " + flat(live.feet, who.home));
  // A runner caught against the core can touch for only one frame. The
  // civilian still finishes a sidestep, without teleporting or toppling.
  const before = live.feet.clone();
  live.leanOn(bone("LeftArm"), at("LeftArm"), dir, 3.2, dt, .65);
  assert.equal(flat(live.feet, before), 0, "the push starts a step, not a translation");
  run(.8, () => assert.ok(live.standing));
  assert.ok(Math.abs(before.x - live.feet.x - .65) < .03, "one contact clears the runner's path");
  live.dispose();
  assert.equal(world.bodies.len(), 0, "the limbs leave the world");
  world.free();
}
console.log("PASS civilians: gait, crowd, fright, touch, way back");
