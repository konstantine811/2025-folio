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
import { FIRST_WAVE, PACK_LIMIT } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/pursuit.ts";
import { crawlway, TUNNEL } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/crawlway.ts";
import { EXIT_INTERVAL, REINFORCEMENTS, SLEEPERS } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/horde.ts";
import { DataUtils, Group, Matrix4, PerspectiveCamera, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { STALKER_URL } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/stalker-rig.ts";
import { packMesh } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/pack-mesh.ts";
import { poses } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/pack-poses.ts";
import { at, deep, gardenerRoute, GATE_AT, junction, railway } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/layout.ts";
import { GREENHOUSE_SPRINT, startGreenhouse } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/run.ts";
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
assert.deepEqual(level.spawn,deep(-51.4,10,1.3));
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

{
  const loader = new GLTFLoader();
  loader.register(() => ({ name:"PackTest", loadTexture:async () => null }));
  const bytes = readFileSync("public"+STALKER_URL);
  const { scene, animations } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),"");
  const mesh = packMesh(scene,animations);
  const camera = new PerspectiveCamera(75,1.5,.1,100);
  const pack = startGreenhouse(surface).pursuit.pack;
  for(let i=0;i<pack.length;i++){
    const r=pack[i];
    r.active = !i;
    r.age = 2;
    r.position.set(i%9-4,0,-9-Math.floor(i/9));
  }
  // Six dozen runners can reach the same pose after its first small draw.
  mesh.draw(camera,pack);
  const batch = mesh.group.children[0];
  assert.equal(batch.geometry.instanceCount,1);
  assert.equal(batch.count,PACK_LIMIT);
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
  const opening=part("vent").scale[1];
  for(let layer=poses.crawl.first;layer<depth;layer++) {
    let bottom=Infinity,top=-Infinity;
    for(let j=0;j<batch.geometry.attributes.position.count;j++) {
      const y=DataUtils.fromHalfFloat(data[4*width*height*layer+8*j+1]);
      bottom=Math.min(bottom,y);top=Math.max(top,y);
    }
    assert.ok(Math.abs(bottom)<.035 && top*.93<opening,"crawl clears the lintel and stays on the floor");
  }
  mesh.dispose();
}
console.log("PASS crowd capacity, camera fade, interpolated walk and full-size crawl under the lintel");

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
    assert.equal(r.depth,72);
    assert.equal(pack.filter(q => q.alive).length,16);
    assert.equal(r.horde.remaining,40);
    const cell = new Vector3(...deep(-49.2,10,1.2));
    // Behind the shut door nothing notices the pilot.
    for (let i=0;i<rate*4;i++) { r.step(dt,cell); r.horde.step(cell,dt,r.stage !== "wake",() => assert.fail("struck through the door")); }
    assert.equal(r.doorOpen,0);
    assert.equal(r.interact(new Vector3(...deep(-53,6,1.2))),false);
    assert.equal(r.hud(cell).action,"Відчинити двері");
    assert.equal(r.interact(cell),true);
    assert.equal(r.stage,"purge");
    // Hold the doorway and fire: one round every 0.12 s at the nearest runner in view.
    let hits = 0, shots = 0, kills = 0, clock = 0, peak = 0, seconds = 0;
    for (; seconds < 240 && r.stage === "purge"; seconds += dt) {
      r.step(dt,cell);
      r.horde.step(cell,dt,true,() => ++hits);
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
        assert.equal(q.position.y,-72);
        assert.ok(Math.hypot(q.position.x-cell.x,q.position.z-cell.z) > 1.1, "runner inside the pilot");
      }
      peak = Math.max(peak,live);
    }
    assert.equal(r.stage,"hoist");
    assert.equal(kills,40);
    assert.equal(r.horde.remaining,0);
    assert.ok(peak >= 16 && peak <= 28 && shots >= 50, "peak "+peak+", shots "+shots);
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
  let hits = 0, first = 0;
  for (let t=0; t<20; t+=1/60) {
    r.step(1/60,open);
    r.horde.step(open,1/60,true,(q,damage) => { assert.equal(damage,12); if (!hits++) first = t; });
  }
  assert.ok(hits >= 8 && hits <= 24 && first > 1, hits+" hits, first after "+first+" s");
  assert.equal(r.horde.alive,SLEEPERS+Math.ceil(20/EXIT_INTERVAL));
  assert.equal(r.stage,"purge");
  assert.match(r.hud(new Vector3(...deep(1,10,1.2))).note,/Ліфт заблоковано/);
  assert.equal(r.hud(open).left,40);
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
        const v=q.position.distanceTo(last.at)/dt;
        assert.ok(v<9,"runner snapped around a pillar at "+v+" m/s");
        if (q.gait===2 && Math.abs(v-q.footSpeed)<1e-5) {
          const steps=(1+q.phase-last.phase)%1*120/dt;
          assert.ok(v>6 && steps>155 && steps<185,"chase speed "+v+", steps/min "+steps);
          running.add(q.id);
        }
      }
      prev.set(q.id,{at:q.position.clone(),phase:q.phase});
    }
  }
  assert.ok(running.size>=SLEEPERS,"the hall and reinforcements must reach a full sprint");
}
console.log("PASS sprint cadence, stopping and pursuit past pillars at 30/60/120 Hz");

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
      assert.equal(y,-72);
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
  // No shots. The tunnel clock starts with the open hatch, not a kill count.
  for (let i=0;i<(REINFORCEMENTS*EXIT_INTERVAL+3)*hz;i++) {
    run.step(dt,p);
    hall.step(p,dt,true,()=>{});
    assert.equal(hall.remaining,40);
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
  assert.equal(times.length,REINFORCEMENTS);
  assert.equal(hall.alive,40);
  times.forEach((t,i)=>near(t,i*EXIT_INTERVAL,dt+1e-6));
  assert.equal(visits.size,0);
}
{
  const noVents = {...level,objects:level.objects.filter(o=>o.greenhouse!=="vent")};
  const r = startGreenhouse(noVents), p = new Vector3(...deep(-49,10,1.2));
  r.interact(p);
  assert.equal(r.horde.remaining,16);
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
  for(let i=0;i<60*(REINFORCEMENTS*EXIT_INTERVAL+2);i++) {
    h.step(p,1/60,true,()=>{});
    for(const q of h.pack) if(q.alive && q.crouch) {
      near(q.position.x,one.position[0]);
      near(Math.cos(q.yaw),1);
      seen.add(q.id);
    }
  }
  assert.equal(seen.size,REINFORCEMENTS);
}
console.log("PASS continuous timed exits, blocked and edited openings, and no spawns without vents");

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
await RAPIER.init();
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
