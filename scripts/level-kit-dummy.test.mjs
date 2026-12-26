// node_modules/.bin/esbuild scripts/level-kit-dummy.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat --external:draco3d | node --input-type=module
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import RAPIER from "@dimforge/rapier3d-compat";
import { BufferAttribute, BufferGeometry, Texture, Vector3 } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { dummyRig, DUMMY_MODELS, DUMMY_URLS } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/dummy-rig.ts";
import { blowOf, dummySettings, kickImpulse, partName } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/dummy-settings.ts";
import { enemyTerrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-navigation.ts";
import { LiveBody } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/live-body.ts";
import { SCENERY_GROUPS, SCENERY_QUERY } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/physics-layers.ts";
import { masonry } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/wall/fracture.ts";
import { contentItemByKey, createObject } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-objects.ts";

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
for (const name of ["skip-textures", "EXT_texture_webp"]) loader.register(() => ({ name, loadTexture: async () => new Texture() }));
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
  const rig = dummyRig(models[look], sources, look);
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

for (look of Object.keys(models)) {
log("== " + look);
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
  log("bullet", { near, twist, back: s.at("LeftArm").distanceTo(left), mode: s.live.mode });
  assert(near > 0.05 && twist > 0.035, "the struck shoulder goes back");
  assert(s.at("LeftArm").distanceTo(left) < 0.08 && s.live.standing, "and returns");
}
{ // A leg takes the weight out from under it more than the chest does.
  const drop = part => {
    const s = stage();
    s.run(1);
    const y = s.live.hips.y;
    let low = y;
    for (let i = 0; i < 3; i++) { s.hit(part, [0, 0, 1], bullet * 1.5); s.run(0.1, () => { low = Math.min(low, s.live.hips.y); }); }
    s.run(0.6, () => { low = Math.min(low, s.live.hips.y); });
    return y - low;
  };
  const leg = drop("LeftLeg"), chest = drop("Spine2");
  log("drop", { leg, chest });
  assert(leg > chest, "shot knee sags");
}
{ // The kick drives it back on its feet; three quick cuts and a push put it down.
  const s = stage();
  s.run(1);
  assert(!s.hit("Spine1", [0, 0, 1], kickImpulse(false)));
  s.run(1.4);
  log("kick", { back: s.live.hips.z, mode: s.live.mode, head: s.at("Head").y });
  assert(s.live.hips.z > 0.7 && s.live.hips.z < 2.4 && s.live.standing, "one step back");
  s.run(3);
  assert(s.live.standing && s.at("Head").y > 1.4);
  const sword = blowOf({ blade: true, damage: 32 }, "sword").impulse;
  let fell = false;
  for (const impulse of [sword, sword, sword * 1.4 + kickImpulse(true)]) { fell = s.hit("Spine2", [0.4, 0, 1], impulse); s.run(0.6); }
  assert(fell, "a full series knocks it over");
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
console.log("PASS training dummy: stance, blows, steps, falls, getting up, weight, ledge; crumbling blocks");
