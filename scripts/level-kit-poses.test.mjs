// node_modules/.bin/esbuild scripts/level-kit-poses.test.mjs --bundle --platform=node --format=esm | node --input-type=module
import { checkEnemyFall } from "./level-kit-fall-check.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { BufferAttribute, BufferGeometry, Group, MeshStandardMaterial, Quaternion, Skeleton, SkinnedMesh, Vector3 } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { fingerRows, poseChoices, resetFingers } from "../src/components/page-partials/pages/experimental/animation-studio/level-poses.ts";
import { buildPreview } from "../src/components/page-partials/pages/experimental/animation-studio/level-preview.ts";
import { GRIP, ITEM, ZERO, insertKey, keyAt, readPoses, setTrack } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/character-animation/pose-corrections.ts";
import { RELOAD, RIFLE, RIFLE_MODEL, RIFLE_POINTS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-config.ts";
import { URLS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-animation.ts";
import { sampleHubConfig } from "../src/components/page-partials/pages/experimental/three-scenes/games/starter-hub/sample-hub.config.ts";
import { obriiPilotRig, pilotClips } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/obrii-pilot-rig.ts";
import { createEnemyRig, enemyClips } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-animation.ts";

function bytes(path) {
  const data = readFileSync("public" + decodeURI(path));
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.length);
}
const loadFbx = url => new FBXLoader().parse(bytes(url), "");
const rifles = URLS.map(loadFbx);
const pack = sampleHubConfig.locomotionPack;
const idle = [loadFbx(pack.dir + "/" + pack.files.idle)];
globalThis.self = globalThis;
const rapier = createRequire(import.meta.url)("@dimforge/rapier3d-compat");
await rapier.init();
// Use the real mannequin mesh. The hand controls depend on its mechanical
// parts and on the connected components of its combined outline.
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
// The pilot has native finger bones. Skip its material textures in Node.
const rigOnly = new GLTFLoader().setDRACOLoader({ preload() {} });
rigOnly.register(() => ({ name: "skip-mesh", loadMesh: () => Promise.resolve(new Group()) }));
// Keep the real AK vertex/index buffers without decoding textures in Node.
const weapon = new GLTFLoader().register(() => ({
  name: "skip-textures", loadMaterial: () => Promise.resolve(new MeshStandardMaterial()),
}));
const { scene: rifle } = await weapon.parseAsync(bytes(RIFLE_MODEL), "");
const pos = node => node.getWorldPosition(new Vector3());
const quat = node => node.getWorldQuaternion(new Quaternion()).normalize();
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-5, msg + " " + a + " vs " + b);
const pose = { rotation: [10, 0, 0], shift: [0, 0, 5] };
const start = { ...ZERO, time: 0 }, end = { ...pose, time: 1 };
const keys = insertKey(insertKey([end], start), end);
assert.equal(keys.length, 2);
near(keyAt(keys, 0.5).rotation[0], 5, "angular interpolation");
near(keyAt([end], 0.5).shift[2], 2.5, "implicit start");
const saved = setTrack({}, "hub", "rifle.fire", "righthand", { base: pose, keys });
assert.deepEqual(readPoses(JSON.parse(JSON.stringify(saved))), saved);
assert.deepEqual(setTrack(saved, "hub", "rifle.fire", "righthand", undefined), {});
assert.deepEqual(readPoses({ hub: { "rifle.fire": { head: { keys: [null, { ...end, time: 5 }] }, other: { keys } } } }), {});

// Reset a single hand without losing other work, including keys on a
// different clip, item offsets, wrist corrections or the other character.
const track = { base: pose, keys };
const other = { righthandthumb1: track, lefthand: track, [ITEM]: track };
const manual = { lefthandindex1: track, leftfingerindex2: track, lefthandthumb3: { keys } };
const library = { hub: { "rifle.fire": { ...manual, ...other }, "free.run": manual }, obrii: { "rifle.fire": manual } };
const restored = resetFingers(library, "hub", "rifle.fire", "left");
assert.deepEqual(restored, { hub: { "rifle.fire": other, "free.run": manual }, obrii: library.obrii });
assert.deepEqual(library.hub["rifle.fire"], { ...manual, ...other }, "undo snapshot remains intact");
assert.deepEqual(resetFingers({ hub: { "free.run": manual } }, "hub", "free.run", "left"), {});

// One channel must move the prop, hands and existing finger adjustments
// together. Check the solved transforms, not just the inspector's values.
function checkGrip(preview, character, id) {
  const rifle = id.startsWith("rifle.");
  const { item, nodes } = preview;
  const handle = nodes.get(GRIP);
  const sides = rifle ? ["right", "left"] : ["right"];
  const palm = nodes.get("righthand");
  const support = nodes.get("lefthand");
  const manual = { righthand: { base: pose, keys: [] }, lefthandthumb3: { keys } };
  const snapshot = () => {
    const inverse = quat(item).invert();
    return sides.flatMap(side => {
      const [arm, elbow, wrist] = ["arm", "forearm", "hand"].map(n => pos(nodes.get(side + n)));
      const result = [arm.distanceTo(elbow), elbow.distanceTo(wrist)];
      for (const name of ["hand", "handthumb3"]) {
        const joint = nodes.get(side + name);
        result.push(...item.worldToLocal(pos(joint)).toArray());
        const relative = quat(joint).premultiply(inverse);
        // A quaternion and its negation represent the same rotation.
        result.push(...relative.toArray().map(v => relative.w < 0 ? -v : v));
      }
      return result;
    });
  };
  const sample = extra => preview.sample(0.5, 0, { [id]: { ...manual, ...extra } });
  sample({});
  const before = snapshot(), pivot = pos(handle), axes = quat(handle);
  const hand = pos(palm), left = pos(support);
  const lift = { base: { ...ZERO, shift: [0, 60, 0] }, keys: [] };
  const channel = setTrack({}, character, id, GRIP, { ...lift, keys });
  assert.deepEqual(readPoses(JSON.parse(JSON.stringify(channel))), channel);
  const amount = sample({ [GRIP]: lift });
  if (id === "rifle.aimIdle") near(amount, 1, "60 mm lift is reachable");
  const expected = new Vector3(0, 0.06 * amount, 0).applyQuaternion(axes);
  near(pos(palm).sub(hand).distanceTo(expected), 0, id + " carrying hand follows prop");
  near(pos(support).sub(left).distanceTo(rifle ? expected : new Vector3()), 0, id + " support hand");
  const moved = sample(channel[character][id]);
  near(pos(handle).sub(pivot).distanceTo(expected.clone().set(0, 0.06, 0.0025).multiplyScalar(moved).applyQuaternion(axes)), 0, id + " keyed pivot");
  near(quat(handle).angleTo(axes), moved * Math.PI / 36, id + " keyed grip rotation");
  snapshot().forEach((v, i) => near(v, before[i], id + " keeps grip and arm lengths"));
  const lifted = pos(palm), rotated = quat(palm), prop = pos(item);
  sample({ ...channel[character][id], [ITEM]: { base: pose, keys } });
  near(pos(palm).distanceTo(lifted), 0, "item-only offset keeps the shared shift");
  near(quat(palm).angleTo(rotated), 0, "item-only rotation leaves hands in place");
  near(pos(item).distanceTo(prop), 0.0075, "independent item shift is additive");
  const limit = sample({ [GRIP]: { base: { shift: [80, 120, 300], rotation: [25, 9, -7] }, keys: [] } });
  if (id === "rifle.aimIdle") assert.ok(limit > 0 && limit < 1, "both arms share the reach limit");
  snapshot().forEach((v, i) => near(v, before[i], id + " grip survives large movement"));
  sample({});
  near(pos(palm).distanceTo(hand) + pos(support).distanceTo(left), 0, id + " reversible arm movement");
  near(pos(handle).distanceTo(pivot), 0, id + " reversible grip pivot");
}

// Measure in the AK's frame so changes to the avatar's scale or pitch don't
// mask the stock being pushed back into the shoulder by the support arm.
function checkStock({ sample, nodes, item }, id) {
  const local = name => item.worldToLocal(pos(nodes.get(name)));
  sample(0, 0, {});
  const right = local("righthand"), left = local("lefthand");
  for (const pitch of [-50, 0, 55]) {
    for (let i = 0; i <= 12; i++) {
      sample(i / 12, pitch, {});
      const shoulder = local("rightarm");
      const depth = RIFLE_POINTS.stock.z - shoulder.z;
      assert.ok(depth > 0.057 && depth < 0.078, id + " butt plate stays in front of shoulder joint");
      assert.ok(Math.abs(shoulder.y - 0.176) < 0.018, id + " shoulder level with butt plate");
      near(local("righthand").distanceTo(right), 0, id + " trigger hand stays seated");
      near(local("lefthand").distanceTo(left), 0, id + " support hand stays seated");
    }
  }
}

function checkReload(character, scene, animations) {
  const preview = buildPreview(character, "rifle.reload", scene, animations, rifles, rifle);
  const { item, nodes } = preview;
  const receiver = item.getObjectByName("AK47"), mag = item.getObjectByName("AK-magazine");
  const pocket = item.getObjectByName("AK-pocket"), spare = item.getObjectByName("AK-reserve");
  const drop = item.getObjectByName("AK-dropped"), hand = nodes.get("lefthand");
  const edits = {};
  const sample = t => preview.sample(t, 0, edits);
  const seated = () => item.worldToLocal(pos(mag)).distanceTo(RIFLE_POINTS.magazine);
  assert.equal(preview.duration, RIFLE.reloadSeconds);
  assert.equal(rifle.getObjectByName("AK47").geometry.index.count, 48840, "source mesh stays intact");
  assert.equal(receiver.geometry.index.count + mag.geometry.index.count, 48840);
  assert.equal(mag.geometry.attributes.position.count, 2272);
  sample(0);
  near(seated(), 0, "starts loaded");
  assert.ok(mag.visible && !drop.visible);
  sample(RELOAD.drop - 0.000001);
  assert.ok(mag.visible && !drop.visible && seated() > 0.1, "old magazine clears the receiver");
  const released = pos(mag);
  sample(RELOAD.drop);
  assert.equal(preview.magazineLanded, false, "release is silent until contact");
  assert.ok(!mag.visible && drop.visible);
  near(pos(drop).distanceTo(released), 0, "continuous release");
  sample(RELOAD.pocket - 0.000001);
  assert.ok(!mag.visible && spare.visible && pos(drop).y < released.y);
  const pickup = pos(spare), facing = quat(spare);
  sample(RELOAD.pocket);
  assert.ok(mag.visible && !spare.visible);
  near(pos(mag).distanceTo(pickup), 0, "no jump from pocket to palm");
  near(quat(mag).angleTo(facing), 0, "same orientation at pickup");
  const palm = hand.worldToLocal(pos(mag)), grip = quat(mag).premultiply(quat(hand).invert());
  for (const t of [RELOAD.lift, (RELOAD.lift + RELOAD.align) / 2, RELOAD.align]) {
    sample(t);
    assert.ok(pocket.worldToLocal(pos(mag)).y > 0.1, "spare lifted clear");
    near(hand.worldToLocal(pos(mag)).distanceTo(palm), 0, "magazine follows palm");
    near(quat(mag).premultiply(quat(hand).invert()).angleTo(grip), 0, "magazine turns with palm");
  }
  sample(RELOAD.lock);
  near(seated(), 0, "new magazine seated");
  assert.ok(mag.visible && drop.visible);
  sample(1);
  assert.equal(preview.magazineLanded, true);
  const floor = pos(drop);
  assert.ok(floor.y > 0 && floor.y < 0.03, "empty magazine on the ground");
  sample(0);
  assert.ok(!drop.visible && mag.visible, "rewind restores the weapon");
  assert.equal(preview.magazineLanded, false, "rewind resets the contact cue");
  sample(0.9);
  near(pos(drop).distanceTo(floor), 0, "scrubbing keeps the landing position");
  const edited = { "rifle.reload": { lefthand: { base: pose, keys: [] } } };
  preview.sample(RELOAD.pocket, 0, edited);
  near(pos(mag).distanceTo(pickup), 0, "a wrist correction cannot teleport the spare");
  preview.sample(RELOAD.drop, 0, edited);
  assert.ok(pos(drop).distanceTo(released) > 0.001, "release follows the corrected wrist");
  sample(1);
  near(pos(drop).distanceTo(floor), 0, "reverting edits restores the original trajectory");

  // A wrist can be outside the receiver while the palm cuts all the way
  // through it. Check the fingers and the middle of the palm and forearm
  // between keys, using the solid core of the receiver in rifle metres.
  const fingers = fingerRows("left", character === "obrii").flatMap(row => row.joints);
  const thumbTip = nodes.get("lefthandthumb3").children[0];
  const local = name => item.worldToLocal(pos(nodes.get(name)));
  const inside = ({ x, y, z }) => Math.abs(x - 0.0015) < 0.016 && y > 0.15 && y < 0.248 && z > -0.16 && z < 0.08;
  let previous;
  for (let i = 0; i <= 200; i++) {
    const t = i / 200;
    sample(t);
    const wrist = local("lefthand");
    const label = character + " reload at " + t;
    if (previous) assert.ok(previous.distanceTo(wrist) < 0.05, label + " continuous wrist motion");
    previous = wrist;
    assert.ok(!inside(wrist), label + " wrist clears receiver");
    for (const name of ["leftforearm", ...fingers]) {
      const joint = local(name);
      assert.ok(!inside(joint) && !inside(joint.lerp(wrist, 0.5)), label + " clearance for " + name);
    }
    if (mag.visible) {
      // The thumb needs to pass behind the magazine on approach and release.
      for (const bone of [nodes.get("lefthandthumb2"), nodes.get("lefthandthumb3"), thumbTip]) {
        const p = mag.worldToLocal(pos(bone));
        const through = Math.abs(p.x) < 0.011 && p.y > -0.018 && p.y < 0.052 && p.z > -0.03 && p.z < 0.003;
        assert.ok(!through, label + " thumb clears magazine");
      }
    }
    if (t === RELOAD.bolt) assert.ok(wrist.y > 0.27, label + " reaches over the top");
    if (t === RELOAD.underGuard) assert.ok(wrist.y < 0.12, label + " returns below the fore-end");
  }
}

function checkFingers(character, scene, animations) {
  const id = "rifle.aimIdle";
  const preview = buildPreview(character, id, scene, animations, rifles, new Group());
  const { nodes, model } = preview;
  const sample = edits => preview.sample(0.5, 0, { [id]: edits });
  const rows = ["left", "right"].flatMap(side => fingerRows(side, character === "obrii"));
  const names = rows.flatMap(row => row.joints);
  assert.equal(new Set(names).size, 30);
  const edits = Object.fromEntries(names.map(name => [name, { base: pose, keys }]));
  const saved = { [character]: { [id]: edits } };
  assert.deepEqual(readPoses(JSON.parse(JSON.stringify(saved))), saved);
  sample({});
  const original = names.map(name => quat(nodes.get(name)));
  for (const [i, name] of names.entries()) {
    const neighbor = (i + 3) % names.length;
    sample({ [name]: edits[name] });
    near(quat(nodes.get(name)).angleTo(original[i]), Math.PI / 12, name + " independent key + base");
    near(quat(nodes.get(names[neighbor])).angleTo(original[neighbor]), 0, name + " leaves neighbour alone");
  }
  if (character !== "hub") return;

  sample({});
  const onGun = name => preview.item.worldToLocal(pos(nodes.get(name)));
  assert.ok(onGun("leftfingerindex2").x < -0.018 && onGun("lefthandthumb2").x > 0.018, "handguard between fingers and thumb");
  const trigger = onGun("rightfingerindex3");
  assert.ok(trigger.y > 0.142 && trigger.y < 0.17 && trigger.z > -0.108 && trigger.z < -0.06, "index inside the trigger guard");
  const meshes = model.getObjectsByProperty("isSkinnedMesh", true);
  const outline = meshes.find(m => m.material.name === "outline");
  const sourceShell = scene.getObjectByName(outline.name);
  assert.notEqual(outline.geometry, sourceShell.geometry);
  const skeleton = outline.skeleton;
  assert.equal(skeleton.bones.length - sourceShell.skeleton.bones.length, 24);
  const slots = new Set(outline.geometry.attributes.skinIndex.array);
  const solids = [...names, "lefthand", "righthand"].map(name => {
    const id = skeleton.bones.indexOf(nodes.get(name));
    assert.ok(id >= 0 && slots.has(id), name + " has its own outline");
    const mesh = meshes.find(m => m !== outline && m.skeleton === skeleton &&
      m.geometry.attributes.skinIndex.array.includes(id) &&
      (name.endsWith("hand") ? m.name.startsWith("palmMesh") : true));
    assert.ok(mesh, name + " has its own geometry");
    const { skinIndex, skinWeight, position } = mesh.geometry.attributes;
    const indices = [];
    for (let i = 0; i < skinIndex.count; i++) {
      if (skinIndex.getX(i) !== id) continue;
      assert.equal(skinWeight.getX(i), 1);
      assert.equal(skinWeight.getY(i) + skinWeight.getZ(i) + skinWeight.getW(i), 0);
      indices.push(i);
    }
    assert.ok(indices.length > 10, name);
    const start = indices[0], end = indices[Math.floor(indices.length / 2)];
    const at = i => new Vector3().fromBufferAttribute(position, i);
    const world = i => mesh.localToWorld(mesh.getVertexPosition(i, new Vector3()));
    const length = at(start).distanceTo(at(end)) * sampleHubConfig.modelScale;
    return () => near(world(start).distanceTo(world(end)), length, name + " remains rigid");
  });
  sample({});
  function movement(name, shell = false) {
    const id = skeleton.bones.indexOf(nodes.get(name));
    const mesh = shell ? outline : meshes.find(m => m.skeleton === skeleton && m !== outline &&
      (name.endsWith("hand") ? m.name.startsWith("palmMesh") : m.geometry.attributes.skinIndex.array.includes(id)));
    const index = mesh.geometry.attributes.skinIndex;
    let i = 0;
    while (i < index.count && index.getX(i) !== id) i++;
    assert.ok(i < index.count);
    const point = () => mesh.localToWorld(mesh.getVertexPosition(i, new Vector3()));
    const start = point();
    return () => point().distanceTo(start);
  }
  const shell = movement("leftfingermiddle3", true), tip = movement("leftfingermiddle3");
  const root = movement("leftfingermiddle1"), ring = movement("leftfingerring3"), palm = movement("lefthand");
  sample({ lefthandindex2: edits.leftfingerindex2 });
  assert.ok(tip() > 0.001 && ring() > 0.001, "legacy group control closes every finger");
  near(palm(), 0, "group control cannot distort the palm");
  for (const check of solids) check();
  sample({ leftfingermiddle2: { base: { rotation: [30, 0, 0], shift: [0, 0, 0] }, keys: [] } });
  assert.ok(tip() > 0.005 && shell() > 0.005);
  for (const check of solids) check();
  near(root(), 0, "base is fixed");
  near(ring(), 0, "ring finger is fixed");
  sample({});
  near(tip(), 0, "reset skin");
  near(shell(), 0, "reset outline");
}

function checkEnemies(scene) {
  const clips = enemyClips(scene, rifles);
  const guard = createEnemyRig(scene, rifle, clips, 0.15);
  const other = createEnemyRig(scene, rifle, clips, 0.15);
  assert.equal(guard.root.userData.camExcludeCollision, true, "exclude enemy meshes before the camera collects obstacles");
  // Share immutable buffers, never skeletons. The high-detail model
  // must retain every triangle of the original including the thin shell.
  const skins = root => root.getObjectsByProperty("isSkinnedMesh", true);
  const triangles = parts => parts.reduce((n, part) => n + part.geometry.index.count / 3, 0);
  const visible = rig => skins(rig.root).filter(m => m.visible && m.layers.isEnabled(0));
  const near = visible(guard);
  assert.ok(near.length <= 4 && triangles(near) === triangles(skins(scene)), "batched close mesh");
  assert.equal(near[0].geometry, visible(other)[0].geometry);
  assert.notEqual(near[0].skeleton, visible(other)[0].skeleton);
  const shadow = skins(guard.root).filter(part => part.castShadow);
  assert.equal(shadow.length, 1);
  assert.ok(shadow[0].layers.isEnabled(6) && !shadow[0].layers.isEnabled(0));
  guard.updateDetail(12 ** 2);
  assert.equal(visible(guard)[0], shadow[0]);
  const hit = guard.surface.locate(pos(guard.head).add(new Vector3(0, 0.08, 0)), new Vector3(0, 0, -1));
  assert.equal(hit?.bone, guard.head, "hit locations survive batching and detail changes");
  for (const side of ["Left", "Right"]) {
    const thigh = guard.root.getObjectByName("mixamorig" + side + "UpLeg");
    const knee = guard.root.getObjectByName("mixamorig" + side + "Leg");
    const middle = pos(thigh).lerp(pos(knee), 0.5);
    assert.equal(guard.surface.locate(middle, new Vector3(0, 0, -1))?.bone, thigh, "shared mesh, separate legs");
  }
  assert.ok(triangles(shadow) > 0 && triangles(shadow) < triangles(near) / 5);
  assert.equal(visible(other).length, near.length, "detail is per instance");
  guard.updateDetail(9.5 ** 2);
  assert.equal(visible(guard).length, 1);
  guard.updateDetail(8 ** 2);
  guard.updateDetail(9.5 ** 2);
  assert.equal(visible(guard).length, near.length, "stable across the threshold");
  const bounds = near[0].boundingSphere.clone().applyMatrix4(near[0].matrixWorld);
  assert.ok(bounds.containsPoint(pos(guard.head)), "head can remain visible at the viewport edge");
  const ground = () => ({ y: 0, nx: 0, ny: 1, nz: 0 });
  const velocity = new Vector3(0, 0, 4.7);
  const thigh = rig => rig.root.getObjectByName("mixamorigLeftUpLeg").quaternion;
  const still = thigh(other).clone();
  const advance = target => guard.animate(1 / 60, velocity, target, false, -1, ground);
  for (let i = 0; i < 25; i++) advance(null);
  const before = thigh(guard).clone();
  for (let i = 0; i < 26; i++) advance(null);
  assert.ok(before.angleTo(thigh(guard)) > 0.25, "running changes the leg pose");
  velocity.z = 7.6;
  for (let i = 0; i < 35; i++) advance(null);
  const chasing = thigh(guard).clone();
  for (let i = 0; i < 16; i++) advance(null);
  assert.ok(chasing.angleTo(thigh(guard)) > 0.25, "sprinting changes the leg pose");
  velocity.set(1.5, 0, 0);
  const target = new Vector3(0, 1.4, 10);
  for (let i = 0; i < 54; i++) advance(target);
  const barrel = guard.holder.getWorldDirection(new Vector3());
  assert.ok(barrel.angleTo(target.clone().sub(guard.muzzle)) < 0.001, "tracking during a side step");
  assert.ok(pos(guard.head).y > 1.5);
  const chest = pos(guard.root.getObjectByName("mixamorigSpine1"));
  const torsoHit = guard.surface.locate(chest, new Vector3(0, 0, -1));
  assert.match(torsoHit?.bone.name, /Spine/, "chest hit uses the torso wound effect");
  checkEnemyFall(rapier, "guard", () => {
    const rig = createEnemyRig(scene, rifle, clips, 0.15);
    return { model: rig.root, releaseRifle: rig.releaseRifle };
  });
  assert.ok(thigh(other).equals(still) && pos(other.head).y > 1.5, "independent enemy skeletons");
  console.log("PASS Enemy run, sprint, strafe, aim, fall and independent playback");
}

for (const [character, path] of [["hub", sampleHubConfig.modelPath], ["obrii", obriiPilotRig.modelPath]]) {
  const { scene, animations: original } = await (character === "hub" ? loader : rigOnly).parseAsync(bytes(path), "");
  const animations = character === "hub" ? original : pilotClips(scene, original, loadFbx(obriiPilotRig.runClip));
  if (character === "hub") checkEnemies(scene);
  checkReload(character, scene, animations);
  console.log("PASS", character, "AK removal, drop, pocket, insertion, rewind and hand clearance");
  checkFingers(character, scene, animations);
  console.log("PASS", character, "both hands, all 30 finger joints");
  // Simulate Three's WebGPU upload on the real rig, then reopen the WebGL studio.
  const part = new SkinnedMesh();
  part.name = "test-skin";
  const joints = new BufferAttribute(new Uint8Array([3, 2, 0, 1]), 4);
  part.geometry.setAttribute("skinIndex", joints);
  part.bind(new Skeleton(scene.getObjectsByProperty("isBone", true).slice(0, 4)));
  scene.add(part);
  const previewSkin = () => buildPreview(character, "rifle.aimIdle", scene, animations, rifles)
    .model.getObjectByName(part.name).geometry;
  assert.equal(previewSkin(), part.geometry, "native GLTF geometry can be reused before Play");
  joints.array = new Uint32Array(joints.array);
  const webgl = previewSkin();
  assert.ok(webgl.attributes.skinIndex.array instanceof Uint16Array, "WebGL skinIndex must feed a vec4 after Play");
  assert.deepEqual([...webgl.attributes.skinIndex.array], [3, 2, 0, 1]);
  assert.ok(part.geometry.attributes.skinIndex.array instanceof Uint32Array, "leave the shared WebGPU data intact");
  assert.equal(previewSkin(), webgl, "reuse converted geometry between previews");
  scene.remove(part);
  for (const attachment of ["rifle", "torch"]) {
    const prop = new Group();
    const preview = buildPreview(character, "free.run", scene, animations, idle, prop, attachment);
    const relative = () => preview.nodes.get("righthand").worldToLocal(pos(preview.item));
    preview.sample(0, 0, {});
    const start = relative();
    preview.sample(0.6, 0, {});
    near(relative().distanceTo(start), 0, attachment + " stays seated in a different clip");
    assert.ok(start.length() > 0);
  }
  const lengths = new Map();
  function checkHinges(preview, id) {
    const chains = ["left", "right"].flatMap(side => fingerRows(side, false).map(({ joints }) =>
      [side + "hand", ...joints]));
    for (let frame = 0; frame <= 8; frame++) {
      const t = frame / 8;
      preview.sample(t, -45 + 95 * t, {});
      for (const [wrist, ...joints] of chains) {
        let previous = pos(preview.nodes.get(wrist));
        for (const name of joints) {
          const next = pos(preview.nodes.get(name));
          const length = next.distanceTo(previous);
          if (!lengths.has(name)) lengths.set(name, length);
          near(length, lengths.get(name), id + " " + name + " keeps its hinge spacing");
          previous = next;
        }
      }
    }
  }
  for (const gear of ["rifle", "torch", "free"]) {
    const choices = poseChoices(character, gear);
    for (const { id } of choices) {
      const preview = buildPreview(character, id, scene, animations, gear === "rifle" ? rifles : idle, gear === "free" ? undefined : new Group());
      assert.ok(preview.duration > 0, id);
      if (character === "hub") checkHinges(preview, id);
      if (/^rifle\.(aim|fire)/.test(id)) checkStock(preview, id);
      if (gear !== "free") checkGrip(preview, character, id);
      const hand = preview.nodes.get("righthand"), finger = preview.nodes.get("lefthandindex2");
      const item = preview.nodes.get(ITEM);
      const message = character + " " + id;
      preview.sample(0.5, 15, {});
      const q = quat(hand), p = pos(hand), angle = quat(finger), center = item && pos(item);
      const corrections = { [id]: { righthand: { base: pose, keys }, lefthandindex2: { keys } } };
      for (let i = 0; i < 3; i++) {
        preview.sample(i / 3, -20, corrections);
        preview.sample(0.5, 15, corrections);
        near(quat(hand).angleTo(q), Math.PI / 12, message + " base + key");
        near(pos(hand).distanceTo(p), 0.0075, message + " mm");
        near(quat(finger).angleTo(angle), Math.PI / 36, message + " finger");
        if (item) near(pos(item).distanceTo(center), 0, message + " prop lock");
      }
      if (item) {
        corrections[id][ITEM] = { base: pose, keys: [] };
        preview.sample(0.5, 15, corrections);
        near(pos(item).distanceTo(center), 0.005, message + " item shift");
      }
      preview.sample(0.5, 15, {});
      near(quat(hand).angleTo(q), 0, message + " reset rotation");
      near(pos(hand).distanceTo(p), 0, message + " reset position");
      if (item) near(pos(item).distanceTo(center), 0, message + " reset item");
    }
    console.log("PASS", character, gear, choices.length, "clips, reversible grip and key corrections");
  }
}
