// node_modules/.bin/esbuild scripts/level-kit-blood.test.mjs --bundle --platform=node --format=esm --main-fields=module,main | node --input-type=module
import assert from "node:assert/strict";
import RAPIER from "@dimforge/rapier3d-compat";
import { Object3D, PerspectiveCamera, Quaternion, Vector3 } from "three";

// The textures are painted on a canvas; the placement under test does not need the pixels.
const anything = new Proxy(function () {}, { get: (_, key) => key === Symbol.toPrimitive ? () => 0 : anything, apply: () => anything, set: () => true });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => anything }) };
const { BloodFx } = await import("../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-blood.ts");

await RAPIER.init();
const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
const scenery = (1 << 1) << 16 | 0xffff;
// A rock ledge one metre high ends at x = 0; the ground lies below it.
world.createCollider(RAPIER.ColliderDesc.cuboid(3, .5, 3).setTranslation(-3, .5, 0).setCollisionGroups(scenery));
world.createCollider(RAPIER.ColliderDesc.cuboid(10, .5, 10).setTranslation(0, -.5, 0).setCollisionGroups(scenery));
world.step();
const fx = new BloodFx({ world, rapier: RAPIER });
const camera = new PerspectiveCamera();
const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
const under = (x, y, z) => { ray.origin = { x, y: y + .05, z }; return world.castRay(ray, 5, true).timeOfImpact - .05; };

// A body dies at the very edge of the ledge: its pool must lie on the ledge and on the
// ground below, never hang over the drop as a flat plate.
{
  const torso = new Object3D();
  torso.position.set(-.15, 1.3, 0);
  torso.updateMatrixWorld();
  fx.cut({ point: new Vector3(-.15, 1.5, 0), killed: { torso, settled: () => true } }, new Vector3(1, 0, 0));
  fx.step(1 / 60, camera);
  const pool = fx.group.children.find(o => o.isMesh && !o.isInstancedMesh && o.visible);
  assert.ok(pool, "a pool appears once the body settles");
  const { position, uv } = pool.geometry.attributes;
  let high = 0, low = 0;
  for (let i = 0; i < position.count; i++) {
    const gap = under(position.getX(i), position.getY(i), position.getZ(i));
    assert.ok(gap > 0 && gap < .02, `pool point ${i} at ${[position.getX(i), position.getY(i), position.getZ(i)]} is ${gap} m above the ground`);
    if (position.getY(i) > .9) high++; else if (position.getY(i) < .1) low++;
  }
  assert.ok(high > 10 && low > 10, `the pool follows the ledge and the ground (${high} up, ${low} down)`);
  // It spreads: the texture starts far larger than the sheet and ends fitted to it.
  const span = () => Math.max(...Array.from({ length: uv.count }, (_, i) => uv.getX(i))) - Math.min(...Array.from({ length: uv.count }, (_, i) => uv.getX(i)));
  const early = span();
  for (let i = 0; i < 100; i++) fx.step(.3, camera);
  assert.ok(early > 20 && Math.abs(span() - 1) < .01, `pool spreads from a spot to its full size (${early} → ${span()})`);
  console.log("PASS blood pool lies on a ledge and the ground below:", high, "points up,", low, "down");
}

// A wide spray mark near the edge shrinks until the rock holds it.
{
  const flat = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(0, 1, 0));
  const up = new Vector3(0, 1, 0);
  assert.equal(fx.rests(new Vector3(-1.5, 1, 0), flat, up, 1, 1), true);
  assert.equal(fx.rests(new Vector3(-.1, 1, 0), flat, up, 1, 1), false);
  assert.equal(fx.rests(new Vector3(-.1, 1, 0), flat, up, .2, .2), true);
  console.log("PASS a blood spray near an edge is cut to what the rock holds");
}
fx.dispose();
