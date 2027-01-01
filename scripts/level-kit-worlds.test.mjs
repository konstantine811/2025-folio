// node_modules/.bin/esbuild scripts/level-kit-worlds.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import { Euler, Quaternion, Vector3 } from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import { selectedHero, useLevelEditorStore } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/use-level-editor-store.ts";
import { fromTemplate, openingCamera, templates } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/world-templates.ts";
import { levelDemo } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-demos.ts";
import { rockGeometry } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/rock-geometry.ts";
import { migrateLevel } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-objects.ts";
import { heroRig } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level.types.ts";
import { parseLevelFile } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-storage.ts";
import { portalWorlds, readWorlds, removeWorld, saveWorld, validWorld, worldPath, PORTAL_PREFIX } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/worlds.ts";
import { writeEntry } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-vault.ts";

const data = new Map();
Object.defineProperty(globalThis, "localStorage", {value:{
  get length() { return data.size; }, key: i => Array.from(data.keys())[i],
  setItem: (k,v) => data.set(k,v), getItem: k => data.get(k) ?? null, removeItem: k => data.delete(k),
}});
const store = useLevelEditorStore.getState;
const choice = () => selectedHero(store());
assert.equal(heroRig("arah"), "obrii");
assert.equal(heroRig("ronin"), "obrii");
assert.equal(heroRig("viter"), "obrii");
assert.ok(validWorld({ level: fromTemplate("winter", "viter") }));
assert.equal(levelDemo("ronin").hero, "ronin");
assert.equal(levelDemo("parkour").hero, "arah");
assert.ok(validWorld({ level: fromTemplate("winter", "ronin") }));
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
{
  const course = fromTemplate("flow", "viter"), demo = levelDemo("flow");
  assert.equal(demo.hero, "viter");
  assert.equal(course.name, demo.name);
  assert.notEqual(course.id, demo.id);
  const imported = await parseLevelFile(new File([JSON.stringify(course)], "flow.json"));
  assert.equal(imported.objects.filter(o => o.id.startsWith("flow-deck-")).length, 6);
  assert.equal(imported.objects.find(o => o.type === "playerStart").id, "flow-start");
  assert.equal(imported.hero, "viter");
  assert.ok(openingCamera(imported).position[2] < imported.spawn[2]);
  console.log("PASS Viter sky course preview and independent editable template");
}
{
  const desert = fromTemplate("viter", "viter");
  const demo = levelDemo("viter");
  assert.equal(desert.name, "Вітер · Два сонця");
  assert.notEqual(desert.id, demo.id);
  assert.equal(desert.scenery, "arah");
  assert.equal(desert.desertStyle, "twin-suns");
  assert.deepEqual(desert.environment, demo.environment);
  assert(!desert.objects.some(o => o.type === "foundry" || o.type === "enemy"));
  assert.equal(fromTemplate("arah", "viter").desertStyle, undefined);
  assert.equal(readWorlds().find(w => w.level.name === desert.name).level.desertStyle, "twin-suns");
  const copy = { level: { ...desert, id: crypto.randomUUID(), name: "Моя пустеля" }, camera: openingCamera(desert) };
  assert.ok(validWorld(copy));
  const imported = await parseLevelFile(new File([JSON.stringify(copy)], "desert.world.json"));
  store().setLevel(imported);
  assert.equal(choice(), "viter");
  store().setCharacter("ronin");
  assert.equal(store().level.desertStyle, "twin-suns");
  store().setMode("play");
  store().setMode("edit");
  assert.equal(JSON.parse(data.get("level-kit:draft")).desertStyle, "twin-suns");
  console.log("PASS twin suns on template, shelf, renamed copy, import, hero change and draft");
}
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
const viter = fromTemplate("arah", "viter");
assert.equal((await parseLevelFile(new File([JSON.stringify(viter)], "viter.json"))).hero, "viter");
saveWorld(file, true);
void writeEntry(PORTAL_PREFIX+"bad","{");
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
{
  const level = fromTemplate("industrial", "hub");
  const world = new RAPIER.World({x:0,y:-9.81,z:0});
  for (const o of level.objects) {
    if (o.physics !== "static") continue;
    const [w,h,d] = o.scale.map(s => s / 2);
    // Outer corners of the same stair hull that Play builds from the treads.
    const shape = o.type === "stairs" ? RAPIER.ColliderDesc.convexHull(new Float32Array([-w,w].flatMap(x => [
      x,-h,-d, x,-h,d, x,h,-d, x,h,-d+2*d/o.steps, x,-h+2*h/o.steps,d,
    ]))) : RAPIER.ColliderDesc.cuboid(w,h,d);
    world.createCollider(shape.setTranslation(...o.position).setRotation(new Quaternion().setFromEuler(new Euler(...o.rotation))));
  }
  world.step();
  const start = level.objects.find(o => o.type === "playerStart");
  const walk = (...points) => {
    for (let i = 1; i < points.length; i++) {
      const a = new Vector3(...points[i-1]), b = new Vector3(...points[i]);
      const steps = Math.ceil(a.distanceTo(b) / .15);
      for (let j = 0; j <= steps; j++) {
        const p = a.clone().lerp(b, j / steps);
        const hit = world.castRay(new RAPIER.Ray({x:p.x, y:p.y+.7, z:p.z}, {x:0,y:-1,z:0}), 1, true);
        assert(hit && Math.abs(hit.timeOfImpact - .7) < .22, "missing footing at " + p.toArray());
        const floor = p.y + .7 - hit.timeOfImpact;
        for (const [half,radius] of [[.8,.4], [.6,.29]]) {
          // Play raises the bottom of the capsule 40 cm while keeping its top fixed.
          const centre = { x:p.x, y:floor + half + radius + .2, z:p.z };
          assert(!world.intersectionWithShape(centre, new Quaternion(), new RAPIER.Capsule(half-.2,radius)),
            "blocked industrial walkway at " + p.toArray());
        }
      }
    }
  };
  const landing = level.objects.find(o => o.name === "Спуск з галереї");
  const lip = new Vector3(0, 0, -landing.scale[2]/2).applyEuler(new Euler(...landing.rotation)).add(new Vector3(...landing.position));
  walk(start.position, [lip.x,3.6,lip.z], [7.65,0,8.65], [5,0,5], [-3.6,0,5], [-3.6,0,3.2], [-3.6,1.6,0],
    [-3.6,1.6,-14], [-1,1.6,-14], [-1,1.6,-17.5], [-2.6,1.6,-17.5], [-7.4,4,-17.5], [-8.5,4,-17.5],
    [-8.5,4,-19.55], [-4.5,4,-19.55], [-4.5,4,-21], [-5.6,4,-21], [-10.4,6.4,-21], [-14,6.4,-21]);
  walk([-3.6,1.6,-5.7], [4,1.6,-5.7], [4,1.6,-12], [11.1,1.6,-12], [11.1,1.6,-24],
    [11.1,0,-27.2], [11.1,0,-28], [15,0,-28], [15,0,4], [-16,0,4], [-16,0,7.8], [-16,-3.4,14.8]);
  walk([15,0,-28], [19.5,0,-28], [19.5,0,-26], [19.5,-3.4,-19], [19.5,-3.4,1]);
  world.free();
  console.log("PASS industrial stairs, gantry, roof, tank access and lower circuit for both rigs");
}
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
{ // A copy saved with the first parkour yard gets the later stations once, and keeps what the author did.
  const fresh = fromTemplate("parkour", "arah"), names = level => new Set(level.objects.map(o => o.name));
  assert.ok(names(fresh).has("Скеля для лазіння") && names(fresh).has("Висока скеля для лазіння"));
  assert.equal(migrateLevel(fresh), fresh, "a new copy is left alone");
  const old = JSON.parse(JSON.stringify(fresh));
  delete old.parkourRevision;
  old.objects = old.objects.slice(0, 15);
  Object.assign(old.objects[0], { position: [0, -.1, 0], scale: [40, .2, 40] });
  old.objects[2].position = [1, 2, 3];
  old.objects.push({ ...old.objects[3], id: "mine", name: "Моє" });
  const now = migrateLevel(old);
  assert.deepEqual([...names(now)].sort(), [...names(fresh), "Моє"].sort());
  assert.equal(now.objects.length, fresh.objects.length + 1);
  assert.deepEqual(now.objects.slice(1, 16), old.objects.slice(1), "the author's objects");
  const [floor] = now.objects;
  for (const o of now.objects) assert.ok(Math.abs(o.position[0] - floor.position[0]) < floor.scale[0] / 2 && Math.abs(o.position[2] - floor.position[2]) < floor.scale[2] / 2, o.name + " off the floor");
  // Deleted afterwards: gone for good.
  const less = { ...now, objects: now.objects.filter(o => o.name !== "Паркан") };
  assert.equal(migrateLevel(less), less);
  // Halfway: only the missing ones come.
  const half = { ...fresh, parkourRevision: undefined, objects: fresh.objects.filter(o => !/скеля/i.test(o.name)) };
  assert.equal(migrateLevel(half).objects.length, fresh.objects.length);
  console.log("PASS saved parkour yards get new stations");
}
