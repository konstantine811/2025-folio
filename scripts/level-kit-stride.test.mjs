// node_modules/.bin/esbuild scripts/level-kit-stride.test.mjs --bundle --platform=node --format=esm | node --input-type=module
// Walking with empty hands in every direction while the body faces the camera:
// a foot on the ground stays where it is, and the change of direction is smooth.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Group, Texture, Vector3 } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { buildStridePose, STRIDE_URLS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/character-animation/stride-pose.ts";
import { obriiPilotRig } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/obrii-pilot-rig.ts";

globalThis.self ??= globalThis;
const warn = console.warn;
console.warn = (...a) => /deprecated|FBXLoader|polygon|skinning/i.test(String(a[0])) || warn(...a);

const buffer = path => { const b = readFileSync("public" + decodeURI(path)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
for (const name of ["skip-textures", "EXT_texture_webp", "KHR_texture_basisu"]) loader.register(() => ({ name, loadTexture: async () => new Texture() }));
const { scene } = await loader.parseAsync(buffer(obriiPilotRig.modelPath), "");
const fbx = url => new FBXLoader().parse(buffer(url), "");
const root = new Group();
root.add(scene); root.scale.setScalar(obriiPilotRig.scale); root.updateMatrixWorld(true);
const bone = name => root.getObjectByName("mixamorig" + name);
const at = name => bone(name).getWorldPosition(new Vector3());
const dt = 1 / 60;
const rest = [];
root.traverse(o => o !== root && rest.push([o, o.position.clone(), o.quaternion.clone()]));
const stride = buildStridePose(root, STRIDE_URLS.map(fbx));
const move = new Vector3();
function frame(degrees, speed = 1.4) {
  for (const [o, p, q] of rest) { o.position.copy(p); o.quaternion.copy(q); }
  const a = degrees * Math.PI / 180;
  move.set(Math.sin(a) * speed, 0, Math.cos(a) * speed);
  root.position.addScaledVector(move, dt);
  root.updateMatrixWorld(true);
  stride.update(dt, move, true);
  root.traverse(o => { if (o.isBone) stride.bone(o); });
  stride.pelvis();
  root.updateMatrixWorld(true);
  return ["LeftToeBase", "RightToeBase", "Hips", "Head"].map(at);
}
for (const degrees of [60, 90, 135, 180, 225, 270, 300]) {
  // A walk always has a foot down: the slower one of the two.
  let last, slide = 0, count = 0;
  for (let i = 0; i < 240; i++) {
    const now = frame(degrees);
    if (last && i > 90) { slide += Math.min(...[0, 1].map(j => now[j].clone().sub(last[j]).setY(0).length())) / dt; count++; }
    last = now;
  }
  const mean = slide / count;
  if (process.env.INFO) console.log(degrees, "slide", mean.toFixed(2), "m/s of 1.4, samples", count);
  assert.ok(mean < (degrees === 180 ? .6 : .35), `${degrees}°: a planted toe slides at ${mean.toFixed(2)} m/s`);
}
{
  // From left to right at once: no joint is thrown.
  let last, top = 0;
  for (let i = 0; i < 150; i++) {
    const now = frame(i < 60 ? 90 : 270);
    if (last && i > 58) for (const j of [2, 3]) top = Math.max(top, now[j].distanceTo(last[j]) / dt);
    last = now;
  }
  assert.ok(top < 4, "the body jumps at " + top);
}
// Straight ahead the character's own walk is left alone.
for (let i = 0; i < 90; i++) frame(0);
assert.equal(stride.state.weight, 0);
console.log("stride: ok");
