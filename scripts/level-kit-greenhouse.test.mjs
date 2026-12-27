// node_modules/.bin/esbuild scripts/level-kit-greenhouse.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import RAPIER from "@dimforge/rapier3d-compat";
import { trackGroundSpeed } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/character-animation/ground-speed.ts";
import { obriiPilotRig } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/obrii-pilot-rig.ts";
import { sampleHubConfig } from "../src/components/page-partials/pages/experimental/three-scenes/games/starter-hub/sample-hub.config.ts";
import { cameraClearance } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/physics/camera-clearance.ts";
import { SCENERY_GROUPS, SCENERY_QUERY, ENEMY_BODY } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/physics-layers.ts";
import { greenhouseDrive, isMover } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/railcar.ts";
import { aboard, relative, rideDeck } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/deck.ts";
import { ATTACKS, FIRST_WAVE, LEAP, PACK_LIMIT, Runner } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/pursuit.ts";
import { crawlway, GALLOP_STRIDE, HIND_PLANT, TUNNEL } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/crawlway.ts";
import { CRY_LEAD, EXIT_INTERVAL, HALL_KILLS, RUSH_COUNT, RUSH_INTERVAL, SLEEPERS } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/horde.ts";
import { DataUtils, Group, Matrix4, Mesh, PerspectiveCamera, Ray, Vector3 } from "three";
import { isProp } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/landmarks.ts";
import { carved, CARVED, GORGE, HANGED, NEAR, openAir, outcrops, pitFloor, weld } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/chasm.ts";
import { startRoom } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/wall/start-room.ts";
import { Fracture, MasonryField, masonry } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/wall/fracture.ts";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { RISE_URLS } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/knockdown.ts";
import { thrown } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/thrown-take.ts";
import { STALKER_URL } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/stalker-rig.ts";
import { FALLS } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/fall-take.ts";
import { packMesh, PACK_BODIES } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/pack-mesh.ts";
import { poses } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/pack-poses.ts";
import { at, deep, gardenerRoute, GATE_AT, junction, railway } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/layout.ts";
import { bunkerBlackout, GREENHOUSE_SPRINT, startGreenhouse } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/run.ts";
import { CONTENT_ITEMS, migrateLevel } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-objects.ts";
import { createDefaultLevel } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/default-level.ts";
import { trim } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/trim.ts";
import { levelDemo } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-demos.ts";
import { bead, channels, outletY, fallingDrop } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/wall/runoff.ts";
import { fromTemplate } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/world-templates.ts";
import { validWorld } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/worlds.ts";
import { fixtures, hallCircuit, hallPower } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/emergency-power.ts";
import { hallFittings } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/hall-fittings.ts";

import { hallRoom, barrelSpots, clear, DRUM } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/wall/hall.ts";
import { dressing, pools, smears } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/wall/hall-dressing.ts";
import { roomDrips, rot } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/wall/rot.ts";
import { areaWeapons } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/area-weapons.ts";
import { registerTarget } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-targets.ts";
import { groups, LAYER } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/physics-layers.ts";

const demo = levelDemo("greenhouse");
{
  const slots = demo.objects.filter(o=>o.type==="pointLight" && o.id.startsWith("gh9-bunker-"));
  assert.deepEqual(slots.map(o=>hallCircuit(o.id)),[undefined,0,1,2]);
  assert.equal(hallCircuit("gh9-bunker-38-b"),1);
  const site = startGreenhouse(demo).horde.site;
  const lamps = fixtures(demo.objects,site);
  assert.equal(lamps.length,5);
  assert.ok(lamps.every(l=>l.reach>0 && l.reach<=15));
  for (const vent of site.vents) {
    const {x,z,dx,dz} = crawlway(vent,site.vault);
    const [px,py,pz] = lamps.find(l=>l.id===vent.id).position;
    assert.ok(py>vent.position[1]+vent.scale[1]/2+.5);
    assert.ok((px-x)*dx+(pz-z)*dz>TUNNEL);
  }
  assert.equal(fixtures(demo.objects,{...site,vents:[]}).length,3);
  const {ceiling,metal} = hallFittings(site.vault,lamps);
  assert.ok(ceiling.attributes.normal.getY(0)<-.99);
  assert.ok(metal.attributes.position.array.every(Number.isFinite));
  ceiling.dispose();
  metal.dispose();
  for (const rate of [30,60,120]) {
    const dimmed = new Set();
    for (let frame=rate;frame<=rate*40;frame++) {
      const t = frame/rate;
      for (const {circuit:i} of lamps) {
        const power = hallPower(i,t,0,false);
        assert.ok(power>.07 && power<=1);
        if (power<.2) dimmed.add(i);
        assert.equal(hallPower(i,t,0,true),1);
        assert.equal(hallPower(i,t,7,false),0);
      }
    }
    assert.equal(dimmed.size,5);
  }
  assert.ok(hallPower(0,3,0,false)<.1);
  assert.ok(hallPower(1,3,0,false)>.9);
  assert.ok(hallPower(0,3.25,0,false)>.5);
  assert.ok(hallPower(0,3.5,0,false)<.2);
  console.log("PASS caged lamps, tunnel clearance, independent flicker, steady reduced motion and lift fade at 30/60/120 Hz");
}
{
  const review = levelDemo("wall");
  assert.equal(startGreenhouse(review), undefined);
  assert.notEqual(review.id, demo.id);
  assert.equal(review.objects.length,1);
  assert.equal(review.objects[0].weapon,"machineGun");
  assert.equal(startGreenhouse(demo).stage, "wake");
  for (const [i,channel] of channels.entries()) {
    let prev = bead(i,0);
    for (let step=1;step<=240;step++) {
      const drop = bead(i,step*channel.period/240);
      assert.equal(drop.x,channel.at(drop.y));
      assert.ok(drop.y>=.08 && drop.y<=channel.top);
      if (drop.age>=prev.age) assert.ok(drop.y<=prev.y);
      prev = drop;
    }
  }
  const hit = Math.sqrt(2*outletY/9.81);
  assert.ok(fallingDrop(0,hit-.01).y>0);
  assert.ok(fallingDrop(0,hit+.01).impact>0);
  assert.equal(fallingDrop(0,hit+.01).y,0);
  console.log("PASS isolated airlock, wall channels and falling water impact");
}
{
  const field = new MasonryField();
  const pillar = demo.objects.find(o=>o.greenhouse==="pillar");
  assert.ok(masonry(pillar));
  assert.equal(masonry(demo.objects.find(o=>o.greenhouse==="hatch")),false);
  const panel = new Fracture(pillar.scale);
  const mesh = new Mesh(panel.geometry);
  mesh.scale.set(...pillar.scale);
  mesh.position.set(...pillar.position);
  mesh.rotation.y=Math.PI/2;
  const impact=mesh.localToWorld(new Vector3(0,-.26,.5));
  let pieces=0;
  field.onDebris=()=>pieces++;
  field.faces.add({mesh,size:pillar.scale,hit:panel.strike.bind(panel)});
  assert.equal(field.shoot(impact,new Vector3(0,1,0)),false);
  assert.equal(field.shoot(impact.clone().addScalar(2),new Vector3(1,0,0)),false);
  const {spall,position,normal}=panel.geometry.attributes;
  const damaged=()=>spall.array.filter(x=>x>0).length;
  assert.equal(damaged(),0);
  assert.ok(field.shoot(impact,new Vector3(1,0,0)));
  const count=damaged();
  assert.ok(count>0);
  for(let i=1;i<60;i++)field.shoot(impact,new Vector3(1,0,0));
  assert.ok(damaged()>count);
  assert.equal(pieces,60);
  assert.ok(normal.array.every(Number.isFinite));
  for(let i=0;i<position.count;i++)if(spall.getX(i)>0) {
    const depth=(.5-position.getZ(i))*pillar.scale[2];
    assert.ok(depth>0 && depth<=.16001);
  }
  const wall = new Fracture([10,5,0]);
  wall.strike(new Vector3(0,0,0),"z",1);
  assert.ok(wall.geometry.attributes.position.array.some((n,i)=>i%3===2&&n<0));
  assert.equal(new Fracture([1,1,0]).geometry.attributes.spall.array.some(Boolean),false);
  console.log("PASS rotated pillar, accumulating craters, solid core and fresh restart");
}
{
  for (const size of [[.6,5,11.2],[12,8,1],[10,5,0]]) {
    const panel = new Fracture(size);
    const g = panel.geometry;
    const {position,normal,spall} = g.attributes;
    for (const axis of size[2] ? ["x","z"] : ["z"]) for (const sign of size[2] ? [1,-1] : [1]) {
      const side = new Vector3();
      side[axis] = sign*.5;
      for(const [along,height] of [[.19,.13],[.18,.11],[-.487,.48],[.47,-.48]]) {
        const p = side.clone();
        p[axis==="x" ? "z" : "x"]=along;
        p.y=height;
        const old=position.array.slice();
        const oldNormals=normal.array.slice();
        for(const a of [position,normal,spall]) a.clearUpdateRanges();
        panel.strike(p,axis,sign);
        // A local edit must include every changed vertex in the GPU upload.
        for(const [attr,before] of [[position,old],[normal,oldNormals]]) {
          const [range] = attr.updateRanges;
          assert.ok(range && range.count<attr.array.length/2);
          for(let i=0;i<attr.array.length;i++) if(before[i]!==attr.array[i]) {
            assert.ok(i>=range.start && i<range.start+range.count);
            if(attr===position && size[2] && i%3===(axis==="x"?0:2))
              assert.ok(sign*(before[i]-attr.array[i])>0);
          }
        }
      }
    }
    const reference=g.clone();
    reference.computeVertexNormals();
    assert.ok(normal.array.every((n,i)=>Math.abs(n-reference.attributes.normal.array[i])<1e-5));
  }
  console.log("PASS local wall damage matches full normals on both sides and bounds GPU uploads");
}
{
  const review = levelDemo("pump"), baseline = levelDemo("pump-base");
  assert.deepEqual(review.spawn, baseline.spawn);
  const run = startGreenhouse(review);
  assert.equal(run.stage, "pump");
  assert.equal(startGreenhouse(demo).stage, "wake");
  assert.equal(startGreenhouse(baseline).parts.pump.asset, undefined);
  const { asset, ...pump } = run.parts.pump;
  assert.deepEqual(pump, startGreenhouse(baseline).parts.pump);
  const binary = readFileSync("public" + asset);
  assert.equal(binary.toString("ascii",0,4), "glTF");
  const [x,,z] = pump.position;
  const p = { x, y:.89, z:z+3.4 };
  assert.ok(run.interact(p));
  run.step(1.5,p);
  assert.equal(run.hud(p).progress, 50);
  run.step(1.5,p);
  assert.equal(run.stage,"power");
}
const level = JSON.parse(JSON.stringify(fromTemplate("greenhouse","obrii")));
assert.ok(validWorld({level}));
assert.notEqual(level.id,demo.id);
assert.deepEqual(level.objects,demo.objects);
const exported = JSON.parse(readFileSync("outputs/level-kit/greenhouse-9.world.json","utf8"));
assert.ok(validWorld(exported));
assert.deepEqual(exported.level.objects,demo.objects);
assert.equal(exported.level.greenhouseRevision,level.greenhouseRevision);
assert.equal(new Set(level.objects.map(o=>o.id)).size, level.objects.length);
const part = name => level.objects.find(o=>o.greenhouse===name);
{
  const isBlock = o => ["box","ramp","stairs","cylinder","sphere"].includes(o.type);
  const accents = ["key","water","medkit"];
  const pieces = level.objects.filter(o => isBlock(o) && !accents.includes(o.greenhouse));
  const swatch = part("gallery").color;
  assert.match(swatch, /^#([0-9a-f]{2})\1\1$/i);
  for (const o of [...pieces, ...createDefaultLevel().objects.filter(isBlock),
    ...CONTENT_ITEMS.map(item => item.make()).filter(isBlock)]) {
    assert.equal(o.gridTexture,true,o.name);
    assert.equal(o.color,swatch,o.name);
  }
  for (const role of accents) assert.equal(part(role).gridTexture,false);
  // The old coloured cladding covered the actual grid even after a material change.
  for (const editor of [true,false]) {
    const wall = part("wall"), { geometry } = trim(wall,editor);
    const positions = geometry.getAttribute("position");
    for (let i=0; i<positions.count; i++) {
      const height = Math.abs(positions.getY(i));
      assert.ok(height>wall.scale[1]/2-.15);
      assert.ok(Math.abs(height-wall.scale[1]/2)>.005, "avoid coplanar caps");
    }
    geometry.dispose();
  }
  const old = structuredClone(level);
  old.greenhouseRevision = 4;
  const restore = (object,color) => Object.assign(object,{ color, gridTexture:false });
  const find = role => old.objects.find(o => o.greenhouse===role);
  restore(find("vault"),"#4c5957");
  restore(find("gallery"),"#608fac");
  restore(find("wall"),"#294349");
  restore(find("crate"),"#b03035");
  const [roomLight,hallLight] = old.objects.filter(o=>o.type==="pointLight");
  roomLight.color="#ffc98a";
  hallLight.color="#ffaaaa";
  find("wall").position[1] += .25;
  old.objects.push({...find("wall"),id:"custom-wall"});
  old.objects = old.objects.filter(o=>o.greenhouse!=="vent" && o.landmark!=="hull");
  const before = structuredClone(old), revised = migrateLevel(old);
  assert.deepEqual(old,before);
  const stock = [find("gallery"),find("wall"),find("vault")];
  assert.deepEqual(revised.objects,old.objects.map(o=>{
    if (o===roomLight) return level.objects.find(original=>original.id===o.id);
    return stock.includes(o) ? {...o,color:swatch,gridTexture:true} : o;
  }));
  assert.equal(revised.greenhouseRevision,level.greenhouseRevision);
  assert.deepEqual(migrateLevel(revised),revised);
}
console.log("PASS neutral blockout, clear wall faces, preserved pickups and revision 4 custom materials");
assert.deepEqual(level.spawn,deep(-53.78,10,1.3));
{
  const room = startRoom(part("cell"),level.objects);
  assert.deepEqual(room.origin,deep(-48,10));
  assert.equal(room.walls.length,6);
  assert.equal(room.replaced.size,9);
  assert.ok(!room.replaced.has(part("hatch")));
  assert.ok(!room.replaced.has(part("cell")));
  const start = doc => doc.objects.find(o=>o.type==="playerStart");
  assert.equal(start(level).rotation[1],-Math.PI/2);
  const saved = structuredClone(level);
  saved.greenhouseRevision = 5;
  start(saved).position = deep(-51.4,10);
  start(saved).rotation[1] = Math.PI/2;
  saved.spawn = deep(-51.4,10,1.3);
  const migrated = migrateLevel(saved);
  assert.deepEqual(start(migrated),start(level));
  assert.deepEqual(migrated.spawn,level.spawn);
  start(saved).position[0] += .6;
  assert.deepEqual(start(migrateLevel(saved)),start(saved));
  console.log("PASS mission starts facing window, working doorway, stock and edited revision 5 spawns");
}
for (const [id, x, y, w, d, h] of [
  ["lookout",11,10,14,12,0], ["depot",34,21,24,18,0], ["gallery",52,54,48,8,2],
  ["service",62,8,48,8,0], ["lift",76,24,8,8,-4], ["shortcut",55,24,18,4,0], ["exit",92,24,8,8,0],
]) {
  const o = part(id);
  assert.deepEqual(o.position, at(x,y,h-.22));
  assert.deepEqual(o.scale,[w,.44,d]);
}
assert.deepEqual(level.objects.filter(o=>o.type==="ramp").map(o=>o.scale),[[8,2,20],[8,2,12]]);
assert.equal(level.objects.filter(o=>o.greenhouse==="wall").length,28);
assert.deepEqual(gardenerRoute[1],at(72,56.5,2));
assert.deepEqual(level.objects.filter(o=>o.type==="enemy").map(o=>o.enemyKind),["guard","stalker","stalker","stalker","robot"]);

// Sample the deck, not the rails or props, at quarter-metre intervals.
function deck(x,y) {
  const [px,,pz] = at(x,y);
  return level.objects.find(o=>{
    if ((o.scale[1]!==.44 && o.type!=="ramp") || o.greenhouse==="lift") return false;
    return Math.abs(px-o.position[0])<=o.scale[0]/2 && Math.abs(pz-o.position[2])<=o.scale[2]/2;
  });
}
function path(points) {
  for (let i=1;i<points.length;i++) {
    const [x,y] = points[i-1], [u,v] = points[i];
    const n = Math.ceil(4*Math.hypot(x-u,y-v));
    for (let j=0;j<=n;j++) {
      const a = x+(u-x)*j/n, b = y+(v-y)*j/n;
      assert.ok(deck(a,b),"missing floor at "+a+","+b);
      for (const wall of level.objects.filter(o=>o.greenhouse==="wall")) {
        assert.ok(Math.abs(a-48-wall.position[0]) > wall.scale[0]/2+.4 ||
          Math.abs(36-b-wall.position[2]) > wall.scale[2]/2+.4,"blocked at "+a+","+b);
      }
    }
  }
}
path([[11,10],[12,14],[12,20],[32,20],[32,54],[72,54],[72,36],[79,36]]);
path([[32,20],[42,20],[42,8],[82,8],[82,30]]);
path([[66,24],[39,24]]);
assert.equal(deck(76,24),undefined);
assert.equal(deck(50,40),undefined);
console.log("PASS greenhouse template, service route, gallery, shortcut and shaft");

// The line returns to the plan's axes at the gate, 28 m north of the depot track.
const line = railway(), near = (a,b,e=1e-6) => assert.ok(Math.abs(a-b)<e, a+" != "+b);
const gate = line.at(GATE_AT);
near(gate.x,640); near(gate.z,-16); near(gate.dx,1); near(gate.dz,0);
assert.deepEqual(part("barrier").position, junction(0,0,.3));
near(line.nearest(gate.x,gate.z),GATE_AT,1e-4);
const end = line.at(line.length);
near(Math.atan2(-end.dz,end.dx),75*Math.PI/180);
assert.ok(line.length-GATE_AT > 250 && GATE_AT > 550);
for (let s=1; s<line.length; s+=1) {
  const a = line.at(s-1), b = line.at(s);
  near(Math.hypot(a.x-b.x,a.z-b.z),1,2e-3);
  near(Math.hypot(b.dx,b.dz),1);
  near(line.nearest(...line.beside(s, s%2 ? 4 : -4)),s);
}
near(line.beside(GATE_AT,3)[1],-19);
// Both doors of the hall lead to the dispatch office. Coordinates are metres from the gate.
const walk = points => path(points.map(([u,v]) => [688+u,52+v]));
walk([[-16,-2.5],[-16,-18.5],[-29.5,-18.5],[-29.5,-37.25],[-22,-37.25]]);
walk([[-16,-2.5],[-48,-8],[-48,-18],[-48,-40.5],[-29.5,-40.5],[-29.5,-37.25]]);
for (const o of level.objects.filter(o=>o.greenhouse==="raider")) {
  const [u,v] = [o.position[0]-640, -16-o.position[2]];
  assert.ok(u>-49.5 && u<-18.5 && v>-41.5 && v<-14.5 && !(u>-28.5 && v<-31.5), "raider outside the hall");
}
console.log("PASS line geometry, junction gate and both ways into the dispatch office");

const here=(x,y)=>new Vector3(...at(x,y,1.2));
// The scenarios below begin at the lookout, as a copy with the start marker moved there does.
const surface = {...level, objects: level.objects.map(o => o.type === "playerStart" ? {...o, position: at(11,10)} : o)};
const spot=(u,v)=>new Vector3(...junction(u,v,1.2));
// The original 82-object draft used the same IDs for the start and first two enemies
// as the next build did for three station floors. Recreate that exact collision.
const legacy = structuredClone(level);
delete legacy.greenhouseRevision;
legacy.objects = legacy.objects.filter(o => o.position[0] < 50 && o.type !== "landmark" && !o.id.startsWith("gh9-bunker"));
// The first release began at the lookout.
legacy.objects.find(o => o.type === "playerStart").position = at(11,10);
legacy.spawn = at(11,10,1.3);
assert.equal(legacy.objects.length,82);
legacy.objects.forEach((o, i) => { o.id = "gh9-" + i; });
legacy.objects[0].name = "Моя оглядова";
legacy.objects[0].position[1] += .07;
legacy.name = "Копія для порталу";
const before = structuredClone(legacy);
const upgraded = migrateLevel(legacy);
assert.deepEqual(legacy,before);
assert.ok(validWorld({ level: upgraded }));
assert.equal(upgraded.id,legacy.id);
assert.equal(upgraded.name,legacy.name);
assert.equal(upgraded.hero,legacy.hero);
assert.deepEqual(upgraded.objects.slice(0,82),legacy.objects);
assert.equal(new Set(upgraded.objects.map(o=>o.id)).size,level.objects.length);
assert.equal(upgraded.objects.length,level.objects.length);
assert.deepEqual(migrateLevel(upgraded),upgraded);
assert.equal(upgraded.objects.filter(o=>o.greenhouse==="raider").length,3);
assert.ok(upgraded.objects.filter(o=>o.type==="landmark").length>20);
const draft = structuredClone(level);
delete draft.greenhouseRevision;
draft.objects = draft.objects.filter(o=>o.type!=="landmark" && o.greenhouse!=="key");
draft.objects.find(o=>o.greenhouse==="lock").position[0] -= .25;
const repaired = migrateLevel(draft);
assert.equal(repaired.objects.length,level.objects.length);
assert.deepEqual(repaired.objects.slice(0,draft.objects.length),draft.objects);
assert.equal(repaired.objects.filter(o=>o.greenhouse==="key").length,1);
assert.ok(startGreenhouse(repaired));
const edited = {...upgraded,objects:upgraded.objects.filter(o=>o.greenhouse!=="barrier")};
assert.deepEqual(migrateLevel(edited), edited);
assert.equal(startGreenhouse(edited),undefined);
assert.equal(migrateLevel({...legacy,scenery:"arah"}).objects.length,82);
console.log("PASS legacy copy upgrades once, keeps the author's objects and respects subsequent deletions");

const initial = structuredClone(level);
for (const rate of [30,60,120]) {
  const r = startGreenhouse(rate === 60 ? upgraded : surface);
  const advance = (stage,p,seconds=14) => {
    let steps = 0;
    for(;steps<rate*seconds && r.stage!==stage;steps++) r.step(1/rate,p);
    assert.equal(r.stage,stage);
    return steps/rate;
  };
  const pump=here(79,34), panel=here(71,34), release=here(66,27), car=here(43,24), seat=here(34,24);
  for(const spot of [car,release,panel]) assert.equal(r.interact(spot),false);
  assert.equal(r.interact(here(27,24)),true);
  assert.equal(r.stage,"pump");
  assert.equal(r.interact(pump),true);
  assert.equal(r.interact(panel),false);
  advance("power",panel);
  assert.equal(r.drained,1);
  assert.equal(r.raised,0);
  assert.equal(r.interact(panel),true);
  assert.equal(r.interact(release),false);
  advance("release",release);
  assert.equal(r.raised,1);
  assert.equal(r.open,0);
  assert.equal(r.interact(here(63,26)),false);
  assert.equal(r.interact(release),true);
  assert.equal(r.interact(car),false);
  advance("cart",car);
  assert.equal(r.open,1);
  assert.equal(r.interact(car),true);
  advance("travel",seat);
  assert.ok(r.riding);
  advance("load",seat);
  assert.equal(r.cartX,r.loadX);
  assert.equal(r.cargoHeight,.68);
  advance("exit",seat);
  assert.ok(r.laden);
  assert.deepEqual(r.parts.exitRail.position,at(96,24,.07));
  advance("ride",seat);
  near(r.pose.x,part("exit").position[0]+4,.6);
  assert.equal(r.checkpoint,undefined);
  const ride = advance("key",seat,120);
  assert.ok(ride>55 && ride<95, "ride of "+ride+" s");
  near(r.pose.x,626); near(r.pose.z,-16); near(r.pose.dx,1);
  assert.equal(r.speed,0);
  assert.ok(!r.riding);
  near(r.checkpoint[0],624); near(r.checkpoint[2],-13.4);
  // On foot: the lock wants the key, the log and the medkit are optional.
  const lock=spot(-3.6,-4.6), key=spot(-20.5,-38.2), back=new Vector3(r.pose.x-1,1.2,r.pose.z+2.2);
  assert.equal(r.interact(back),false);
  assert.equal(r.hud(lock).action,"Оглянути замок");
  assert.equal(r.interact(lock),true);
  assert.equal(r.stage,"key");
  assert.equal(r.interact(spot(-26.6,-39.6)),true);
  assert.equal(r.interact(spot(-19.2,-34.4),false),true);
  assert.equal(r.healed,false);
  assert.equal(r.interact(spot(-19.2,-34.4)),true);
  assert.ok(r.healed && !r.hasKey);
  assert.equal(r.interact(spot(-19.2,-34.4)),false);
  assert.equal(r.interact(key),true);
  assert.ok(r.hasKey);
  assert.equal(r.interact(back),false);
  assert.equal(r.interact(lock),true);
  r.step(3.5,lock);
  near(r.unlocked,.5);
  assert.equal(r.stage,"parting");
  assert.equal(r.interact(back),false);
  advance("return",lock);
  assert.equal(r.unlocked,1);
  // E also works from the front. Approach around the crate instead of walking through it.
  const pilot = new Vector3(r.pose.x + 4.5, 1.2, r.pose.z);
  assert.equal(r.interact(pilot),true);
  const drive = greenhouseDrive(r,()=>null);
  for (let i=0;i<6*rate && r.stage==="reboard";i++) {
    const {vx,vz} = drive(pilot,0,true,1/rate);
    pilot.x += vx/rate;
    pilot.z += vz/rate;
    assert.ok(Math.abs(pilot.x-r.pose.x-.9)>2.3 || Math.abs(pilot.z-r.pose.z)>2.3);
    r.step(1/rate,pilot);
  }
  assert.equal(r.stage,"onward");
  const onward = advance("done",seat,80);
  assert.ok(onward>25 && onward<50, "second ride of "+onward+" s");
  assert.equal(r.distance,r.route.length);
  near(r.pose.x,end.x); near(r.pose.z,end.z);
  assert.equal(r.hud(seat).title,"Перегін відкрито");
  assert.deepEqual(level,initial);
}
assert.equal(startGreenhouse(surface).stage,"pump");
assert.equal(startGreenhouse(level).stage,"wake");
assert.equal(startGreenhouse({...level,objects:level.objects.filter(o=>o.greenhouse!=="lift")}),undefined);
console.log("PASS interlocks, pump, lift, loading, the ride, key, lock, gate and the second ride at 30/60/120 Hz");

for (const hz of [30,60,120]) {
  const r = startGreenhouse(surface);
  r.laden = true;
  r.stage = "ride";
  r.distance = 50;
  r.speed = 10;
  const drive = greenhouseDrive(r,()=>null);
  let p = aboard(r.pose,-6.7,.85,1.12);
  assert.equal(drive(p,0,true,1/hz),null,"the controller owns the open deck");
  assert.ok(!r.canJumpOff,"safe over the lake");
  const dt = 1/hz;
  let peak = 0, damage = 0, flank = false, rear = false, ahead = false;
  for(let i=0;i<hz*75&&r.stage==="ride";i++){
    const before = r.pose;
    r.step(dt,p);
    p = rideDeck(before,r.pose,p,false);
    const local = relative(p,r.pose);
    near(local.along,-6.7,1e-5); near(local.side,.85,1e-5);
    r.pursuit.step(r,p,dt,(_,d)=>damage+=d);
    const runners = r.pursuit.pack.filter(e=>e.alive);
    if (r.distance<FIRST_WAVE) assert.equal(runners.length,0);
    if (r.distance>155 && r.distance<510) {
      assert.ok(r.canJumpOff);
      flank ||= runners.some(e=>e.side>4)&&runners.some(e=>e.side< -4);
      rear ||= runners.filter(e=>e.s<r.distance-10).length>=18;
      ahead ||= runners.some(e=>e.s>r.distance+20);
    }
    peak=Math.max(peak,runners.length);
  }
  assert.ok(peak >= 60 && peak <= PACK_LIMIT && r.pursuit.spawned > 180);
  assert.ok(rear && flank && ahead);
  assert.ok(damage>0 && damage<100);
  assert.equal(r.stage,"key");
  assert.equal(r.pursuit.pack.some(r=>r.active),false);
}
console.log("PASS deck on bends, both flanks, pursuit and station cleanup at 30/60/120 Hz");
// Rapier stores translations at single precision. A vertical jump beside the
// rail must not release the passenger when a bend rounds a coordinate outward.
for (const hz of [30,60,120]) {
  for (const [along, side] of [[-5,-2],[-5,2],[-10,0]]) {
    let pose = line.at(245);
    let p = rideDeck(pose,pose,aboard(pose,along,side,1.12),false);
    const start = relative(p,pose);
    for (let frame=1;frame<=.7*hz;frame++) {
      const t = frame/hz, next = line.at(245+10*t);
      p = rideDeck(pose,next,{x:Math.fround(p.x),z:Math.fround(p.z),y:1.12+14.7*t*(.7-t)},true);
      assert.ok(p,"jumping straight up on a bend must keep the pilot aboard");
      pose = next;
    }
    const end = relative(p,pose);
    near(end.along,start.along,.002);
    near(end.side,start.side,.002);
    // A walking-speed jump must still cross the rail in small physics steps.
    for (let frame=1;frame<=.4*hz && p;frame++) {
      const local = relative(p,pose), next = line.at(252+10*frame/hz);
      p = rideDeck(pose,next,aboard(pose,local.along-(side ? 0 : 1.35/hz),
        local.side+Math.sign(side)*1.35/hz,2),true);
      pose = next;
    }
    assert.equal(p,undefined,"moving out over the rail must release the passenger");
  }
}
console.log("PASS vertical and outward jumps at the side and rear rails at 30/60/120 Hz");
{
  const run = startGreenhouse(surface);
  run.stage = "ride"; run.laden = true; run.distance = 245; run.speed = 10;
  const before = run.pose, after = run.route.at(run.distance+1/6);
  for(const [x,z] of [[-5,-1.65],[-5,1.65],[-9,0]]){
    const edge = aboard(before,x,z,1.8);
    assert.ok(rideDeck(before,after,edge,false),"walking cannot drop the player");
    assert.equal(rideDeck(before,after,edge,true),undefined,"the jump releases the passenger");
  }
  run.onFoot = true;
  const p = aboard(before,-5,0,.89);
  assert.ok(!run.riding && run.hud(p).onFoot);
  let damage = 0;
  for (let i=0;i<60*50;i++) {
    run.step(1/60,p);
    if (i<60*15) run.pursuit.step(run,p,1/60,(_,d)=>damage+=d);
  }
  assert.ok(damage>=100,"the pack can kill a stranded pilot");
  const runner=run.pursuit.pack.find(r=>r.alive);
  assert.equal(runner.wound(20),true);
  assert.equal(runner.wound(20),undefined,"one kill per target");
  assert.equal(run.stage,"ride");
  assert.equal(run.remaining,0);
  assert.equal(run.secured,0);
  assert.equal(run.checkpoint,undefined);
  assert.ok(run.hud(p).distance>300,"remaining distance follows the player");
  const entry = aboard(run.route.at(run.entrance+3),0,0,.89);
  run.step(1/60,entry);
  assert.ok(run.secured>0 && run.secured<.05,"a waiting car must not snap the grille shut");
  assert.equal(run.stage,"ride");
  assert.equal(run.hud(entry).distance,0);
  const outside = aboard(run.route.at(run.entrance-.3),0,0,2.4);
  run.step(.25,entry);
  run.step(1/60,outside);
  assert.equal(run.secured,0,"turning back over the rising bars cannot strand the pilot outside");
  assert.equal(run.checkpoint,undefined);
  for(let i=0;i<45;i++) {
    run.step(1/60,entry);
    run.pursuit.step(run,entry,1/60,()=>assert.fail("a blow crossed the station entrance"));
  }
  assert.ok(!run.onFoot && run.checkpoint);
  assert.equal(run.stage,"key");
  assert.equal(run.secured,1);
  assert.ok(run.pursuit.pack.every(r=>!r.active));
}
console.log("PASS vault, pursuit on foot, waiting car and safe entry");

// The same chase has to be survivable at a sustained sprint. In particular
// the crowd cannot push a swiping runner along behind the pilot.
for (const hz of [30,60,120]) {
  const run=startGreenhouse(level), dt=1/hz;
  run.stage="ride"; run.laden=true; run.distance=245; run.speed=10; run.onFoot=true;
  const speed=.954*GREENHOUSE_SPRINT.pilot;
  let damage=0;
  for (let i=0;i<hz*90 && run.stage==="ride";i++) {
    const s=Math.min(run.entrance+2,240+i*dt*speed);
    const p=aboard(run.route.at(s),0,0,obriiPilotRig.centre);
    run.step(dt,p);
    run.pursuit.step(run,p,dt,(_,d)=>damage+=d);
  }
  assert.equal(run.stage,"key");
  assert.ok(damage<100,"sprinting to the station took "+damage+" damage at "+hz+" Hz");
}
console.log("PASS escape on foot at the pilot's sprint speed at 30/60/120 Hz");

await RAPIER.init();
{
  const loader = new GLTFLoader();
  loader.register(() => ({ name:"PackTest", loadTexture:async () => null }));
  const bytes = readFileSync("public"+STALKER_URL);
  const { scene, animations } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),"");
  const world=new RAPIER.World({x:0,y:-9.81,z:0});
  world.createCollider(RAPIER.ColliderDesc.cuboid(50,.1,50).setTranslation(0,-.1,0).setCollisionGroups(SCENERY_GROUPS));
  const rises = RISE_URLS.map(url => {
    const b = readFileSync("public"+decodeURI(url));
    return new FBXLoader().parse(b.buffer.slice(b.byteOffset,b.byteOffset+b.length),"");
  });
  const baking = performance.now();
  const mesh = packMesh(scene,animations,{world,rapier:RAPIER},rises);
  if (process.env.LOG) console.log("bake ms",performance.now()-baking);
  { // A boot throws a runner of the pack: it flies back, lies down and gets up elsewhere.
    const r = new Runner(), points = Array.from({length:8},()=>new Vector3());
    Object.assign(r,{active:true,hp:20,size:.8,ground:0,yaw:.4,age:2,swing:.2,gait:1});
    const dir = new Vector3(-Math.sin(.4),0,-Math.cos(.4));
    assert.ok(r.shove(dir));
    assert.ok(!r.shove(dir) && !r.swing);
    let low = 9, high = 0, fast = 0, seconds = 0, before;
    while (r.shoveTime && seconds<6) {
      r.position.addScaledVector(r.shoveDirection,r.pushDistance(1/60));
      seconds += 1/60;
      if (!r.thrownFor) break;
      mesh.firePoints(r,points);
      const top = Math.max(...points.map(p=>p.y));
      low = Math.min(low,top); if (seconds<.5) high = Math.max(high,Math.min(...points.map(p=>p.y)));
      if (before && seconds>.12) fast = Math.max(fast,...points.map((p,i)=>p.distanceTo(before[i])*60));
      before = points.map(p=>p.clone());
      assert.ok(points.every(p=>Number.isFinite(p.x) && p.y>-.06));
    }
    const moved = r.position.dot(dir);
    if (process.env.LOG) console.log("thrown",JSON.stringify({moved,low,high,fast,seconds,yaw:r.yaw,times:thrown.times.map(t=>+t.toFixed(2)),low2:thrown.low}));
    assert.ok(moved>1.7 && moved<5 && low<.6 && seconds>2 && seconds<4.5);
    assert.ok(high>.2,"off the floor");
    assert.ok(fast<14,"no jump between the poses "+fast);
    assert.ok(!r.thrownFor && r.targetable);
    mesh.firePoints(r,points);
    assert.ok(Math.max(...points.map((p,i)=>p.distanceTo(before[i])))<.45,"stands up into its idle pose");
  }
  for (const side of ["back","front"]) { // Rounds rock a body, and the last one lets it fall in its own time.
    const cam = new PerspectiveCamera(75,1.5,.1,100), r = new Runner(), points = Array.from({length:8},()=>new Vector3());
    Object.assign(r,{active:true,hp:30,size:.8,ground:0,yaw:0,age:2,id:3});
    r.position.set(0,0,-6);
    const dir = new Vector3(0,0,side==="back" ? -1 : 1), chest = r.position.clone().setY(1.1);
    const batch = mesh.group.children[0], pose = () => batch.geometry.attributes.poseA.getX(0), take = poses[side==="back" ? "death" : "dying"];
    for (let i=0;i<30;i++) { if (i%6===0 && i<18) r.wound(5,dir,chest); r.stagger(1/60); r.impact.step(1/60); }
    assert.ok(r.reeling && r.reelWeight===1 && r.fallSide===side && r.reel<=FALLS[side].stand);
    mesh.draw(cam,[r]);
    assert.ok(pose()>=take.first && pose()<take.first+take.count,"staggers through the recording");
    const calm = Object.assign(new Runner(),{active:true,hp:30,size:.8,ground:0});
    calm.wound(5,dir,calm.position,true);
    assert.ok(!calm.reeling,"a blade has its own reaction");
    r.wound(99,dir,chest);
    const from = r.reel, onFire = mesh.fell(r,dir,chest);
    assert.ok(onFire && !r.alive);
    let floor = 0, time = 0, low = 9, before;
    const blood = { rupture:() => floor++, landing() {} };
    while (!floor && time<4) {
      mesh.draw(cam,[r]);
      assert.equal(batch.geometry.instanceCount,1,"the falling body stays whole");
      assert.ok(onFire(points));
      if (before) assert.ok(points.every((q,i)=>q.distanceTo(before[i])<.4),"one continuous fall");
      before = points.map(q=>q.clone());
      low = Math.max(...points.map(q=>q.y));
      mesh.step(1/60,blood); time += 1/60;
    }
    near(time,(FALLS[side].land-from)/1.2,.04);
    assert.ok(low<.75,"flat on the floor at "+low);
    mesh.draw(cam,[r]);
    assert.equal(batch.geometry.instanceCount,0,"nothing intact is left");
    assert.ok(onFire(points),"the embers move on to the pieces");
    mesh.clear();
    // A wall right behind it leaves no room to lie down.
    const wall = world.createCollider(RAPIER.ColliderDesc.cuboid(2,2,.1).setTranslation(0,1,-6+dir.z*.9).setCollisionGroups(SCENERY_GROUPS));
    world.step();
    r.hp = 1;
    assert.equal(mesh.fell(r,dir,chest),undefined);
    world.removeCollider(wall,false);
    world.step();
    r.hp = 1; r.air = 1;
    assert.equal(mesh.fell(r,dir,chest),undefined,"one in the air breaks at once");
  }
  const camera = new PerspectiveCamera(75,1.5,.1,100);
  const pack = startGreenhouse(surface).pursuit.pack;
  for(let i=0;i<pack.length;i++){
    const r=pack[i];
    r.active = !i;
    r.hp = 20;
    r.age = 2;
    r.position.set(i%9-4,0,-9-Math.floor(i/9));
  }
  // Six dozen runners can reach the same pose after its first small draw.
  mesh.draw(camera,pack);
  const batch = mesh.group.children[0];
  assert.equal(batch.geometry.instanceCount,1);
  assert.equal(batch.count,PACK_BODIES);
  pack.forEach(r=>r.active=true);
  mesh.draw(camera,pack);
  assert.equal(batch.geometry.instanceCount,PACK_LIMIT);
  const matrix = new Matrix4();
  batch.getMatrixAt(PACK_LIMIT-1,matrix);
  assert.ok(new Vector3().setFromMatrixPosition(matrix).equals(pack.at(-1).position));
  assert.ok(batch.geometry.getAttribute("position").array.every(Number.isFinite));
  pack.forEach(r=>r.active=false);
  const pilot = new Vector3(0,.9,-5);
  for (const [i,z] of [-3,-6.5].entries()) {
    pack[i].active=true;
    pack[i].position.set(0,0,z);
  }
  mesh.draw(camera,pack,pilot);
  assert.equal(batch.geometry.instanceCount,1);
  batch.getMatrixAt(0,matrix);
  assert.equal(matrix.elements[14],-6.5);
  const faded = mesh.group.children.find(o=>o.visible && o.material.transparent && o.instanceColor);
  faded.getMatrixAt(0,matrix);
  assert.equal(matrix.elements[14],-3);
  // Sweep the boundary that used to jump straight from 15 to 100 percent.
  let previous = .15;
  for (let x=0;x<1.6;x+=.02) {
    pack[0].position.x=x;
    mesh.draw(camera,pack,pilot);
    assert.equal(batch.geometry.instanceCount+faded.geometry.instanceCount,2);
    const opacity = faded.visible ? faded.geometry.attributes.poseA.getW(0) : 1;
    assert.ok(opacity>=previous-1e-6 && opacity-previous<.04);
    previous=opacity;
  }
  near(previous,1);
  // A shuffle interpolates adjacent walking poses even when the phase
  // advances by less than one baked frame. No new mesh on a change of pose.
  const q=pack[0], pose=batch.geometry.attributes.poseA;
  q.gait=1;
  q.ground=0;
  for (let i=0;i<120;i++) {
    q.phase=i/120;
    mesh.draw(camera,pack);
    assert.equal(batch.geometry.instanceCount,2);
    const frame=q.phase*poses.walk.count;
    near(pose.getX(0)+pose.getZ(0),poses.walk.first+frame);
    assert.equal(pose.getY(0),poses.walk.first+(Math.floor(frame)+1)%poses.walk.count);
  }
  q.age=.01;
  q.passage=.2;
  q.gait=2;
  mesh.draw(camera,pack);
  batch.getMatrixAt(0,matrix);
  near(new Vector3().setFromMatrixScale(matrix).y,q.size);
  assert.ok(pose.getX(0)>=poses.crawl.first && pose.getY(0)>=poses.crawl.first);
  const {data,width,height,depth}=batch.material.atlas.image;
  assert.ok(data.every(v=>(v&0x7c00)!==0x7c00),"non-finite vertex in the pose atlas");
  q.feeding=1;
  q.passage=Infinity;
  mesh.draw(camera,pack);
  assert.ok(pose.getX(0)>=poses.feed.first && pose.getY(0)>=poses.feed.first);
  q.feeding=0;
  const opening=part("vent").scale[1];
  for(let layer=poses.crawl.first;layer<poses.crawl.first+poses.crawl.count;layer++) {
    let bottom=Infinity,top=-Infinity;
    for(let j=0;j<batch.geometry.attributes.position.count;j++) {
      const y=DataUtils.fromHalfFloat(data[2*width*height*layer+8*j+1]);
      bottom=Math.min(bottom,y);top=Math.max(top,y);
    }
    assert.ok(Math.abs(bottom)<.035 && top*.93<opening,"crawl clears the lintel and stays on the floor");
  }
  // The call stays planted at feeding height. A gallop has two brief
  // suspension phases and contacts the ground with both sets of limbs.
  for (const clip of [poses.call,poses.gallop]) {
    const contacts=[];
    for(let layer=clip.first;layer<clip.first+clip.count;layer++) {
      let low=Infinity,high=-Infinity;
      for(let j=0;j<batch.geometry.attributes.position.count;j++) {
        const y=DataUtils.fromHalfFloat(data[2*width*height*layer+8*j+1]);
        low=Math.min(low,y); high=Math.max(high,y);
      }
      assert.ok(low>-.06 && high<(clip===poses.call ? 1.25 : 1.65));
      contacts.push(low<.05);
    }
    if (clip===poses.call) assert.ok(contacts.every(Boolean));
    else assert.equal(contacts.filter((v,i)=>v && !contacts[(i+contacts.length-1)%contacts.length]).length,2);
  }
  assert.equal(depth,Math.ceil(Math.max(...Object.values(poses).map(clip=>clip.first+clip.count))/2),"two poses share a layer");
  assert.ok(depth<=256,"WebGPU has no more layers");
  // Baked bodies of the bite and the leap keep near the floor: the runner itself carries the flight.
  for (const clip of [poses.bite,poses.leap]) for (let layer=clip.first;layer<clip.first+clip.count;layer++) {
    let bottom=Infinity;
    for(let j=0;j<batch.geometry.attributes.position.count;j++) bottom=Math.min(bottom,DataUtils.fromHalfFloat(data[2*width*height*layer+8*j+1]));
    const air=clip===poses.leap ? Math.min(1,Math.max(0,((layer-clip.first)/(clip.count-1)*ATTACKS.leap.end-LEAP.take)/(LEAP.land-LEAP.take))) : 0;
    const rise=bottom+4*air*(1-air)*LEAP.lift;
    // The recorded bite steps into its prey, and a toe dips for a frame.
    assert.ok(rise>(clip===poses.bite ? -.14 : -.06) && rise<(air ? 1.2 : .12),"attack layer "+layer+" at "+rise);
  }
  const {impact,tunnel} = batch.geometry.attributes;
  q.passage = Infinity;
  q.yaw = 0;
  function hit(x,y) {
    q.impact.reset();
    q.hp = 20;
    q.swing = .29;
    assert.equal(q.wound(10,new Vector3(0,0,-1),q.position.clone().add(new Vector3(x,y,.2))),false);
    assert.equal(q.swing,0);
    q.impact.step(.08);
    mesh.draw(camera,pack);
    batch.getMatrixAt(0,matrix);
    near(matrix.elements[5],q.size);
    return {pitch:impact.getX(0), twist:impact.getY(0), load:impact.getW(0), nod:tunnel.getZ(0)};
  }
  const left=hit(.36,1.6),right=hit(-.36,1.6),leg=hit(0,.5),head=hit(0,2.1);
  assert.ok(left.twist>.2 && right.twist<-.2 && left.pitch<-.2);
  assert.ok(leg.load>2*head.load && head.nod<-.25 && left.nod>0);
  const first = q.impact.chest.clone();
  const direction = new Vector3(1,0,0);
  const point = q.position.clone().add(new Vector3(.15,1.1,.15));
  assert.equal(q.wound(10,direction,point),true);
  assert.ok(first.equals(q.impact.chest),"the killing shot preserves the current pose");
  const anchors=Array.from({length:8},()=>new Vector3());
  mesh.firePoints(q,anchors);
  assert.ok(anchors.every(p=>Number.isFinite(p.length()) && p.distanceTo(q.position)<3));
  assert.ok(anchors[3].y>anchors[6].y && anchors[1].distanceTo(anchors[2])>.2);
  const fragmentsOnFire=mesh.shatter(q,direction,point,10);
  assert.ok(fragmentsOnFire(anchors));
  const initialHead=anchors[3].clone();
  mesh.draw(camera,pack);
  assert.equal(batch.geometry.instanceCount,1,"no intact body under the pieces");
  const fragments=mesh.group.getObjectByName("Greenhouse · fragments").children;
  const pieces=fragments.length;
  assert.ok(pieces>=9 && pieces<=12);
  const faces=g=>{
    const all=[];
    for (let j=0;j<g.index.count;j+=3) all.push(g.index.getX(j)+"/"+g.index.getX(j+1)+"/"+g.index.getX(j+2));
    return all;
  };
  assert.deepEqual(fragments.flatMap(m=>faces(m.geometry)).sort(),faces(batch.geometry).sort());
  for (const m of fragments) {
    assert.equal(m.geometry.instanceCount,1);
    assert.equal(m.material.atlas,batch.material.atlas);
    near(m.geometry.attributes.impact.getX(0),first.x);
    m.getMatrixAt(0,matrix);
    assert.ok(new Vector3().setFromMatrixPosition(matrix).distanceTo(q.position)<1e-5);
    near(matrix.elements[5],q.size);
  }
  const bodies=()=>{const live=[]; world.forEachRigidBody(body=>live.push(body)); return live;};
  const before=bodies().map(b=>new Vector3().copy(b.translation()));
  assert.equal(before.length,pieces);
  assert.ok(bodies().every(b=>b.angvel().x!==0 && b.linvel().y>0));
  assert.ok(bodies().reduce((n,b)=>n+b.linvel().x,0)>pieces*1.5,"momentum follows the shot");
  for(let i=0;i<24;i++){ world.step(); mesh.step(1/60); }
  mesh.draw(camera,pack);
  const displacements=bodies().map((b,i)=>new Vector3().copy(b.translation()).sub(before[i]));
  assert.ok(fragmentsOnFire(anchors) && anchors[3].distanceTo(initialHead)>.2);
  assert.ok(displacements.some(d=>d.distanceTo(displacements[0])>1.2),"independent flight");
  const deposits=[];
  const blood={landing(at,radius){ deposits.push([at.clone(),radius]); return true; }};
  for (let i=0;i<180;i++){ world.step(); mesh.step(1/60,blood); }
  assert.equal(deposits.length,pieces,"each settled part leaves one wet mark");
  assert.ok(bodies().every(b=>b.translation().y>0 && b.translation().y<.9),"the floor catches the pieces");
  // Reuse the same slot while its previous pieces are still settling.
  q.id++;
  q.hp=10;
  q.passage=.35;
  q.impact.reset();
  q.wound(115,direction,point);
  mesh.shatter(q,direction,point,115);
  mesh.step(1.2);
  assert.equal(fragmentsOnFire(anchors),false);
  mesh.draw(camera,pack);
  assert.equal(bodies().length,pieces);
  assert.equal(fragments[0].geometry.instanceCount,2,"a second kill preserves settled remains");
  assert.ok(fragments[0].geometry.attributes.poseA.getX(1)>=poses.crawl.first,"a killed crawler stays low");
  fragments[0].getMatrixAt(0,matrix);
  const final=matrix.clone();
  assert.ok(new Vector3().setFromMatrixScale(final).x>.5);
  for(let i=0;i<330;i++){world.step();mesh.step(1/60);}
  mesh.draw(camera,pack);
  fragments[0].getMatrixAt(0,matrix);
  assert.ok(matrix.equals(final),"retiring physics never shrinks or moves settled parts");
  assert.equal(bodies().length,0);
  const archive=mesh.group.getObjectByName("Greenhouse · settled remains");
  for(let i=0;i<PACK_LIMIT;i++) { q.id++; mesh.shatter(q,direction,point,15); }
  mesh.draw(camera,pack);
  assert.equal(bodies().length,pieces*PACK_LIMIT,"the whole pack can fly before compaction");
  assert.ok(fragments[0].geometry.instanceCount<=fragments[0].count);
  assert.ok(archive.children[0].geometry.instanceCount>=pieces,"older remains still have visible geometry");
  for(let i=0;i<354;i++){world.step();mesh.step(1/60);}
  mesh.step(600);
  mesh.draw(camera,pack);
  assert.equal(bodies().length,0);
  assert.ok(fragments.every(m=>m.geometry.instanceCount===50 && m.visible));
  assert.ok(archive.children[0].geometry.instanceCount>=pieces);
  mesh.clear();
  mesh.draw(camera,pack);
  assert.equal(archive.children.length,0);
  assert.ok(fragments.every(m=>m.geometry.instanceCount===0 && !m.visible));
  mesh.shatter(q,direction,point,15);
  mesh.dispose();
  assert.equal(bodies().length,0);
  world.free();
  console.log("PASS directional hits, exact skin partition, independent bullet and blast fragments, floor and cleanup");
}
console.log("PASS crowd capacity, camera fade, interpolated walk and full-size crawl under the lintel");

const rushTime = (RUSH_COUNT-1)*RUSH_INTERVAL;
const spawnAt = i => Math.min(i,RUSH_COUNT-1)*RUSH_INTERVAL + Math.max(0,i-RUSH_COUNT+1)*EXIT_INTERVAL;
const spawnCount = seconds => RUSH_COUNT-1+Math.ceil((seconds-CRY_LEAD-rushTime)/EXIT_INTERVAL);

// Nothing in the gorge may stand in the platform's path, reach into the
// hall or come up into the lagoon. Check faces as well as vertices.
{
  const a=new Vector3(), b=new Vector3(), c=new Vector3(), hit=new Vector3(), ray=new Ray(new Vector3(),new Vector3(0,1,0));
  const rock=weld([{geometry:pitFloor(),matrix:new Matrix4()},...CARVED.map(([kind,,p])=>({geometry:carved(kind),matrix:new Matrix4().makeTranslation(...p)}))]);
  for(const [name,shape] of [["gorge",rock],["open air",openAir()]]) {
    const p=shape.attributes.position, index=shape.index, count=index?.count ?? p.count;
    assert.ok(count>0 && count%3===0);
    for(let i=0;i<p.count;i++) {
      a.fromBufferAttribute(p,i);
      assert.ok(Number.isFinite(a.lengthSq()));
      assert.ok(a.y>=8 && a.y<69,`${name}: intrusion into hall or lagoon`);
    }
    for(let i=0;i<count;i+=3) {
      [a,b,c].forEach((v,k)=>v.fromBufferAttribute(p,index ? index.getX(i+k) : i+k));
      for(const x of [-3,0,3]) for(const z of [-3,0,3]) {
        ray.origin.set(x,0,z);
        assert.equal(ray.intersectTriangle(a,b,c,false,hit),null,`${name}: blocked lift shaft`);
      }
    }
    shape.dispose();
  }
  const stones=outcrops(), far=stones.filter(o=>Math.hypot(o.position[0],o.position[2])>NEAR);
  assert.ok(stones.every(o=>[...o.position,...o.rotation,...o.scale].every(Number.isFinite) && o.scale.every(v=>v>0)));
  // The far copies carry a sixth of the triangles: most of the rock must use them.
  assert.ok(far.length>stones.length/2);
  for(const [x,y,z] of HANGED) {
    assert.ok(Math.max(Math.abs(x),Math.abs(z))>5.4,"a body in the path of the car");
    assert.ok(y>10 && y<GORGE.roof && Math.abs(z)<GORGE.width);
  }
}
// Every piece of the gorge and every drum is an object of the level. A copy
// from before gains them once, by its own pillars, and keeps later deletions.
{
  const props=level.objects.filter(o=>isProp(o.landmark));
  assert.equal(props.length,HANGED.length+CARVED.length+3+outcrops().length+props.filter(o=>o.landmark==="barrel").length);
  assert.ok(props.filter(o=>o.landmark==="barrel").length>=16);
  assert.equal(new Set(level.objects.map(o=>o.id)).size,level.objects.length);
  const six=structuredClone(level);
  six.greenhouseRevision=6;
  six.objects=six.objects.filter(o=>!isProp(o.landmark));
  assert.deepEqual(migrateLevel(six).objects,level.objects);
  const moved=structuredClone(six);
  moved.objects.find(o=>o.greenhouse==="pillar").position[2]+=2;
  const drums=l=>l.objects.filter(o=>o.landmark==="barrel").map(o=>o.position.join());
  assert.notDeepEqual(drums(migrateLevel(moved)),drums(level));
  const bare=structuredClone(six);
  bare.objects=bare.objects.filter(o=>o.landmark!=="shaft");
  assert.ok(migrateLevel(bare).objects.every(o=>!isProp(o.landmark) || o.landmark==="barrel"),"no gorge around a deleted shaft");
  const cut={...level,objects:level.objects.filter(o=>o.id!=="gh9-hanged-3" && o.id!=="gh9-barrel-0")};
  assert.equal(migrateLevel(cut),cut);
  assert.ok(JSON.stringify(props).length<70000,"the save stays small");
}
console.log("PASS gorge and drums as level objects, upgrade of revision 6, deletions kept");
console.log("PASS open chasm, lift corners and sightlines");

// The bunker: door, hall, lift, and the hand-over to the greenhouse above.
{
  const find = name => level.objects.find(o => o.greenhouse === name);
  const cellFloor = level.objects.find(o => o.greenhouse === "cell" && o.scale[0] > 4), vault = find("vault");
  const pillars = level.objects.filter(o => o.greenhouse === "pillar");
  const vents = level.objects.filter(o => o.greenhouse === "vent").map(o => crawlway(o,vault));
  assert.equal(vents.length,2);
  assert.equal(vents[0].dz,-vents[1].dz);
  assert.equal(pillars.length,8);
  assert.equal(new Set(level.objects.map(o => o.id)).size, level.objects.length);
  const allowed = (x,z) => {
    const box = (o,g) => Math.abs(x-o.position[0]) <= o.scale[0]/2+g && Math.abs(z-o.position[2]) <= o.scale[2]/2+g;
    return (box(vault,-.5) || box(cellFloor,-.5) || (x > -107 && x < -93 && Math.abs(z-26) < 1.2)) && !pillars.some(o => box(o,.5));
  };
  for (const rate of [30,60,120]) {
    const r = startGreenhouse(level), dt = 1/rate, pack = r.pursuit.pack;
    assert.equal(r.stage,"wake");
    assert.ok(bunkerBlackout(r.stage));
    assert.equal(r.depth,72);
    assert.equal(pack.filter(q => q.alive).length,1);
    assert.equal(pack[0].feeding,1);
    assert.equal(r.horde.remaining,HALL_KILLS);
    const cell = new Vector3(...deep(-49.2,10,1.2));
    // Behind the shut door nothing notices the pilot.
    for (let i=0;i<rate*4;i++) { r.step(dt,cell); r.horde.step(cell,dt,r.stage !== "wake",() => assert.fail("struck through the door")); }
    assert.equal(r.doorOpen,0);
    assert.equal(hallPower(0,r.hallSeconds,r.lift,false),0);
    assert.equal(r.interact(new Vector3(...deep(-53,6,1.2))),false);
    assert.equal(r.hud(cell).action,"Відчинити двері");
    assert.equal(r.interact(cell),true);
    assert.equal(r.stage,"purge");
    for(let i=0;i<rate*5;i++) {
      r.step(dt,cell);
      assert.equal(r.horde.step(cell,dt,true,()=>assert.fail("quiet threshold")),undefined);
    }
    assert.equal(r.horde.alive,1);
    assert.equal(pack[0].feeding,1);
    const cry = r.horde.step(new Vector3(-92,-71,26),dt,true,()=>{});
    assert.equal(cry,undefined,"the feeder turns first");
    const calls=[];
    assert.ok(r.horde.calling);
    const startSeconds=r.hallSeconds;
    // Retreat after the cry and defend the doorway.
    let hits = 0, shots = 0, kills = 0, clock = 0, peak = 0, seconds = 0;
    for (; seconds < 240 && r.stage === "purge"; seconds += dt) {
      r.step(dt,cell);
      const cue=r.horde.step(cell,dt,true,() => ++hits);
      if (cue) calls.push(cue);
      if (seconds+dt<CRY_LEAD-1e-6) assert.equal(r.horde.alive,1);
      if ((clock -= dt) <= 0) {
        clock = .12;
        const near = pack.filter(q => q.alive).sort((a,b) => a.position.distanceToSquared(cell)-b.position.distanceToSquared(cell))[0];
        if (near && near.position.distanceTo(cell) < 24) { ++shots; if (near.wound(10)) ++kills; }
      }
      let live = 0;
      for (const q of pack) {
        if (!q.alive) continue;
        ++live;
        if (Number.isFinite(q.passage)) {
          assert.ok(vents.some(v => Math.hypot(q.position.x-v.x-v.dx*q.passage, q.position.z-v.z-v.dz*q.passage)<1e-6));
        } else {
          assert.ok(allowed(q.position.x,q.position.z), "runner left the floor at "+q.position.x+","+q.position.z);
        }
        near(q.position.y,-72+q.air);
        assert.ok(Math.hypot(q.position.x-cell.x,q.position.z-cell.z) > 1.1, "runner inside the pilot");
      }
      peak = Math.max(peak,live);
    }
    assert.deepEqual(calls.map(c=>c.kind),["caller","answer","answer"]);
    for(const [i,v] of vents.entries()) {
      near(calls[i+1].at.x,v.x);
      near(calls[i+1].at.z,v.z);
    }
    assert.equal(r.stage,"hoist");
    assert.equal(kills,HALL_KILLS);
    assert.equal(r.horde.alive,0,"nobody is left once the lift unlocks");
    assert.ok(Math.abs(r.hallSeconds-startSeconds-seconds)<dt,"power clock continues across the lift unlock");
    assert.ok(bunkerBlackout(r.stage));
    assert.equal(r.horde.remaining,0);
    assert.ok(peak >= 3 && peak <= 28 && shots >= 50, "peak "+peak+", shots "+shots);
    assert.equal(r.doorOpen,1);
    const { cage, hoist } = r.parts;
    assert.ok(isMover(r,hoist));
    assert.ok(hoist.position[2]>cage.position[2]);
    for (const axis of [0,2])
      assert.ok(Math.abs(hoist.position[axis]-cage.position[axis])+hoist.scale[axis]/2<cage.scale[axis]/2);
    near(hoist.position[1]-hoist.scale[1]/2,cage.position[1]+cage.scale[1]/2);
    for (const outside of [deep(-4.6,6.4,1.2),deep(-2.1,10,1.2),deep(1.5,6.9,1.2),deep(1.5,9,-.2),deep(1.5,9,3)]) {
      const p = new Vector3(...outside);
      assert.equal(r.hud(p).action,undefined);
      assert.equal(r.interact(p),false);
      assert.equal(r.stage,"hoist");
    }
    const deck = new Vector3(...deep(1,10,1.2));
    assert.equal(r.hud(deck).action,"Запустити ліфт");
    assert.equal(r.interact(deck),true);
    assert.equal(bunkerBlackout(r.stage),false,"cabin power returns at launch");
    assert.equal(r.interact(deck),false);
    let climb = 0, top = 0;
    for (; climb < 60 && r.stage === "ascent"; climb += dt) {
      const before = r.lift;
      r.step(dt,deck);
      assert.ok(r.lift >= before && r.lift-before <= 2.6*dt+1e-9);
      top = Math.max(top,r.liftSpeed);
    }
    assert.equal(r.stage,"pump");
    assert.equal(r.lift,72);
    assert.equal(bunkerBlackout(r.stage),false,"surface light restored");
    assert.ok(climb > 26 && climb < 40, "climb of "+climb+" s");
    assert.ok(Math.abs(top-2.6) < 1e-9);
    assert.deepEqual(r.surface,[-41,1.4,26]);
    assert.ok(pack.every(q => !q.active && q.ground === undefined));
    assert.ok(!r.packLive);
    assert.equal(r.interact(here(79,34)),true);
    assert.equal(r.stage,"drain");
  }
  // Standing in the open without firing is punished, and the crowd keeps its distance to aim.
  const r = startGreenhouse(level), open = new Vector3(...deep(-30,10,1.2));
  r.interact(new Vector3(...deep(-49.2,10,1.2)));
  let hits = 0, first = 0, top = 0, harm = 0;
  const kinds = new Set();
  for (let t=0; t<20; t+=1/60) {
    r.step(1/60,open);
    r.horde.step(open,1/60,true,(q,damage) => { assert.ok(damage>=3 && damage<=ATTACKS[q.attack].damage); kinds.add(q.attack); harm += damage; if (!hits++) first = t; });
    for (const q of r.horde.pack) if (q.alive && q.swing && q.attack==="leap") top = Math.max(top,q.air);
  }
  assert.deepEqual([...kinds].sort(),["bite","claw","leap"],"they claw, bite and leap");
  assert.ok(top > .6 && top < 1.1,"leap height "+top);
  assert.ok(hits >= 12 && hits <= 48 && first > 1, hits+" hits, first after "+first+" s");
  assert.ok(harm > 90 && harm < 330,"many blows at once hurt no faster: "+harm);
  assert.equal(r.horde.alive,SLEEPERS+spawnCount(20));
  assert.equal(r.stage,"purge");
  assert.match(r.hud(new Vector3(...deep(1,10,1.2))).note,/Ліфт заблоковано/);
  assert.equal(r.hud(open).left,HALL_KILLS);
}
console.log("PASS bunker door, hall horde, lift and hand-over at 30/60/120 Hz");

// Run past the pillars with each rig. A change of speed should change
// the time between footfalls, keeping each stance fixed on the ground.
for (const hz of [30,60,120]) for (const [walk, sprint, stride] of [
  [obriiPilotRig.runSpeed*obriiPilotRig.walkMultiplier, GREENHOUSE_SPRINT.pilot, obriiPilotRig.travel.Run],
  [GREENHOUSE_SPRINT.hub*.85, GREENHOUSE_SPRINT.hub, sampleHubConfig.runTravel],
]) {
  const dt=1/hz, run=startGreenhouse(level), hall=run.horde;
  const model=new Group(), p=model.position.set(-97,-70.8,26);
  const groundSpeed=trackGroundSpeed(), prev=new Map(), running=new Set();
  assert.equal(groundSpeed(model,dt,sprint),0);
  run.interact(p);
  const step=()=>{ run.step(dt,p); hall.step(p,dt,true,()=>{}); };
  for(let i=0;i<hz*1.6;i++) step();
  p.x=-84;
  assert.equal(groundSpeed(model,dt,sprint),0,"a teleport is not a stride");
  for(let i=0;i<hz*6;i++) {
    // Flat-ground speed after controller damping.
    const speed=.954*(i<hz*.6 ? walk : i<hz*2.6 ? sprint : 0);
    p.x+=speed*dt;
    const measured=groundSpeed(model,dt,sprint);
    near(measured,speed);
    if (speed>walk) assert.ok(measured*120/stride>195 && measured*120/stride<230);
    step();
    for (const q of hall.pack) if (q.alive) {
      const last=prev.get(q.id);
      if (last) {
        // Measure the horizontal stride separately from the leap's vertical arc.
        const v=Math.hypot(q.position.x-last.at.x,q.position.z-last.at.z)/dt;
        assert.ok(Math.abs(q.position.y-last.at.y)/dt <= 4*LEAP.lift/(LEAP.land-LEAP.take)+1e-5);
        assert.ok(v<(q.swing && q.attack==="leap" ? 11 : 9),"runner snapped around a pillar at "+v+" m/s");
        if (q.gait===2 && Math.abs(v-q.footSpeed)<1e-5) {
          if (q.gallop) {
            const travel=(1+q.gallopPhase-last.gallopPhase)%1*GALLOP_STRIDE*q.size;
            near(travel,v*dt);
          }
          // The incoming biped cycle starts on the planted hind foot.
          // Its old phase was invisible while the gallop had full weight.
          const from=last.gallop===1 && q.gallop<1 ? (1+last.gallopPhase-HIND_PLANT)%1 : last.phase;
          const steps=(1+q.phase-from)%1*120/dt;
          // The upright third has shorter strides and keeps the pace of its recording.
          // While one still drops from its gallop, the two cycles only cross-fade.
          if (!q.upright) assert.ok(v>6 && steps>155 && steps<185,"chase speed "+v+", steps/min "+steps);
          else if (!q.gallop) assert.ok(v>3.2 && steps>140 && steps<200,"upright speed "+v+", steps/min "+steps);
          if (!q.gallop) running.add(q.id);
        }
      }
      prev.set(q.id,{at:q.position.clone(),phase:q.phase,gallop:q.gallop,gallopPhase:q.gallopPhase});
    }
  }
  assert.ok(running.size>=SLEEPERS,"the hall and reinforcements must reach a full sprint");
}
console.log("PASS sprint cadence, stopping and pursuit past pillars at 30/60/120 Hz");

// Crowd pressure must move several climbers while the floor keeps fighting.
for (const hz of [30,60,120]) {
  const h=startGreenhouse(level).horde, p=new Vector3(-91,-71,26);
  const styles=new Set(), strikes=new Set(), close=new Set(), rates=new Set(), crest=new Map();
  let simultaneous=0, groundedStrikes=0, tiers=0, passed=0, shot, landed=false;
  for (let i=0;i<hz*42;i++) {
    h.step(p,1/hz,true,r=>{
      const attack=ATTACKS[r.attack];
      assert.ok(r.swing<=attack.hit && r.swing+r.attackRate/hz>attack.hit);
      if (r.attack==="leap") return;
      close.add(r.id);
      rates.add(r.attackRate);
      strikes.add(r.attack==="claw" && r.overhead ? "overhead" : r.attack);
      if (h.pack.some(q=>q.alive && q.climb && q.air>1.15)) groundedStrikes++;
    });
    const mob=h.pack.filter(r=>r.alive);
    let high=0;
    for (const r of mob) {
      near(r.position.y,-72+r.air);
      if (r.gait===2 && !r.crouch) styles.add(r.strideStyle);
      if (!r.climb) {
        if (!r.feeding && !Number.isFinite(r.passage)) assert.equal(r.crouch,r.gallop);
        if (!r.air && crest.has(r)) {
          const start=crest.get(r);
          if (Math.hypot(r.position.x-start.x,r.position.z-start.z)>.9) passed++;
          crest.delete(r);
        }
        continue;
      }
      assert.equal(r.swing,0);
      assert.ok(r.air<=2.75 && r.air>=0);
      assert.ok(r.climb>0 && r.climb<=1);
      if (r.air>1.15) {
        high++;
        if (!crest.has(r)) crest.set(r,r.position.clone());
        if (r.air>2.15 && mob.some(o=>o!==r && o.climb && o.air>1.1 && o.air<r.air &&
          Math.hypot(o.position.x-r.position.x,o.position.z-r.position.z)<1.4)) tiers++;
      }
    }
    if (high>=2) simultaneous++;
    if (!shot && high>=3) {
      shot=mob.find(q=>q.climb && q.air>1.3);
      if (shot) shot.wound(1);
    }
    if (shot && !shot.air && !shot.climb) landed=true;
  }
  // A retreat through the hatch should shed the crest at the lintel.
  for (let i=0;i<4*hz;i++) {
    p.x=Math.max(-101,p.x-7/hz);
    h.step(p,1/hz,true,()=>{});
    for (const q of h.pack) if (q.alive && q.climb) assert.ok(q.position.x>=-93.45);
  }
  assert.ok(!h.pack.some(q=>q.alive && q.climb));
  assert.ok(simultaneous>hz*3 && tiers>0 && passed>4,"moving layers over a crowded hall");
  assert.ok(groundedStrikes>=3,"grounded enemies keep attacking under the wave");
  assert.ok(landed,"shot climber returns to the floor");
  assert.equal(styles.size,3);
  assert.ok(close.size>=4 && rates.size>=4);
  assert.deepEqual([...strikes].sort(),["bite","claw","overhead"]);
}
console.log("PASS distinct strides, rotating attacks and moving multi-level horde at 30/60/120 Hz");

// A handful around the pilot swing together or climb each other. Nobody stands and watches.
for (const cap of [5,9]) {
  const h=startGreenhouse(level).horde, p=new Vector3(-80,-71,26), last=new Map(), waits=new Map();
  let near=0, still=0, high=0, longest=0;
  for (let i=0;i<60*(cap*1.3+22);i++) {
    if (h.pack.filter(q=>q.alive).length>=cap) h.delay=1;
    h.step(p,1/60,true,()=>{});
    for (const q of h.pack) if (q.alive) {
      const at=last.get(q.id), v=at ? 60*Math.hypot(q.position.x-at.x,q.position.z-at.z) : 9;
      last.set(q.id,q.position.clone());
      if (i<60*(cap*1.3+8) || q.position.distanceTo(p)>5) continue;
      const idle=!q.climb && !q.swing && v<.5, wait=idle ? (waits.get(q.id) ?? 0)+1/60 : 0;
      waits.set(q.id,wait); longest=Math.max(longest,wait);
      near++; if (idle) still++; if (q.climb && q.air>1) high++;
    }
  }
  assert.ok(still<near*.35 && longest<1.6 && high>60,`${cap} around: ${still/near} stand, longest ${longest}, ${high} on backs`);
}
{ // The jaws let go of a pilot who has stepped away, and hold one who stays.
  const bite=range=>{ const q=Object.assign(new Runner(),{active:true,hp:20,size:.8,ground:0}); q.begin("bite",1/60); let t=0;
    for (;q.swing && t<3;t+=1/60) { q.release(t<.3 ? 1.3 : range,1/60); if (q.swing) q.swing+=1/60; } return t; };
  assert.ok(bite(1.2)>1.5 && bite(3)<.6,"a bite of the air stops at once");
}
{ // Rounds throw a galloping or a leaping body as well.
  const dir=new Vector3(0,0,-1), q=()=>Object.assign(new Runner(),{active:true,hp:30,size:.8,ground:0,yaw:0});
  for (const change of [{gallop:1},{air:.7},{}]) { const z=Object.assign(q(),change); z.wound(10,dir,z.position); assert.ok(z.reeling); }
  const low=Object.assign(q(),{passage:.2}); low.wound(10,dir,low.position); assert.ok(!low.reeling,"not inside a crawlway");
}
console.log("PASS busy crowd, released bites and rounds at a run");

// Lure the hall into the cabin, then retreat back through the opening.
for (const hz of [30,60,120]) {
  const r=startGreenhouse(level), dt=1/hz, cabin=new Vector3(...deep(2.5,10,1.2));
  r.interact(new Vector3(...deep(-49.2,10,1.2)));
  assert.equal(r.interact(cabin),false);
  const mob=r.horde.pack.filter(q=>q.alive), inside=new Set(), back=new Set();
  for (const q of mob) q.wound(1);
  let hits=0;
  const step=p=>{
    r.step(dt,p);
    r.horde.step(p,dt,true,q=>{ if (q.position.x>-49.45) ++hits; });
    for (const q of mob) {
      const {x,y,z}=q.position;
      near(y,-72+q.air);
      if (x>-51.05) assert.equal(q.climb,0,"no climbing on the lift threshold");
      assert.ok(x<=-44.55);
      if (x>-51.05 && x<-49.45) assert.ok(Math.abs(z-26)<=1.951,"clipped through a jamb");
      if (x>-49.45) {
        assert.ok(Math.abs(z-26)<=2.451);
        assert.ok(Math.abs(x+46.5)>=.9749 || Math.abs(z-28.35)>=.9499,"entered the console");
        inside.add(q);
      }
      if (x<-51.05 && inside.has(q)) back.add(q);
    }
  };
  for (let i=0;i<15*hz;i++) step(cabin);
  assert.equal(inside.size,mob.length);
  assert.ok(hits>0);
  assert.equal(r.interact(cabin),false);
  const hall=new Vector3(...deep(-17,10,1.2));
  for (let i=0;i<8*hz;i++) step(hall);
  assert.equal(back.size,mob.length);
}
console.log("PASS chase in and out of the cabin, attacks inside and lift interlock at 30/60/120 Hz");

for (const hz of [30,60,120]) {
  const dt = 1/hz, p = new Vector3(...deep(-49,10,1.2));
  const run = startGreenhouse(level), hall = run.horde;
  const vents = hall.site.vents.map(o=>crawlway(o,hall.site.vault));
  const visits = new Map(), times = [];
  run.interact(p);
  p.x=-92;
  assert.equal(hall.step(p,dt,true,()=>{}),undefined);
  assert.ok(hall.calling);
  for(let i=1;i<CRY_LEAD*hz;i++) hall.step(p,dt,true,()=>{});
  assert.equal(hall.alive,1);
  for (let i=0;i<Math.round(spawnAt(46)*hz);i++) {
    run.step(dt,p);
    hall.step(p,dt,true,()=>{});
    assert.equal(hall.remaining,HALL_KILLS);
    for (const q of hall.pack.filter(q=>q.alive)) {
      const prev = visits.get(q.id);
      if (prev) assert.ok(prev.distanceTo(q.position) < dt*6.5, "teleport at the lip");
      if (!Number.isFinite(q.passage)) continue;
      const idx = vents.findIndex(v => Math.hypot(q.position.x-v.x-q.passage*v.dx,q.position.z-v.z-q.passage*v.dz)<1e-6);
      assert.ok(idx>=0);
      near(Math.cos(q.yaw),vents[idx].dz);
      assert.equal(q.swing,0);
      if (!prev) {
        assert.ok(q.passage < -1.5 && !q.targetable);
        assert.equal(q.wound(99),undefined);
        assert.equal(idx,times.length%2);
        times.push(i*dt);
      }
      if(q.passage>0) assert.ok(q.targetable);
      if(q.passage<=TUNNEL) assert.equal(q.crouch,1);
      visits.set(q.id,q.position.clone());
    }
    for (const q of hall.pack) if (!Number.isFinite(q.passage)) visits.delete(q.id);
  }
  assert.equal(times.length,46);
  assert.equal(hall.alive,SLEEPERS+46);
  times.forEach((t,i)=>near(t,spawnAt(i),dt+1e-6));
  assert.ok(visits.size>0,"another runner already entering");
}
{
  for(const hz of [30,60,120]) for(const shot of ["none","atDoor","turn","roar"]) {
    const h=startGreenhouse(level).horde, r=h.pack[0], id=r.id, origin=r.position.clone();
    const p=new Vector3(shot==="atDoor" ? -96 : -92,-71,26), cues=[];
    const dt=1/hz;
    if (shot==="atDoor") r.wound(99);
    for (let i=0;i<5*hz;i++) {
      if (shot==="turn" && i===Math.round(hz*.1)) r.wound(99);
      if (shot==="roar" && i===Math.round(hz*.48)) r.wound(99);
      const cue=h.step(p,dt,true,()=>{});
      if (cue) cues.push(cue);
      if (shot==="none" && i===Math.round(hz*.55)) {
        near(r.yaw,0);
        assert.ok(r.call && r.feeding && r.crouch===1 && !r.swing);
        near(origin.distanceTo(r.position),0);
      }
      if (shot==="none" && i===Math.round(hz*1.97)) {
        near(r.yaw,Math.atan2(p.x-origin.x,p.z-origin.z));
        assert.equal(r.gallop,1);
        assert.ok(origin.distanceTo(r.position)>2 && !r.feeding && !r.call);
      }
      if (shot==="none" && i===Math.round(hz*2.5)) {
        assert.ok(r.gallop>0 && r.gallop<1 && r.gait===2,"rise on the run");
      }
      if (shot==="none" && i===4*hz) {
        assert.equal(r.crouch,0);
        assert.equal(h.pack[1].gallop,1);
        assert.equal(h.pack[2].gallop,0);
        assert.ok(h.pack[1].gait===2 && h.pack[2].gait===2);
      }
      if (i<CRY_LEAD*hz) assert.ok(h.pack.every(q=>!q.alive || q.id===id));
    }
    assert.deepEqual(cues.map(c=>c.kind),shot==="atDoor" || shot==="turn"
      ? ["answer","answer"] : ["caller","answer","answer"]);
    assert.ok(cues.at(-1).second);
    assert.equal(h.alive,RUSH_COUNT+(shot==="none"?1:0));
    if(shot!=="none") assert.ok(r.id!==id && !r.call && !r.feeding,"fresh runner in the caller slot");
  }
  for (const shot of [false,true]) {
    const h=startGreenhouse(level).horde, feeder=h.pack[0];
    const at=feeder.position.clone(), p=at.clone();
    p.x-=shot ? 20 : 6.8;
    if(shot) feeder.wound(1);
    h.step(p,1/60,true,()=>{});
    assert.ok(feeder.feeding===1 && feeder.call>0);
    for(let i=0;i<108;i++) h.step(p,1/60,true,()=>{});
    assert.equal(feeder.feeding,0);
    assert.ok(feeder.position.distanceTo(p)<at.distanceTo(p),"feeder joins the pursuit");
  }
  const noVents = {...level,objects:level.objects.filter(o=>o.greenhouse!=="vent")};
  const r = startGreenhouse(noVents), p = new Vector3(...deep(-49,10,1.2));
  r.interact(p);
  assert.equal(r.horde.remaining,1);
  assert.equal(r.horde.step(new Vector3(-92,-71,26),1/60,true,()=>{}),undefined,"no orphan cry without a burrow");
  r.horde.pack.filter(q=>q.alive).forEach(q=>q.wound(99));
  r.horde.step(p,1/60,true,()=>{});
  r.step(1/60,p);
  assert.equal(r.stage,"hoist");
}
{
  // Stand where the first runner rises. Later arrivals must not shove it
  // through the pilot or cause a one-frame jump to the other side.
  const h = startGreenhouse(level).horde, p = new Vector3(-60,-70.8,13.7);
  h.pack.filter(q=>q.alive).slice(0,11).forEach(q=>q.wound(99));
  const last = new Map();
  let hits=0;
  for(let i=0;i<480;i++) {
    h.step(p,1/60,true,()=>++hits);
    for (const q of h.pack) if(q.alive) {
      const prev=last.get(q.id);
      if(prev) assert.ok(prev.distanceTo(q.position)<.2,"jump at a blocked opening");
      assert.ok(Math.hypot(q.position.x-p.x,q.position.z-p.z)>.65);
      last.set(q.id,q.position.clone());
    }
  }
  assert.ok(hits>0);
}
{
  const edited = structuredClone(level);
  const [one,two] = edited.objects.filter(o=>o.greenhouse==="vent");
  edited.objects=edited.objects.filter(o=>o!==two);
  one.position[0]-=4;
  one.rotation[1]=Math.PI;
  const h=startGreenhouse(edited).horde, p=new Vector3(...deep(-49,10,1.2));
  h.pack.filter(q=>q.alive).forEach(q=>q.wound(99));
  const seen = new Set();
  p.x=-92;
  for(let i=0;i<60*(42*EXIT_INTERVAL+CRY_LEAD);i++) {
    h.step(p,1/60,true,()=>{});
    for(const q of h.pack) if(q.alive && Number.isFinite(q.passage)) {
      assert.ok(q.crouch);
      near(q.position.x,one.position[0]);
      near(Math.cos(q.yaw),1);
      seen.add(q.id);
    }
  }
  assert.equal(seen.size,42);
}
console.log("PASS continuous timed exits, blocked and edited openings, and no spawns without vents");

{
  const run=startGreenhouse(level), hall=run.horde, p=new Vector3(...deep(-49,10,1.2));
  run.interact(p);
  p.x=-92;
  // Several minutes, well beyond the time it takes the last one to come out.
  const dt=1/30, exits=new Set();
  for(let frame=0;frame<30*245;frame++) {
    run.step(dt,p);
    hall.step(p,dt,true,()=>{});
    for(const q of hall.pack) {
      if (q.alive && Number.isFinite(q.passage)) exits.add(q.id);
      if (q.targetable && !q.crouch) q.wound(100);
    }
  }
  assert.equal(exits.size,HALL_KILLS-SLEEPERS);
  assert.equal(run.kills,HALL_KILLS);
  assert.equal(run.stage,"hoist");
  assert.equal(hall.alive,0);
  assert.equal(hall.remaining,0);
  assert.equal(run.hud(p).left,undefined);
  assert.equal(run.hud(p).kills,hall.kills);
}
{
  const run=startGreenhouse(level), hall=run.horde, p=new Vector3(...deep(-49,10,1.2)), dt=1/30;
  run.interact(p);
  p.x=-92;
  assert.equal(hall.pack.length,PACK_LIMIT);
  // Crowd saturation cannot make a living enemy disappear. After a kill,
  // one new occupant starts at the dark end of a tunnel without a catch-up burst.
  for(let i=0;i<30*110;i++) hall.step(p,dt,true,()=>{});
  assert.equal(hall.alive,PACK_LIMIT);
  const last=Math.max(...hall.pack.map(q=>q.id));
  for(let i=0;i<5;i++) hall.pack[i].wound(100);
  hall.step(p,dt,true,()=>{});
  assert.equal(hall.pack.filter(q=>q.id>last).length,1);
  assert.ok(hall.pack.find(q=>q.id>last).passage<-1.5);
  for(let i=0;i<30;i++) hall.step(p,dt,true,()=>{});
  assert.equal(hall.pack.filter(q=>q.id>last).length,1);
  // Even with some still about, the closed gate and the arrival let go of them.
  hall.kills=HALL_KILLS;
  run.step(dt,p);
  const deck=new Vector3(...deep(1,10,1.2));
  assert.ok(run.interact(deck));
  for(let frame=0;frame<30*35 && run.stage==="ascent";frame++) {
    run.step(dt,deck);
    if(run.stage!=="ascent") break;
    deck.y=-72+run.lift+1.2;
    hall.step(deck,dt,true,()=>assert.fail("attack through the shut gate"),run.lift);
    assert.ok(hall.pack.every(q=>q.id<=last+1));
  }
  assert.equal(run.stage,"pump");
  assert.ok(hall.pack.every(q=>!q.active));
}
console.log("PASS eighty in all, then a quiet hall, bounded occupancy, release and closed gate");

{
  const run=startGreenhouse(level), h=run.horde, deck=new Vector3(...deep(1,10,1.2));
  for(const r of h.pack) if (r.alive) r.wound(1);
  for(let i=0;i<900;i++) h.step(deck,1/60,true,()=>{});
  const aboard=new Set(h.pack.filter(r=>r.alive && r.position.x>=-50));
  assert.ok(aboard.size>0 && aboard.size<h.alive);
  let hits=0;
  for(let i=1;i<=180;i++) {
    const lift=i/35;
    deck.y=-72+lift+1.2;
    h.step(deck,1/60,true,r=>{ assert.ok(aboard.has(r)); hits++; },lift);
    for (const r of h.pack) if (r.alive) {
      near(r.position.y,aboard.has(r) ? -72+lift : -72);
      assert.equal(r.position.x>=-50,aboard.has(r));
    }
  }
  assert.ok(hits>0,"only pursuers already in the cabin can attack during ascent");
}
console.log("PASS lift carries the boarded infected and isolates the hall");

// A copy saved before the bunker gains it once. Its start and its deletions stay as the author left them.
{
  const strata = ["shaft","fossil","hull","crystals","roots"];
  const two = structuredClone(surface);
  two.greenhouseRevision = 2;
  two.objects = two.objects.filter(o => !o.id.startsWith("gh9-bunker") && !strata.includes(o.landmark) && o.landmark !== "wreck-3");
  const three = migrateLevel(two);
  assert.deepEqual(three.objects.slice(0,two.objects.length),two.objects);
  assert.ok(!three.objects.some(o => o.landmark === "wreck-3"));
  assert.equal(three.objects.length,level.objects.length-1);
  for (const name of strata) assert.equal(three.objects.filter(o => o.landmark === name).length,1);
  assert.equal(new Set(three.objects.map(o => o.id)).size,three.objects.length);
  assert.equal(startGreenhouse(three).stage,"pump");
  assert.equal(startGreenhouse(three).horde,undefined);
  const below = {...three, objects: three.objects.map(o => o.type === "playerStart" ? {...o, position: deep(-53,10)} : o)};
  assert.equal(startGreenhouse(below).stage,"wake");
  assert.deepEqual(migrateLevel(three),three);
  const cleared = {...three, objects: three.objects.filter(o => o.greenhouse !== "cage")};
  assert.deepEqual(migrateLevel(cleared),cleared);
  assert.equal(startGreenhouse({...below, objects: below.objects.filter(o => o.greenhouse !== "cage")}).stage,"pump");
}
console.log("PASS revision 2 copy gains the bunker, keeps its start and its deleted landmarks");

{
  const saved=structuredClone(level);
  saved.greenhouseRevision=3;
  saved.objects=saved.objects.filter(o=>o.landmark!=="hull" && o.greenhouse!=="vent");
  const old=saved.objects.find(o=>o.greenhouse==="hoist");
  old.position=deep(-3.7,6.4,.68);
  old.name="Мій пульт";
  const updated=migrateLevel(saved);
  assert.deepEqual(old.position,deep(-3.7,6.4,.68));
  assert.equal(updated.objects.length,saved.objects.length);
  assert.deepEqual(updated.objects.find(o=>o.id===old.id),{...old,position:part("hoist").position});
  assert.deepEqual(migrateLevel(updated),updated);
  old.position=deep(-5,5,.68);
  const custom=migrateLevel(saved);
  assert.deepEqual(custom.objects,saved.objects);
  const r=startGreenhouse(custom);
  assert.ok(isMover(r,old));
  assert.deepEqual(r.parts.hoist.position,part("hoist").position);
  old.position=deep(2,12,.68);
  assert.deepEqual(startGreenhouse(migrateLevel(saved)).parts.hoist.position,old.position);
}
console.log("PASS revision 3 console moves inside, keeping authored edits and deletions");

// The shaft and moving gate have physical walls with no corresponding solid mesh.
for (const hz of [30,60,120]) {
  const world=new RAPIER.World({x:0,y:0,z:0});
  const dt=1/hz, resolve=cameraClearance({world,rapier:RAPIER},SCENERY_QUERY);
  const {position:[x,,z],scale:[w,,d]}=part("cage");
  const focus=new Vector3(x,-70,z), target=new Vector3(), eye=new Vector3();
  const wall=(cx,cz,halfX,halfZ)=>RAPIER.ColliderDesc.cuboid(halfX,5,halfZ)
    .setTranslation(cx,-70,cz).setCollisionGroups(SCENERY_GROUPS);
  for (const sign of [-1,1]) world.createCollider(wall(x,z+sign*(d/2+.25),w/2,.25));
  world.createCollider(wall(x+w/2+.25,z,.25,d/2));
  // Neither passing enemies nor trigger volumes push the camera.
  world.createCollider(wall(x-1,z,.1,1).setCollisionGroups(ENEMY_BODY));
  world.createCollider(wall(x-2,z,.1,1).setSensor(true));
  world.step();
  function frame(yaw,shift=0,zoom=5) {
    const dir=new Vector3(-Math.sin(yaw),0,-Math.cos(yaw));
    target.copy(focus).addScaledVector(new Vector3(dir.z,0,-dir.x),shift);
    eye.copy(target).addScaledVector(dir,zoom);
    resolve(focus,target,eye,dt);
    assert.ok(eye.clone().sub(target).normalize().dot(dir)>.99999,"crosshair changed direction");
    return eye.distanceTo(target);
  }
  const forward=Math.PI/2;
  near(frame(forward),5);
  const bars=world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
  world.createCollider(wall(x-w/2-.12,z,.08,d/2),bars);
  world.step();
  const stopped=frame(forward);
  assert.ok(stopped>2.7 && stopped<2.9,"camera behind the closed gate");
  for (let i=0;i<3*hz;i++) {
    frame(i*2*Math.PI/hz,.6);
    assert.ok(Math.abs(eye.x-x)<w/2-.14 && Math.abs(eye.z-z)<d/2-.14,"left the shaft on rotation");
  }
  focus.set(x-w/2+.35,-70,z+d/2-.31);
  frame(forward,.6);
  assert.ok(eye.x>x-w/2+.14 && eye.z<z+d/2-.14 && eye.y>focus.y+.4,"corner blocked the view");
  focus.set(x,-70,z);
  bars.setNextKinematicTranslation({x:0,y:-20,z:0});
  world.step();
  let prev=frame(forward,0,6);
  assert.ok(prev<2,"zoom snapped after the gate opened");
  for(let i=0;i<hz*2;i++) {
    const length=frame(forward,0,6);
    assert.ok(length>=prev && length<=6);
    prev=length;
  }
  near(prev,6,.001);
  world.free();
}
console.log("PASS camera sweep, moving gate, shoulder clearance and zoom recovery at 30/60/120 Hz");

{
  const site = startGreenhouse(demo).horde.site, hall = hallRoom(site,demo.objects);
  assert.ok(hall.walls.length>=4 && hall.pillars.length===8 && hall.floors.includes(site.vault));
  assert.ok(!hall.replaced.has(site.cell),"the start room has its own finish");
  // A block the author repainted or turned keeps its own look.
  const [post] = hall.pillars;
  for (const change of [{color:"#ff0000"},{rotation:[0,.3,0]},{gridTexture:false}]) {
    const edited = demo.objects.map(o=>o===post ? {...o,...change} : o);
    assert.equal(hallRoom(site,edited).pillars.length,7);
  }
  const spots = barrelSpots(hall,[-96,-72,26]);
  assert.ok(spots.length>=16);
  for (const [i,{at:[x,y,z],rotation:[tilt]}] of spots.entries()) {
    assert.ok(Math.abs(y+72-.012-(tilt ? DRUM.radius : DRUM.height/2))<1e-9,"a drum stands on the floor");
    assert.ok(i>=spots.length-2 || clear(hall,x,z,.33),"drum blocks a way");
    for (const {at:[u,,w]} of spots.slice(i+1)) assert.ok(Math.hypot(x-u,z-w)>.62,"drums overlap");
  }
  assert.ok(!clear(hall,hall.area.x0+2,hall.door,.3) && !clear(hall,hall.area.x1-2,hall.lift,.3));
  const parts = dressing(hall);
  assert.ok(pools(hall).length>5);
  for (const g of [parts.metal,parts.junk,parts.papers,smears(hall),rot(parts.drips,2207),rot(roomDrips,517)]) {
    const p = g.attributes.position.array;
    assert.ok(p.every(Number.isFinite),"broken vertex");
    assert.ok(p.length>100,"empty dressing");
    g.dispose();
  }
}
console.log("PASS finished hall keeps author edits, drums leave the walkways clear");
{
  await RAPIER.init();
  const world = new RAPIER.World({x:0,y:0,z:0}), hits = new Map(), releases = [];
  const body = (id,x,z,prop) => {
    const b = world.createRigidBody((prop ? RAPIER.RigidBodyDesc.dynamic() : RAPIER.RigidBodyDesc.fixed()).setTranslation(x,0,z));
    b.userData = {target:id,prop};
    world.createCollider(RAPIER.ColliderDesc.capsule(.3,.3).setCollisionGroups(prop
      ? groups([LAYER.scenery,LAYER.target],[LAYER.player,LAYER.scenery,LAYER.enemy,LAYER.looseItem]) : ENEMY_BODY),b);
    releases.push(registerTarget(id,h=>{hits.set(id,h.damage);}));
  };
  body("drum",0,0,true); body("next",.8,0,true); body("open",2.4,0); body("hidden",0,3); body("far",-7,0);
  world.createCollider(RAPIER.ColliderDesc.cuboid(1,2,.2).setTranslation(0,0,1.5).setCollisionGroups(SCENERY_GROUPS));
  world.step();
  areaWeapons({world,rapier:RAPIER}).detonate(new Vector3());
  // Neither its own shell nor the next drum shelters anyone. A wall does.
  assert.ok(hits.get("next")>=20 && hits.get("open")>40);
  assert.ok(!hits.has("hidden") && !hits.has("far"));
  releases.forEach(r=>r());
  world.free();
}
console.log("PASS drum blast reaches neighbours and enemies, concrete stops it");
