// node_modules/.bin/esbuild scripts/level-kit-robot.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import { checkEnemyFall } from "./level-kit-fall-check.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import RAPIER from "@dimforge/rapier3d-compat";
import { Group, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { createStalkerPreview } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/default-level.ts";
import { contentItemByKey, cloneObject, migrateLevel } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-objects.ts";
import { enemyTerrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-navigation.ts";
import { Encounter } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/level-combat.ts";
import { StalkerBrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/stalker-brain.ts";
import { robotProfile, robotRig, robotURL } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/robot-rig.ts";

const preview = createStalkerPreview("robot");
const spawn = preview.objects.find(o => o.type === "enemy");
assert.equal(contentItemByKey("robot").make().enemyKind, "robot");
assert.equal(spawn.enemyKind, "robot");
const copy = cloneObject(spawn);
const saved = migrateLevel(JSON.parse(JSON.stringify({ ...preview, objects: [...preview.objects, copy] })));
assert.equal(saved.objects.at(-1).enemyKind, "robot");
assert.notEqual(copy.id, spawn.id);

const bytes = path => {
  const b = readFileSync(path);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
};
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(() => ({ name: "KHR_texture_basisu", loadTexture: async () => null }));
const models = await Promise.all([0,1,2].map(i => loader.parseAsync(bytes("public" + robotURL(i)), "")));
const { scene, animations } = models[1];
const rig = robotRig(scene, animations);
const other = robotRig(scene, animations);
const bone = (r, name) => r.model.getObjectByName("mixamorig" + name).getWorldPosition(new Vector3());
const rest = bone(other, "Hips");
const head = bone(rig, "Head");
for (const [i, triangles] of [49488,17540,5706].entries()) {
  rig.detail(models[i].scene);
  let sum = 0;
  rig.model.traverse(o => { if (o.isSkinnedMesh) sum += o.geometry.index.count / 3; });
  assert.equal(sum, triangles);
  assert.deepEqual(bone(rig, "Head"), head);
}
rig.detail(scene);
console.log("PASS robot level round-trip and mesh swaps on one rig");

await RAPIER.init();
checkEnemyFall(RAPIER, "robot", () => robotRig(scene, animations));
const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
world.createCollider(RAPIER.ColliderDesc.cuboid(40, 0.1, 40).setTranslation(0, -0.1, 0));
world.step();
const terrain = enemyTerrain({ world, rapier: RAPIER }, 0xffffffff);
const skeletons = new GLTFLoader().setDRACOLoader({ preload() {} });
skeletons.register(() => ({ name: "NoPlayerMeshes", loadMesh: async () => new Group() }));
for (const [file, scale, height, yaw] of [
  ["characters/sample-hub-character", 1.5, 1.2, Math.PI], ["obrii/pilot", 0.92, 0.89, 0],
]) {
  const { scene: model } = await skeletons.parseAsync(bytes("public/3d-models/" + file + ".glb"), "");
  model.scale.setScalar(scale);
  model.rotation.y = yaw;
  const encounter = new Encounter([0, height, 12]);
  const target = new Vector3(0, height, 12);
  model.position.z = target.z;
  encounter.sight.sample(model);
  const upper = encounter.sight.upperBody;
  for (const fps of [10,30,60]) {
    target.z = model.position.z = 12;
    encounter.sight.sample(model);
    const ai = new StalkerBrain(new Vector3(), 0, 0.2, "Robot", robotProfile);
    const hits = [];
    const dt = 1 / fps;
    for (let j = 0; j < 7 * fps && hits.length < 2; ++j) {
      const strike = ai.update(dt, target, terrain, upper);
      rig.model.position.copy(ai.position);
      rig.model.rotation.y = ai.yaw;
      const contact = rig.pose(ai.motion, ai.time, dt, upper);
      if (!strike) continue;
      const missed = { chest: upper.chest.clone().setX(1), head: upper.head.clone().setX(1) };
      assert.ok(contact, `${file} at ${fps} FPS: ${ai.motion} must reach the posed chest`);
      assert.equal(rig.pose(ai.motion, ai.time, 0, missed), null, "a sidestep must dodge a committed strike");
      ai.connected();
      hits.push(ai.motion);
      if (hits.length === 1) {
        // Knockback leaves an initially stationary player just outside claw reach.
        target.z += 0.27;
        model.position.z = target.z;
        encounter.sight.sample(model);
      }
    }
    assert.deepEqual(hits, ["Pounce", "Claw"]);
  }
}
console.log("PASS first pounce, melee follow-up and dodges for both player rigs at 10/30/60 FPS");
rig.pose("Die", rig.fallDuration, 0.25);
assert.ok(bone(rig, "Head").y < 0.6);
assert.deepEqual(bone(other, "Hips"), rest);
rig.dispose();
other.dispose();
world.free();
console.log("PASS death pose and independent robots");
