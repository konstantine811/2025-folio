// node_modules/.bin/esbuild scripts/level-kit-greenhouse.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { greenhouseDrive } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/railcar.ts";
import { Vector3 } from "three";
import { at, gardenerRoute, GATE_AT, junction, railway } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/layout.ts";
import { startGreenhouse } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/run.ts";
import { migrateLevel } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-objects.ts";
import { levelDemo } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-demos.ts";
import { fromTemplate } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/world-templates.ts";
import { validWorld } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/worlds.ts";

const demo = levelDemo("greenhouse");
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
assert.deepEqual(level.spawn,at(11,10,1.3));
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
const spot=(u,v)=>new Vector3(...junction(u,v,1.2));
// The original 82-object draft used the same IDs for the start and first two enemies
// as the next build did for three station floors. Recreate that exact collision.
const legacy = structuredClone(level);
delete legacy.greenhouseRevision;
legacy.objects = legacy.objects.filter(o => o.position[0] < 50 && o.type !== "landmark");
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
  const r = startGreenhouse(rate === 60 ? upgraded : level);
  const advance = (stage,p,seconds=14) => {
    let steps = 0;
    for(;steps<rate*seconds && r.stage!==stage;steps++) r.step(1/rate,p);
    assert.equal(r.stage,stage);
    return steps/rate;
  };
  const pump=here(79,34), panel=here(71,34), release=here(66,27), car=here(43,24), seat=here(37.25,24);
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
assert.equal(startGreenhouse(level).stage,"pump");
assert.equal(startGreenhouse({...level,objects:level.objects.filter(o=>o.greenhouse!=="lift")}),undefined);
console.log("PASS interlocks, pump, lift, loading, the ride, key, lock, gate and the second ride at 30/60/120 Hz");
