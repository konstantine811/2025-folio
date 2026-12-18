// node_modules/.bin/esbuild scripts/level-kit-rifle.test.mjs --bundle --platform=node --format=esm | node --input-type=module
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Group, Quaternion, Vector3 } from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { adaptMixamoClip } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/character-animation/adapt-mixamo-clip.ts";
import { RIFLE, RIFLE_CLIPS, RIFLE_POINTS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-config.ts";
import { buildRifleGrip } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-grip.ts";
import { solveRifleGrip } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-ik.ts";
import { rifleRuntime, startReload, stepRifle, toggleRifle, useRifle } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-store.ts";
import { sampleHubConfig } from "../src/components/page-partials/pages/experimental/three-scenes/games/starter-hub/sample-hub.config.ts";
import { obriiPilotRig } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/obrii-pilot-rig.ts";

function bytes(path) {
  const data = readFileSync("public" + decodeURI(path));
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.length);
}

// Keep the actual GLB skeletons, including their different units and bind axes.
globalThis.self = globalThis;
const loader = new GLTFLoader();
loader.setDRACOLoader({ preload() {} });
loader.register(() => ({ name: "skip-mesh", loadMesh: () => Promise.resolve(new Group()) }));
const sources = Object.entries(RIFLE_CLIPS).map(([name, url]) => [name, new FBXLoader().parse(bytes(url), "")]);
const position = bone => bone.getWorldPosition(new Vector3());

for (const [path, scale, joints] of [
  [sampleHubConfig.modelPath, sampleHubConfig.modelScale, 6],
  ["/3d-models/obrii/pilot.glb", obriiPilotRig.scale, 15],
]) {
  const { scene } = await loader.parseAsync(bytes(path), "");
  const root = new Group();
  root.add(scene);
  root.scale.setScalar(scale);
  root.position.set(4, 1, -7);
  root.rotation.y = 1.4;
  const bones = new Map();
  scene.traverse(bone => {
    if (bone.isBone) bones.set(bone.name.replace(/^mixamorig/, "").toLowerCase(), bone);
  });
  const grip = buildRifleGrip(bones);
  const holder = new Group();
  holder.matrixAutoUpdate = false;
  holder.matrix.copy(grip.holder);
  grip.right.hand.add(holder);
  const local = name => holder.worldToLocal(position(bones.get(name)));
  const hips = bones.get("hips");
  const rest = hips.position.clone();
  for (const [name, source] of sources) {
    hips.position.copy(rest);
    const clip = adaptMixamoClip({
      source, target: scene, name, skipMissingBones: true,
      translationScale: rest.length() / source.getObjectByName("mixamorigHips").position.length(),
    });
    const tracks = clip.tracks.map(t => {
      const [bone, property] = t.name.split(".");
      return [scene.getObjectByName(bone)[property], t.createInterpolant()];
    });
    const reload = name === "reload";
    const aiming = name.startsWith("aim") || name === "fire";
    for (let frame = 0; frame < 24; frame++) {
      for (const [property, sampler] of tracks) property.fromArray(sampler.evaluate(frame * clip.duration / 24));
      root.updateMatrixWorld(true);
      const support = position(grip.left.hand);
      const target = new Vector3(frame % 2 ? -1.2 : 0.7, 3 * Math.sin(frame), frame % 3 ? 4 : 80)
        .applyQuaternion(root.quaternion).add(position(grip.right.arm));
      solveRifleGrip(root, grip, aiming ? target : null, +aiming, 1, +reload);
      const context = path + " " + name + " frame " + frame;
      if (aiming) {
        const muzzle = holder.localToWorld(RIFLE_POINTS.muzzle.clone());
        const forward = holder.getWorldDirection(new Vector3());
        assert.ok(forward.angleTo(target.sub(muzzle)) < 1e-5, "Off crosshair: " + context);
      }
      if (reload) {
        assert.ok(position(grip.left.hand).distanceTo(support) < 1e-6, "Reload hand was pinned: " + context);
      } else {
        // Opposite sides of the handguard, with the palm below it.
        assert.ok(local("lefthandindex3").x < 0 && local("lefthandthumb3").x > 0, context);
        assert.ok(local("lefthand").y < RIFLE_POINTS.handguard.y, context);
      }
      assert.ok(local("righthandindex1").x < 0 && local("righthandthumb3").x > 0, context);
      for (const arm of reload ? [grip.right] : [grip.right, grip.left]) {
        assert.ok(holder.worldToLocal(position(arm.hand)).distanceTo(arm.wrist) < 0.0001, "Wrist drift: " + context);
        const wrist = holder.getWorldQuaternion(new Quaternion()).multiply(arm.rotation);
        assert.ok(wrist.normalize().angleTo(arm.hand.getWorldQuaternion(new Quaternion()).normalize()) < 1e-4, context);
        assert.equal(arm.fingers.length, joints);
        for (const finger of arm.fingers) assert.ok(finger.bone.quaternion.angleTo(finger.rotation) < 1e-5, context);
      }
    }
  }
  console.log("PASS: rifle grip, aim, recoil and reload on " + path);
}

toggleRifle();
rifleRuntime.trigger = true;
assert.ok(stepRifle(1 / 60) && useRifle.getState().firing);
rifleRuntime.trigger = false;
stepRifle(2 / RIFLE.fireRate);
assert.equal(useRifle.getState().firing, false);
startReload();
assert.equal(stepRifle(RIFLE.reloadSeconds), false);
assert.equal(useRifle.getState().ammo, RIFLE.magazine);
toggleRifle();
assert.equal(useRifle.getState().armed, false);
console.log("PASS: trigger release, reload and holster");
