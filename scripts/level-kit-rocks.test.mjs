// node_modules/.bin/esbuild scripts/level-kit-rocks.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import RAPIER from "@dimforge/rapier3d-compat";
import { rockSettings, rockShapeKeys } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/rocks.ts";
import { rockGeometry } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/rock-geometry.ts";
import { contentItemByKey, migrateLevel } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-objects.ts";
import { useLevelEditorStore } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/use-level-editor-store.ts";
import { levelDemo } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-demos.ts";

const bad = rockSettings({ shape: "constructor", biome: "xyz", size: "LARGE", tilt: -85, seed: NaN, coverage: 310 });
assert.deepEqual(bad, { ...rockSettings(), tilt:-35, coverage:100 });
const demo = levelDemo("rocks");
let saved;
Object.defineProperty(globalThis, "localStorage", { value: { setItem: (_, json) => { saved = JSON.parse(json); } } });
const editor = useLevelEditorStore.getState;
const pair = demo.objects.filter(o=>o.type==="rocks").slice(0,2);
pair.forEach(o=>editor().addObject(o));
editor().select(pair[0].id,true);
assert.equal(editor().selectedIds.length,2);
editor().patchSelected(o=>({ rock:rockSettings({...o.rock,biome:"winter"}) }));
const current = () => editor().level.objects.slice(-2).map(o=>o.rock);
assert.deepEqual(current(),pair.map(o=>({...o.rock,biome:"winter"})));
editor().undo();
assert.deepEqual(current(),pair.map(o=>o.rock));
editor().redo();
assert.deepEqual(current(),pair.map(o=>({...o.rock,biome:"winter"})));
editor().persistDraft();
assert.deepEqual(saved.objects.slice(-2).map(o=>o.rock),current());
const loaded = migrateLevel(JSON.parse(JSON.stringify(demo)));
assert.deepEqual(loaded.objects.map(o=>o.rock), demo.objects.map(o=>o.rock));
assert.equal(rockShapeKeys.length,6);
let peak = 0;
for (const shape of rockShapeKeys) {
  const item = contentItemByKey("rocks-"+shape);
  assert.equal(item.category,"Landscape");
  assert.equal(item.make().rock.shape,shape);
  const settings = rockSettings({shape});
  const {geometry,solidIndexCount} = rockGeometry(settings);
  const pos = geometry.attributes.position.array;
  const winter = rockGeometry({...settings,biome:"winter",coverage:100});
  assert.deepEqual(winter.geometry.attributes.position.array,pos);
  assert.deepEqual(winter.geometry.index.array,geometry.index.array);
  const bare = rockGeometry({...settings,debris:0});
  assert.deepEqual(bare.geometry.index.array,geometry.index.array.slice(0,solidIndexCount));
  assert.deepEqual(bare.geometry.attributes.position.array,pos.slice(0,bare.geometry.attributes.position.array.length));
  assert.notDeepEqual(rockGeometry({...settings,seed:817}).geometry.attributes.position.array,pos);
  for (const seed of [0,1,56,105,99999999]) {
    const variant = rockGeometry({...settings,seed,erosion:100,tilt:35,debris:100}).geometry;
    assert.ok(variant.attributes.position.array.every(Number.isFinite));
    assert.ok(variant.attributes.normal.array.every(Number.isFinite));
    assert.ok(variant.boundingBox.min.y<0 && variant.boundingBox.max.y>0);
    assert.ok(variant.index.array.every(i=>i<variant.attributes.position.count));
    peak = Math.max(peak,variant.index.count/3);
  }
}
assert.ok(peak < 8000);
await RAPIER.init();
for (const seed of [0,1,75,173,541,1154,81216,99999999]) {
  const world = new RAPIER.World({x:0,y:-9.81,z:0});
  const {geometry,solidIndexCount,solidVertexCount} = rockGeometry(rockSettings({shape:"arch",seed}));
  world.createCollider(RAPIER.ColliderDesc.trimesh(geometry.attributes.position.array.subarray(0,solidVertexCount*3), new Uint32Array(geometry.index.array.slice(0,solidIndexCount))));
  world.step();
  const capsule = new RAPIER.Capsule(.7,.4);
  const rotation = {x:0,y:0,z:0,w:1};
  for(let z=-4;z<=4;z+=.2) {
    assert.equal(world.intersectionWithShape({x:0,y:1.12,z}, rotation, capsule),null, "blocked arch "+seed);
  }
  const hit = (origin,direction)=>world.castRay(new RAPIER.Ray(origin,direction),12,true)?.timeOfImpact;
  for(const x of [-1,1]) assert.ok(hit({x:0,y:1,z:0},{x,y:0,z:0})>1,"missing support");
  assert.ok(hit({x:0,y:0,z:0},{x:0,y:1,z:0})>2.5,"missing lintel");
  world.free();
}
console.log("PASS six rock recipes, seeds, saved settings, independent cover and debris, arch clearance. Peak triangles:", peak);
