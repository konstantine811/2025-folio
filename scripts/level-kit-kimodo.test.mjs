// node_modules/.bin/esbuild scripts/level-kit-kimodo.test.mjs --bundle --platform=node --format=esm | node --input-type=module
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Bone, Group, Quaternion, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { describeMotion } from "./kimodo/commands.mjs";
import { localRequest } from "./kimodo/server.mjs";
import { readMotion } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/character-animation/generated-motion.ts";
import { PoseLayer, readPoses, setTrack, ZERO } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/character-animation/pose-corrections.ts";
import { buildPreview } from "../src/components/page-partials/pages/experimental/animation-studio/level-preview.ts";

const req = { socket: { remoteAddress: "::ffff:127.0.0.1" }, headers: { host: "localhost:5173", origin: "http://localhost:5173", "x-level-kit": "kimodo" } };
assert.equal(localRequest(req), true);
assert.equal(localRequest({ ...req, socket: { remoteAddress: "192.168.0.5" } }), false);
assert.equal(localRequest({ ...req, headers: { ...req.headers, origin: "https://other.example" } }), false);
assert.equal(localRequest({ ...req, headers: { ...req.headers, host: "other.example", origin: "https://other.example" } }), false);
assert.equal(localRequest({ ...req, headers: { host: req.headers.host } }), false);

assert.deepEqual(describeMotion("Підніми обидві руки, потім помахай лівою рукою"), [
  { name: "lift", side: "both" }, { name: "wave", side: "left" },
]);
assert.deepEqual(describeMotion("Зроби кілька кроків, потім зупинись").map(a => a.name), ["walk", "stop"]);
assert.equal(describeMotion("нічого з переліку"), null);
assert.equal(describeMotion("nod then crouch then wave then walk then jump"), null);

const id = "motion.12345678-1234-4321-a678-0123456789ab";
const rotations = {};
for (const name of ["hips", "spine", "spine1", "spine2", "neck", "head",
  ...["left", "right"].flatMap(s => ["shoulder", "arm", "forearm", "hand", "upleg", "leg", "foot", "toebase"].map(t => s+t))]) {
  rotations[name] = [0, 0, 0, 32767, 0, 0, 0, 32767];
}
rotations.rightarm = [0, 0, 0, 32767, 0, 0, 23170, 23170];
const clip = { id, frames: 2, name: "Проба", rotations, hips: [0, 1, 0, 0, 1.2, 0] };
const library = { motions: { obrii: [clip] } };
const saved = setTrack(library, "obrii", id, "rightarm", { base: { ...ZERO, rotation: [0, 0, 15] }, keys: [] });
assert.deepEqual(readPoses(JSON.parse(JSON.stringify(saved))), saved);
assert.equal(readMotion({ ...clip, frames: 303 }, "obrii"), undefined);
assert.equal(readMotion({ ...clip, rotations: { ...rotations, head: Array(8).fill(0) } }, "obrii"), undefined);
assert.equal(readMotion({ ...clip, hips: [NaN, 1, 0, 0, 1, 0] }, "obrii"), undefined);
assert.deepEqual(readPoses({ ...saved, motions: { obrii: [{ ...clip, id: "__proto__" }] } }), {});
assert.equal(readPoses({ motions: { obrii: [clip, clip] } }).motions.obrii.length, 1);

const rig = new Group(), arm = new Bone(), hips = new Bone();
arm.name = "mixamorigRightArm";
hips.name = "mixamorigHips";
rig.add(hips); hips.add(arm);
const layer = new PoseLayer(saved.obrii);
const expected = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 3);
for (let i = 0; i < 10; i++) {
  layer.apply(rig, id, .5, undefined, clip);
  assert.ok(arm.quaternion.angleTo(expected) < 1e-5);
  assert.equal(hips.position.y, 1.1);
  layer.restore();
  assert.ok(arm.quaternion.equals(new Quaternion()) && !hips.position.length());
}

// Exercise the R3F viewport sampler on both actual pilot skeletons without materials.
globalThis.self = globalThis;
const loader = new GLTFLoader();
loader.register(() => ({ name: "skip-mesh", loadMesh: () => Promise.resolve(new Group()) }));
for (const hero of ["obrii", "arah"]) {
  const bytes = readFileSync("public/3d-models/" + hero + "/pilot.glb");
  const asset = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), "");
  const view = buildPreview("obrii", id, asset.scene, asset.animations, [], undefined, "free", clip);
  assert.equal(view.duration, 1 / 30);
  for (const phase of [0, .5, 1, .5]) view.sample(phase, 0, saved.obrii);
  assert.ok(view.nodes.get("rightarm").quaternion.angleTo(expected) < 1e-5);
}
console.log("PASS local Kimodo requests, prompt sequences, level round-trip, validation, bone offsets, pose restoration and both pilot previews");
