// node_modules/.bin/esbuild scripts/level-kit-ronin.test.mjs --bundle --platform=node --format=esm | node --input-type=module
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AnimationMixer, Group, PerspectiveCamera, Raycaster, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { heroModels } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/hero-models.ts";
import { obriiPilotRig } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/obrii-pilot-rig.ts";
import { FALL_URLS } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/player-fall.ts";
import { readKit, selectWardrobe, startingKit, takeOff, useInventory, wardrobeOf, wear } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/inventory/inventory-store.ts";
import { dressRonin, roninParts } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/inventory/ronin.ts";
import { RoninPack } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/inventory/ronin-pack.ts";
import { buildRifleGrip } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-grip.ts";
import { BLADES } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/weapons.ts";
import { RONIN_SLOTS } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/inventory/items.ts";
import { portraitCamera } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/inventory/portrait-camera.ts";
import { stance, PRONE, STAND } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/stance/stance.ts";
import { adaptMixamoClip } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/character-animation/adapt-mixamo-clip.ts";
import { GAIT_TAKES } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/character-animation/gait.ts";
import { STRIDE_URLS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/character-animation/stride-pose.ts";
import { HANG_CLIPS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/parkour/hang.ts";
import { LANDING_CLIPS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/parkour/landing.ts";
import { LEAP_CLIPS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/parkour/leap.ts";
import { MOVES } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/parkour/traversal.ts";
import { RIFLE_CLIPS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-config.ts";
import { SAW_URLS, KICK_URL } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/saw-motion.ts";
import { SWORD_URLS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/sword-moves.ts";
import { STANCE_URLS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/stance/stance-pose.ts";

globalThis.self ??= globalThis;
function bytes(path) {
  const file = readFileSync("public" + decodeURI(path));
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
}
const json = buf => JSON.parse(Buffer.from(buf, 20, new DataView(buf).getUint32(12, true)).toString());
const buf = bytes(heroModels.ronin), asset = json(buf), pilot = json(bytes(heroModels.obrii));
assert.equal(asset.skins.length, 1);
assert.equal(asset.skins[0].joints.length, 65);
assert.deepEqual(asset.animations.map(c => c.name), pilot.animations.map(c => c.name));
assert.deepEqual(asset.images.map(m => m.name), ["Linen", "Finish", "Weave", "Graphite", "Glaze", "Shell", "Twill"]);
for (const image of asset.images) {
  const view = asset.bufferViews[image.bufferView];
  assert.equal(Buffer.from(buf, 28 + new DataView(buf).getUint32(12, true) + view.byteOffset + 8, 4).toString(), "WEBP");
}
// Small differences in forearm length or the finger offsets break hand contacts.
for (const i of asset.skins[0].joints) {
  const joint = asset.nodes[i], ref = pilot.nodes.find(b => b.name === joint.name);
  assert.ok(ref && new Vector3(...joint.translation).distanceTo(new Vector3(...ref.translation)) < .00001, joint.name);
}

const loader = new GLTFLoader();
loader.register(() => ({ name: "EXT_texture_webp", loadTexture: async () => new Texture() }));
const { scene, animations } = await loader.parseAsync(buf, "");
const part = name => scene.getObjectByName(name);
const meshes = scene.children.filter(c => c.isSkinnedMesh);
assert.equal(meshes.length, 11);
const face = part("Helmet");
assert.equal(face.material, part("Human").material);
assert.notEqual(face.material, part("Haori").material);
assert.equal(face.geometry.index.count / 3, 3296, "keep the original mannequin head");
assert.ok(face.material.map && face.material.roughnessMap && face.material.metalnessMap);
for (const mesh of meshes) {
  const { position, normal, uv, skinIndex, skinWeight } = mesh.geometry.attributes;
  assert.equal(uv.count, position.count);
  assert.ok(mesh.skeleton.bones.every(b => b === part(b.name)));
  for (let i = 0; i < position.count; ++i) {
    assert.ok(Math.abs(new Vector3().fromBufferAttribute(normal, i).length() - 1) < .0001, mesh.name);
    let sum = 0;
    for (let k = 0; k < 4; ++k) {
      assert.ok(skinIndex.getComponent(i, k) < mesh.skeleton.bones.length);
      sum += skinWeight.getComponent(i, k);
    }
    assert.ok(Math.abs(sum - 1) < .0001);
  }
}

// Exercise every outfit, including wearing the packs directly on the body.
const kit = startingKit("ronin");
for (let mask = 0; mask < 2 ** RONIN_SLOTS.length; ++mask) {
  const worn = { ...kit.worn };
  RONIN_SLOTS.forEach((slot, i) => { if (!(mask & 1 << i)) delete worn[slot]; });
  const cleanup = dressRonin(scene, worn);
  for (const slot of RONIN_SLOTS) assert.equal(part(roninParts[slot]).visible, !!worn[slot]);
  for (const name of ["Human", "Helmet", "Collar"]) assert.equal(part(name).visible, true);
  for (const name of ["Collar", "Cargo"]) {
    const mesh = part(name);
    assert.equal(mesh.morphTargetInfluences[mesh.morphTargetDictionary.UnderHaori], worn.coat ? 1 : 0);
  }
  for (const [key, name] of Object.entries({ coat: "Core", legs: "Thighs", feet: "Feet" })) {
    assert.equal(part(name).visible, !worn[key]);
  }
  for (const name of ["Sling", "Rucksack"]) {
    const mesh = part(name);
    assert.equal(mesh.morphTargetInfluences[mesh.morphTargetDictionary.WithoutHaori], worn.coat ? 0 : 1);
  }
  cleanup();
}
const store = new Map();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
  getItem: key => store.get(key) ?? null, setItem: (key, text) => store.set(key, text),
} });
const state = useInventory.getState;
const equip = id => assert.equal(wear(state().pack.findIndex(s => s?.id === id)), "ok");
selectWardrobe("ronin");
for (const slot of RONIN_SLOTS) assert.equal(takeOff(slot), "ok");
selectWardrobe("field");
assert.deepEqual(wardrobeOf("ronin").worn, {});
assert.deepEqual(state().worn, startingKit().worn);
assert.equal(takeOff("legs"), "needed");
selectWardrobe("ronin");
assert.deepEqual(state().worn, {});
for (const id of Object.values(kit.worn)) equip(id);
assert.deepEqual(state().worn, kit.worn);
equip("ronin-haori-dusk");
const shell = part("Human").material;
const trousers = part("Cargo").material;
const material = part("Haori").material, release = dressRonin(scene, state().worn);
assert.ok(material.vertexColors, "occlusion at the folds");
assert.notEqual(trousers.map, material.map, "the shell has its own pattern and lining");
assert.ok(material.map && material.normalMap && material.metalness === 0);
assert.equal(part("Sling").material.map, trousers.map);
assert.notEqual(part("Haori").material, material);
assert.equal(part("Human").material, shell);
assert.equal(part("Cargo").material, trousers);
release();
assert.equal(part("Haori").material, material);
assert.equal(readKit(JSON.stringify(kit)).worn.legs, "trousers");

// A front shot at the standing head height used to lose a prone hero behind cover.
const camera = new PerspectiveCamera(52, 16 / 9), target = new Vector3();
const frame = portraitCamera({ current: scene });
for (const posture of [PRONE, STAND]) {
  stance.at = posture;
  frame(camera, target);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  const ends = posture === STAND ? [[0, 0, 0], [0, 1.8, 0]] : [[0, .1, -.95], [0, .42, .9]];
  for (const point of ends) {
    const { x, y } = new Vector3(...point).project(camera);
    assert.ok(x > -.85 && x < .4 && Math.abs(y) < .95);
  }
}

// Sample skinned vertices in motion with the actual Level Kit recordings.
const mixer = new AnimationMixer(scene);
function play(clip) {
  const action = mixer.clipAction(clip).play();
  const first = new Vector3(), p = new Vector3();
  let moved = false;
  for (const t of [.05, .38, .77]) {
    mixer.setTime(t * clip.duration);
    scene.updateMatrixWorld(true);
    for (const mesh of meshes) {
      mesh.getVertexPosition(0, p);
      assert.ok(Number.isFinite(p.length()) && p.length() < 5, clip.name + " · " + mesh.name);
      if (mesh.name !== "Helmet") continue;
      if (t === .05) first.copy(p);
      else if (first.distanceTo(p) > .00001) moved = true;
    }
  }
  action.stop();
  mixer.uncacheClip(clip);
  assert.ok(moved, clip.name);
}
animations.forEach(play);
const paths = new Set([
  ...STRIDE_URLS, ...Object.values(GAIT_TAKES.urls), ...Object.values(MOVES).map(m => m.url),
  ...Object.values(HANG_CLIPS), ...Object.values(LANDING_CLIPS), ...Object.values(LEAP_CLIPS),
  ...Object.values(RIFLE_CLIPS), ...STANCE_URLS, ...SWORD_URLS, ...SAW_URLS, KICK_URL, ...FALL_URLS,
  obriiPilotRig.runClip, "/3d-models/animations-pack/Lifting.fbx",
  ...["left turn 90", "right turn 90", "left turn", "right turn"].map(name => "/3d-models/animations-pack/Locomotion Pack/" + name + ".fbx"),
].map(decodeURI));
const fbx = new FBXLoader();
const warn = console.warn;
console.warn = (...args) => /THREE.FBXLoader:|deprecated/i.test(String(args[0])) || warn(...args);
for (const path of paths) {
  const source = fbx.parse(bytes(path), "");
  const height = root => root.getObjectByName("mixamorigHips").position.length();
  const clip = adaptMixamoClip({ source, target: scene, name: path,
    skipMissingBones: true, translationScale: height(scene) / height(source) });
  assert.ok(clip.tracks.length >= 20, path);
  play(clip);
}
console.warn = warn;
console.log("Ronin: 32 outfits,", animations.length, "built-in clips and", paths.size, "FBX recordings");

// Cast through each keeper, the actual steel and the skinned pocket. The
// deeper ARAH mount used to leave both blades suspended behind this bag.
const bag = part("Rucksack"), mount = new RoninPack(bag);
scene.add(mount);
scene.scale.setScalar(obriiPilotRig.scale);
const bones = new Map(bag.skeleton.bones.map(b => [b.name.replace(/^mixamorig/, "").toLowerCase(), b]));
const rig = { root: scene, grip: buildRifleGrip(bones) };
const { scene: cleaver } = await loader.parseAsync(bytes(BLADES.uruk.url), "");
const pair = [new Group(), new Group()];
for (const holder of pair) {
  const model = new Group();
  model.rotation.z = BLADES.uruk.roll;
  model.add(cleaver.clone());
  holder.add(model);
  holder.matrixAutoUpdate = false;
}
const [first, second] = pair, ray = new Raycaster();
for (const coat of [kit.worn.coat, undefined]) {
  const release = dressRonin(scene, { ...kit.worn, coat });
  for (const clip of animations) {
    const action = mixer.clipAction(clip).play();
    for (const fraction of [.05, .38, .77]) {
      mixer.setTime(clip.duration * fraction);
      scene.updateMatrixWorld(true);
      mount.carry(rig, first, "dual", 0);
      mount.carryPair(rig, first, second);
      mount.updateTransfer();
      const stowed = pair.map(h => h.matrix.clone());
      mount.hang(first, "dual");
      mount.hang(second, "dual", true);
      scene.updateMatrixWorld(true);
      bag.computeBoundingSphere();
      const inward = new Vector3(0, 0, -1).transformDirection(mount.matrixWorld);
      for (const [i, holder] of pair.entries()) {
        assert.ok(holder.matrix.equals(stowed[i]), "changing weapons moved a stowed cleaver");
        for (const z of [.224, .359]) {
          const at = new Vector3(0, .008, z).applyMatrix4(holder.matrixWorld);
          ray.set(at.addScaledVector(inward, -.1), inward);
          const hit = object => ray.intersectObject(object)[0]?.distance;
          const strap = hit(part("CleaverLoops")), steel = hit(holder), fabric = hit(bag);
          assert.ok(strap < steel && steel < fabric && fabric - steel < .022,
            `${clip.name} · blade ${i} at ${z} · strap ${strap}, steel ${steel}, pocket ${fabric}`);
        }
      }
    }
    action.stop();
  }
  release();
}
mount.dispose();
console.log("Ronin: both cleavers inside both loops with and without the coat");
