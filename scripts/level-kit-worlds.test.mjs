// node_modules/.bin/esbuild scripts/level-kit-worlds.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import RAPIER from "@dimforge/rapier3d-compat";
import { selectedHero, useLevelEditorStore } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/use-level-editor-store.ts";
import { fromTemplate, templates } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/world-templates.ts";
import { levelDemo } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-demos.ts";
import { rockGeometry } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/rock-geometry.ts";
import { heroRig } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level.types.ts";
import { parseLevelFile } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-storage.ts";
import { portalWorlds, readWorlds, removeWorld, saveWorld, validWorld, worldPath, PORTAL_PREFIX } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/worlds.ts";

const data = new Map();
Object.defineProperty(globalThis, "localStorage", {value:{
  get length() { return data.size; }, key: i => Array.from(data.keys())[i],
  setItem: (k,v) => data.set(k,v), getItem: k => data.get(k) ?? null, removeItem: k => data.delete(k),
}});
const store = useLevelEditorStore.getState;
const choice = () => selectedHero(store());
assert.equal(heroRig("arah"), "obrii");
const source = levelDemo("arah");
const untouched = structuredClone(source);
for (const id of Object.keys(templates)) {
  const world = { level: fromTemplate(id, "arah") };
  assert.ok(validWorld(world), id);
  assert.notEqual(world.level.id, id);
  assert.notEqual(world.level.id, fromTemplate(id,"arah").id);
  assert.equal(world.level.hero,"arah");
  assert.equal(world.level.objects.filter(o=>o.type==="playerStart").length,1);
  const old = structuredClone(world);
  saveWorld(world);
  assert.equal(readWorlds(true).length,0);
  world.level.objects[0].position[0]=99;
  assert.deepEqual(readWorlds().find(w=>w.level.id === world.level.id),old);
}
assert.deepEqual(levelDemo("arah"), untouched);
assert.ok(!validWorld({ level: { ...source, hero: "arah" } }));
assert.equal(readWorlds().length,Object.keys(templates).length);
const map = fromTemplate("winter","arah");
store().setLevel(map);
store().setCharacter("obrii");
assert.equal(choice(),"obrii");
store().undo();
assert.equal(choice(),"arah");
store().redo();
assert.equal(choice(),"obrii");
store().setCharacter("arah");
store().setMode("play");
store().setMode("edit");
assert.equal(JSON.parse(data.get("level-kit:draft")).hero,"arah");
const file = {level:store().level, cover:"data:image/jpeg;base64,AAAA"};
assert.deepEqual(await parseLevelFile(new File([JSON.stringify(file)],"winter.world.json")),file.level);
assert.deepEqual(await parseLevelFile(new File([JSON.stringify(map)],"winter.json")),map);
saveWorld(file, true);
data.set(PORTAL_PREFIX+"bad","{");
const shipped = {level:{...map, name:"Site"}};
store().setLevelName("Чернетка");
store().setCharacter("hub");
assert.deepEqual(portalWorlds([shipped]),[file]);
assert.equal(new URL(worldPath("Полюс 1 & #"),"http://localhost").searchParams.get("world"),"Полюс 1 & #");
assert.equal(validWorld({level: { ...map, hero: "toString" }}),false);
assert.equal(validWorld({ ...file, cover: "https://example.org" }),false);
saveWorld({level:store().level},true);
assert.equal(portalWorlds([])[0].level.hero,"hub");
assert.equal(portalWorlds([])[0].level.name,"Чернетка");
removeWorld(map.id,true);
assert.deepEqual(portalWorlds([shipped]),[shipped]);
assert.equal(portalWorlds([]).length,0);
{
  const picks = () => [store().selectedIds, store().markedIds];
  store().setLevel(fromTemplate("winter","arah"));
  const [a,b,c] = store().level.objects.filter(o=>o.type!=="playerStart" && !o.groupId && !o.locked).map(o=>o.id);
  store().pickRows([a,b]);
  store().setLocked([a,b],true);
  assert.deepEqual(picks(),[[],[a,b]],"locked rows stay picked but cannot be edited");
  store().deleteSelected();
  assert.ok(store().level.objects.some(o=>o.id===a),"a marked object is never deleted");
  store().pickRows([c],true);
  assert.deepEqual(picks(),[[c],[a,b]]);
  store().setHidden([a,b,c],true);
  assert.ok([a,b,c].every(id=>store().level.objects.find(o=>o.id===id).hidden));
  store().undo();
  assert.ok([a,b,c].every(id=>!store().level.objects.find(o=>o.id===id).hidden),"one undo step for all rows");
  store().setLocked([a,b,c],false);
  assert.deepEqual(new Set(store().selectedIds),new Set([a,b,c]));
  store().undo();
  assert.deepEqual(new Set(store().markedIds),new Set([a,b]),"undo marks them again");
  store().select(c);
  assert.deepEqual(picks(),[[c],[]]);
  store().select(a);
  assert.deepEqual(picks(),[[c],[]],"a locked object is not selected from the viewport");
  store().mark(a); store().mark(b,true); store().mark(a,true);
  assert.deepEqual(store().markedIds,[b]);
  store().select(null);
  assert.deepEqual(picks(),[[],[]]);
}
console.log("PASS independent template copies, heroes, draft, undo, import, shelf, portal snapshots, updates and removal");

await RAPIER.init();
for(const id of ["winter","basalt"]) {
  const level=fromTemplate(id,"arah");
  const world = new RAPIER.World({x:0,y:-9.81,z:0});
  for(const o of level.objects.filter(o=>o.type==="rocks")) {
    const { geometry, solidIndexCount, solidVertexCount } = rockGeometry(o.rock);
    world.createCollider(RAPIER.ColliderDesc.trimesh(geometry.attributes.position.array.subarray(0,solidVertexCount*3),
      new Uint32Array(geometry.index.array.slice(0,solidIndexCount)))
      .setTranslation(...o.position).setRotation({x:0,y:Math.sin(o.rotation[1]/2),z:0,w:Math.cos(o.rotation[1]/2)}));
    geometry.dispose();
  }
  world.step();
  for (let z=level.spawn[2];z<23;z+=.2) {
    assert.equal(world.intersectionWithShape({x:0,y:1.12,z},{x:0,y:0,z:0,w:1},new RAPIER.Capsule(.7,.4)),null,id+" blocked at "+z);
  }
  world.free();
  console.log("PASS spawn and path through arch", id);
}
