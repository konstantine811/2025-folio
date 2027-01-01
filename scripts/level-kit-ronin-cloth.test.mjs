// node_modules/.bin/esbuild scripts/level-kit-ronin-cloth.test.mjs --bundle --platform=node --format=esm | node --input-type=module
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AnimationMixer, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { obriiPilotRig, pilotClips } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/obrii-pilot-rig.ts";
import { RoninCloth, strappedLapel } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/inventory/ronin-cloth.ts";
import { dressRonin } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/inventory/ronin.ts";
import { startingKit } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/inventory/inventory-store.ts";

globalThis.self ??= globalThis;
const file = readFileSync("public/3d-models/ronin/human.glb");
const loader = new GLTFLoader();
loader.register(() => ({ name: "EXT_texture_webp", loadTexture: async () => new Texture() }));
const { scene, animations } = await loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), "");
const { worn } = startingKit("ronin");
scene.scale.setScalar(obriiPilotRig.scale);
dressRonin(scene, worn);
const sim = new RoninCloth(scene);
const [coat, trousers] = sim.layers;
const all = sim.layers.flatMap(layer => layer.cage.points);
const dt = 1 / 60;
const tick = (wind = 0) => sim.update(dt, 0, wind, true);

// Two sleeves (4 x 10), then four coat rows and the open lining below them.
const cuff = coat.cage.points.slice(30, 40);
const hem = coat.cage.points.slice(140, 160);
const tails = coat.cage.points.slice(160, 180);
const mean = (points, read) => points.reduce((sum, p) => sum + read(p), 0) / points.length;
const rest = () => all.every(p => p.shift.lengthSq() === 0 && p.turn.lengthSq() === 0);
const settle = () => { for (let i = 0; i < 120; i++) tick(); };

// Each sample must actually exist on the exported GLB. Duplicate corners of
// texture seams must receive exactly the same post-skinning deformation.
assert.equal(all.length, 276);
assert.equal(all.filter(p => p.free).length, 188);
for (const { cage, mesh } of sim.layers) {
  const { points, indices, weights } = cage;
  assert.equal(new Set(points.map(p => p.vertex)).size, points.length);
  assert.ok(points.every(p => p.score < .8));
  const { position } = mesh.geometry.attributes;
  const corners = new Map();
  for (let i = 0; i < position.count; ++i) {
    const key = new Vector3().fromBufferAttribute(position, i).toArray().join();
    let sum = 0, motion = 0;
    const data = [];
    for (let k = 0; k < 4; ++k) {
      const id = indices.getComponent(i, k), w = weights.getComponent(i, k);
      sum += w;
      motion += w * points[id].free;
      data.push(id, w);
    }
    assert.ok(sum <= 1 + 2 / 255);
    if (corners.has(key)) assert.deepEqual(data, corners.get(key));
    corners.set(key, data);
    const y = position.getY(i);
    if (mesh === trousers.mesh && (y <= .602 || y >= 1.023)) assert.equal(motion, 0, "knee pads and waistband");
    if (mesh === coat.mesh && y > 1.32 && y < 1.56) assert.equal(motion, 0, "shoulders under straps");
  }
}

const original = coat.mesh.geometry;
const { skinIndex, skinWeight } = strappedLapel(coat.mesh);
const position = original.attributes.position;
const spine = coat.mesh.skeleton.bones.findIndex(b => b.name === "mixamorigSpine2");
let held = 0;
for (let i = 0; i < position.count; ++i) {
  const x = Math.abs(position.getX(i)), y = position.getY(i), z = position.getZ(i);
  let sum = 0;
  for (let k = 0; k < 4; ++k) {
    sum += skinWeight.getComponent(i, k);
    if (y < .96 || z < .045) {
      assert.equal(skinWeight.getComponent(i, k), original.attributes.skinWeight.getComponent(i, k));
      assert.equal(skinIndex.getComponent(i, k), original.attributes.skinIndex.getComponent(i, k));
    }
  }
  assert.ok(Math.abs(sum - 1) < .0001);
  if (y > 1.12 && y < 1.265 && x < .115 && z > .13) {
    assert.equal(skinIndex.getComponent(i, 0), spine);
    assert.ok(Math.abs(skinWeight.getComponent(i, 0) - .79) < .003);
    held++;
  }
}
assert.ok(held > 0);
coat.mesh.geometry = original.clone().setAttribute("skinIndex", skinIndex).setAttribute("skinWeight", skinWeight);

tick();
assert.ok(rest());
assert.ok(tails[0].target.x > .04 && tails[19].target.x < -.04);
assert.ok(tails.every((p, i) => p.target.y < hem[i].target.y - .025));
assert.ok(!coat.cage.links.some(({ a, b }) => a === tails[19] && b === tails[0]), "open front");

// The cuff opening should surround the forearm and leave the palm clear.
for (const { elbow, wrist } of coat.cage.elbows) {
  const base = elbow.getWorldPosition(new Vector3());
  const axis = wrist.getWorldPosition(new Vector3()).sub(base);
  const length = axis.length();
  axis.normalize();
  const offset = new Vector3();
  const { skinIndex: joints, skinWeight: weights } = original.attributes;
  const id = coat.mesh.skeleton.bones.indexOf(elbow);
  let edge = 0, radius = Infinity;
  for (let i = 0; i < position.count; ++i) {
    if (joints.getX(i) !== id || weights.getX(i) < .95) continue;
    offset.fromBufferAttribute(position, i).applyMatrix4(coat.mesh.matrixWorld).sub(base);
    const reach = offset.dot(axis);
    edge = Math.max(edge, reach);
    if (reach < length * .8) continue;
    offset.addScaledVector(axis, -reach);
    radius = Math.min(radius, offset.length());
  }
  assert.ok(edge >= length && edge <= length + .05, "only the wide lip extends over the hand");
  assert.ok(radius > .073, "clearance inside the flared cuff");
}

settle();
assert.ok(mean(hem, p => p.offset.y) < -.005, "gravity");
assert.ok(mean(cuff, p => p.offset.y) < -.02, "weight of the open sleeve");
assert.ok(all.every(p => p.velocity.length() < .0001), "no jitter in still air");

// The cuff should slide off the palm even on the first frame of a fast reach.
{
  const wrist = coat.cage.cuffs[0];
  const joint = wrist.arm.start;
  const start = joint.quaternion.clone();
  const parent = joint.parent.getWorldQuaternion(start.clone()).invert();
  const raised = new Vector3(.1, .95, .3).normalize();
  const turn = start.clone().setFromUnitVectors(wrist.axis.clone().applyQuaternion(parent), raised.applyQuaternion(parent));
  joint.quaternion.premultiply(turn);
  tick();
  assert.ok(wrist.gather > .02 && wrist.axis.y > .9);
  assert.equal(coat.cage.cuffs[1].gather, 0);
  for (const p of cuff) {
    const displayed = coat.mesh.getVertexPosition(p.vertex, new Vector3()).add(p.shift).applyMatrix4(coat.mesh.matrixWorld);
    assert.ok(displayed.distanceTo(p.target.clone().add(p.offset)) < .00001, "gather applied once");
    assert.ok(p.offset.dot(wrist.axis) - wrist.gather * p.free < -.01, "inertia cannot cover the palm");
  }
  joint.quaternion.copy(start);
  settle();
  assert.equal(wrist.gather, 0);
}

// Each arm has its own corrective. Bend one joint without moving the body.
const flex = coat.mesh.morphTargetInfluences;
const { FlexLeft, FlexRight } = coat.mesh.morphTargetDictionary;
for (const [side, key, still] of [["Left", FlexLeft, FlexRight], ["Right", FlexRight, FlexLeft]]) {
  const elbow = scene.getObjectByName("mixamorig" + side + "ForeArm");
  const bind = elbow.quaternion.clone();
  const delta = coat.mesh.geometry.morphAttributes.position[key];
  const turns = coat.mesh.geometry.morphAttributes.normal[key];
  let moved = 0;
  for (let i = 0; i < delta.count; ++i) {
    const d = new Vector3().fromBufferAttribute(delta, i).length();
    if (d < .002) continue;
    assert.equal(position.getX(i) > 0, side === "Left");
    assert.ok(d < .02);
    if (new Vector3().fromBufferAttribute(turns, i).length() > .05) moved++;
  }
  assert.ok(moved > 100, "the fold changes shape and shading");
  elbow.rotateX(Math.PI / 2);
  tick();
  const first = flex[key];
  settle();
  assert.ok(first > 0 && first < flex[key] && flex[key] > .75 && flex[still] < .01, side);
  elbow.quaternion.copy(bind);
  settle();
  assert.ok(flex[key] < .01);
}
for (let i = 0; i < 60; i++) tick(1);
assert.ok(mean(hem, p => p.offset.x) > .01, "crosswind");
for (let i = 0; i < 60; i++) {
  scene.position.z += 4.4 * dt;
  tick();
}
assert.ok(mean(hem, p => p.offset.z) < -.03, "trailing edge");
const drift = cuff.map(p => p.offset.z);
assert.ok(Math.max(...drift) - Math.min(...drift) > .015, "the cuff deforms across the airflow");
for (let i = 0; i < 8; i++) tick();
assert.ok(mean(hem, p => p.offset.z) > .01, "momentum after braking");
settle();
assert.ok(all.every(p => p.velocity.length() < .0001));
scene.position.x += 4;
tick();
assert.ok(rest(), "teleport");
tick();
assert.ok(!rest());
sim.update(.5, 0, 1, false);
assert.ok(rest(), "long frame");

// Removed garments should not skin a single vertex. Restoring one should
// not reset the other, including during a change of colour.
let reads = 0;
for (const { mesh } of sim.layers) {
  const sample = mesh.getVertexPosition.bind(mesh);
  mesh.getVertexPosition = (i, out) => { reads++; return sample(i, out); };
}
dressRonin(scene, {});
tick();
assert.equal(reads, 0);
dressRonin(scene, { legs: worn.legs });
tick();
assert.equal(reads, trousers.cage.points.length);
tick();
dressRonin(scene, worn);
tick();
assert.ok(coat.cage.moving.every(p => p.shift.lengthSq() === 0));
assert.ok(trousers.cage.moving.some(p => p.shift.lengthSq() > 0));
const untint = dressRonin(scene, { ...worn, legs: "ronin-cargo-ash" });
tick();
assert.ok(sim.layers.every(l => l.cage.moving.some(p => p.shift.lengthSq() > 0)));
untint();

const sprint = readFileSync("public" + decodeURI(obriiPilotRig.runClip));
const source = new FBXLoader().parse(sprint.buffer.slice(sprint.byteOffset, sprint.byteOffset + sprint.byteLength), "");
const mixer = new AnimationMixer(scene);
const action = mixer.clipAction(pilotClips(scene, animations, source).find(clip => clip.name === "Run")).play();
const amplitudes = [];
for (const hz of [30, 60, 120]) {
  action.reset();
  scene.position.set(0, 0, 0);
  scene.rotation.y = 0;
  mixer.update(0);
  sim.update(.5, 0, 0, true);
  let distance = 0, time = 0, contacts = 0, worst = 0;
  const frames = hz * 3;
  for (let frame = 0; frame < frames; ++frame) {
    const yaw = Math.min(1, Math.max(0, frame / hz - 1)) * Math.PI / 2;
    scene.rotation.y = yaw;
    scene.position.x += Math.sin(yaw) * obriiPilotRig.runSpeed / hz;
    scene.position.z += Math.cos(yaw) * obriiPilotRig.runSpeed / hz;
    mixer.update(1 / hz);
    const start = performance.now();
    sim.update(1 / hz, 0, .48, true);
    time += performance.now() - start;
    distance += mean(hem, p => p.shift.length());
    for (const p of all) {
      assert.ok(p.offset.length() <= p.free * p.fabric.reach + 1e-6);
      assert.ok(p.turn.length() <= .48001);
      if (!p.free) assert.equal(p.shift.lengthSq(), 0);
      for (let i = 0; i < p.count; ++i) {
        contacts++;
        worst = Math.max(worst, p.depths[i] - p.offset.dot(p.planes[i]));
      }
    }
  }
  console.log(hz, "Hz | mean hem (mm)", (1000 * distance / frames).toFixed(1),
    "| contact error (mm)", (1000 * worst).toFixed(2), "| solver (ms)", (time / frames).toFixed(3));
  assert.ok(contacts && worst < .005, "body contact");
  amplitudes.push(distance / frames);
}
assert.ok(Math.min(...amplitudes) > .03);
assert.ok(Math.max(...amplitudes) - Math.min(...amplitudes) < .005, "comparable motion across frame rates");
console.log("Ronin clothing OK");
