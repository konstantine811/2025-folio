// node_modules/.bin/esbuild scripts/level-kit-remains.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import RAPIER from "@dimforge/rapier3d-compat";
import { Group, PerspectiveCamera, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { EnemyRemains } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-remains.ts";
import { EnemyFall } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-fall.ts";
import { STALKER_URL, stalkerRig } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/stalker-rig.ts";
import { SCENERY_GROUPS } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/physics-layers.ts";

const loader = new GLTFLoader();
loader.register(() => ({ name: "RigTest", loadTexture: async () => null }));
const bytes = readFileSync("public" + STALKER_URL);
const { scene, animations } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), "");
await RAPIER.init();
const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
world.createCollider(RAPIER.ColliderDesc.cuboid(40, 0.1, 40).setTranslation(0, -0.1, 0).setCollisionGroups(SCENERY_GROUPS));
const fallen = new Set();
const remains = new EnemyRemains(fallen);
const actors = new Group();
const rigs = [];
const dt = 1 / 60;

function drop(x, z) {
  const rig = stalkerRig(scene, animations);
  rigs.push(rig);
  const { model } = rig;
  actors.add(model);
  model.position.set(x, 0, z);
  const fall = new EnemyFall({ world, rapier: RAPIER }, {
    model, kind: "stalker", point: model.getObjectByName("mixamorigSpine1").getWorldPosition(new Vector3()),
    dir: new Vector3(0.2, 0, -1).normalize(), velocity: new Vector3(), bias: 0,
  });
  fallen.add(fall);
  return fall;
}

function frame() {
  world.step();
  for (const fall of fallen) fall.update(dt);
  remains.step(dt, null);
}

function msPerStep(count, step) {
  const start = performance.now();
  for (let i = 0; i < count; ++i) step();
  return ((performance.now() - start) / count).toFixed(3);
}

// Bodies falling out of the world must not take a place in the queue.
const lost = drop(100, 100);
for (let i = 0; i < 450; i++) frame();
assert.ok(!lost.model.visible && !fallen.size && !remains.group.children.length);

const first = Array.from({ length: 50 }, (_, i) => drop((i % 10 - 4.5) * 5, Math.floor(i / 10) * 5));
const moving = msPerStep(40, frame);
for (let i = 0; i < 450; i++) frame();
assert.equal(world.bodies.len(), 0);
assert.equal(world.impulseJoints.len(), 0);
assert.equal(world.colliders.len(), 1, "only the floor");
const resting = msPerStep(3600, frame);
assert.equal(fallen.size, 50);
assert.ok(first.every(f => f.settled() && f.model.visible && fallen.has(f)));
assert.equal(remains.group.children.length, 0);
const meshes = [];
actors.traverseVisible(node => { if (node.isSkinnedMesh) meshes.push(node); });
const triangles = meshes.reduce((n, m) => n + (m.geometry.index ?? m.geometry.attributes.position).count / 3, 0);
const transforms = msPerStep(300, () => {
  actors.updateMatrixWorld();
  for (const mesh of meshes) mesh.skeleton.update();
});
console.log("50 Stalkers, CPU ms/step (no rendering)", { moving, resting, transforms, triangles });

const camera = new PerspectiveCamera(70, 2, 0.1, 150);
camera.position.set(0, 2, 35);
camera.updateMatrixWorld();
const recent = drop(0, 30);
remains.step(dt, null, camera);
assert.equal(fallen.size, 50);
assert.ok(!first[0].model.visible && !fallen.has(first[0]) && fallen.has(recent));
assert.equal(remains.group.children.length, 1);
drop(5, 30);
drop(10, 30);
remains.step(dt, null, camera);
assert.deepEqual([...fallen].slice(0, 47), first.slice(3));
assert.equal(fallen.size, 50);
assert.equal(remains.group.children.length, 3);
const detailed = remains.group.children.filter(group => group.children.some(node => node.isSkinnedMesh));
assert.equal(detailed.length, 2, "only one full fracture per frame");
assert.ok(remains.group.children[2].children.some(node => node.isInstancedMesh && node.visible), "immediate dust");
for (let i = 0; i < 35; i++) frame();
assert.ok(remains.group.children.every(group => group.children.some(node => node.isInstancedMesh && node.visible)));
for (let i = 0; i < 160; i++) frame();
assert.equal(remains.group.children.length, 0);
camera.rotation.y = Math.PI;
camera.updateMatrixWorld();
drop(15, 30);
remains.step(dt, null, camera);
assert.equal(fallen.size, 50);
assert.ok(!first[3].model.visible && first[4].model.visible);
assert.equal(remains.group.children.length, 0, "no fracture behind camera");
remains.dispose();
for (const fall of fallen) fall.dispose();
for (const rig of rigs) rig.dispose();
assert.equal(world.bodies.len(), 0);
world.free();
console.log("PASS 50 retained bodies, void, oldest first, simultaneous deaths, offscreen and cleanup");
