// node_modules/.bin/esbuild scripts/level-kit-rocks.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import RAPIER from "@dimforge/rapier3d-compat";
import { rockSettings, rockShapeKeys } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/rocks.ts";
import { looseStoneCollider, rockGeometry, SOLID_STONE_HEIGHT } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/rock-geometry.ts";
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
assert.equal(rockShapeKeys.length,8);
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
// Loose stones too tall to step over are obstacles; pebbles stay decorative.
let solidStones = 0, blockedArches = 0;
for (const shape of rockShapeKeys) for (const size of ["S","M","L"]) for (const seed of [1,173,1154]) {
  const rock = rockGeometry(rockSettings({shape,size,seed,debris:100}));
  const stones = looseStoneCollider(rock,1);
  const pos = rock.geometry.attributes.position.array;
  const tall = rock.chips.filter(({start,end}) => {
    const ys = Array.from({length:end-start},(_,i)=>pos[(start+i)*3+1]);
    return Math.max(...ys)-Math.min(...ys) >= SOLID_STONE_HEIGHT;
  });
  assert.equal(stones?.vertices.length ?? 0, tall.reduce((n,c)=>n+(c.end-c.start)*3,0));
  assert.equal(looseStoneCollider(rock,.01),null,"pebbles of a tiny rock must not collide");
  if (!stones) continue;
  assert.ok(stones.indices.every(i=>i<stones.vertices.length/3));
  const world = new RAPIER.World({x:0,y:0,z:0});
  world.createCollider(RAPIER.ColliderDesc.trimesh(stones.vertices,stones.indices));
  world.step();
  for (const {start,end} of tall) {
    let x=0,y=-Infinity,z=0;
    for (let i=start;i<end;i++) { x+=pos[i*3]; z+=pos[i*3+2]; y=Math.max(y,pos[i*3+1]); }
    x/=end-start; z/=end-start;
    const hit = world.castRay(new RAPIER.Ray({x,y:y+5,z},{x:0,y:-1,z:0}),20,true);
    assert.ok(hit && hit.timeOfImpact < 5.5, "walked through a stone of "+shape+" "+size+" "+seed);
    solidStones++;
  }
  if (shape==="arch") {
    const capsule = new RAPIER.Capsule(.7,.4);
    for(let z=-4;z<=4;z+=.2) if (world.intersectionWithShape({x:0,y:1.12,z},{x:0,y:0,z:0,w:1},capsule)) { blockedArches++; break; }
  }
  world.free();
}
assert.ok(solidStones > 100);
console.log("INFO solid loose stones checked:", solidStones, "arches with a stone in the passage:", blockedArches);
console.log("PASS", rockShapeKeys.length, "rock recipes, seeds, saved settings, independent cover and debris, arch clearance. Peak triangles:", peak);
