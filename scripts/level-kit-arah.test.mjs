// node_modules/.bin/esbuild scripts/level-kit-arah.test.mjs --bundle --platform=node --format=esm | node --input-type=module
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PerspectiveCamera, Vector3 } from "three";
import { levelDemo } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-demos.ts";
import { rockGeometry } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/rock-geometry.ts";
import { arahRuins } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/arah-ruins.ts";
import { landingCamera } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/arah-landing.ts";
import { desertSettings, duneSampler } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/desert.ts";

import { Encounter, RESPAWN_DELAY, useVitals } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/level-combat.ts";
import { FoundryLine } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/foundry-line.ts";

import { ACCESS_KEYS, EVACUATION, UPLOAD, WARNING, consolePad, extraction, recorder } from "../src/components/page-partials/pages/experimental/three-scenes/games/arah/mission.ts";
import { advanceMission, detonate } from "../src/components/page-partials/pages/experimental/three-scenes/games/arah/artillery.ts";
import { registerTarget } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-targets.ts";

const scene = levelDemo("arah");
const objects = scene.objects;
const start = objects.find(o => o.type === "playerStart");
const site = objects.find(o => o.type === "foundry");
assert.equal(start.weapon, "machineGun");
assert.equal(site.rotation[1], Math.PI);
assert.deepEqual(site.position,[0,0,0]);
assert.equal(objects.filter(o => o.type === "enemy").length,0);
assert.equal(levelDemo("foundry").id,"foundry-preview");
const sand = objects.find(o => o.type === "desert");
const dunes = duneSampler(desertSettings(sand.desert));
const ground = (x,z) => sand.position[1] + dunes(x,z)*sand.scale[1];
assert.equal(start.position[1], ground(0,start.position[2]));
const rocks = objects.filter(o=>o.type==="rocks");
assert.equal(new Set(objects.map(o=>o.rotation)).size, objects.length, "Placement must not rotate other objects");
assert.equal(new Set(rocks.map(o=>o.rock.shape)).size,6);
const { geometry: ruins, vertices, indices } = arahRuins();
assert.equal(ruins.groups.length, 0, "One material for all towers and arches");
assert.equal(ruins.attributes.uv.count, ruins.attributes.position.count);
assert.ok(ruins.attributes.uv.array.every(v => v > 0 && v < 1));
assert.ok(ruins.attributes.position.array.every(Number.isFinite));
assert.ok(ruins.attributes.normal.array.every(Number.isFinite));
assert.ok(indices.every(i => i < vertices.length/3));
assert.ok(indices.length / 3 < 3312, "Fewer physics triangles than the original block mesh");
let textureBytes = 0;
for (const name of ["plate","relief"]) {
  const buffer = readFileSync("public/3d-models/arah/" + name + ".webp");
  assert.equal(buffer.toString("ascii",8,12), "WEBP");
  textureBytes += buffer.length;
}
assert.ok(textureBytes < 450 * 1024, "Keep the shared atlas pair small");
console.log("PASS ruins:", ruins.index.count/3, "render triangles,",indices.length/3, "physics triangles,",textureBytes, "texture bytes");
let triangles = ruins.index.count / 3;
const point = new Vector3(), up = new Vector3(0,1,0);
function check(geometry, count, yaw, offset) {
  for (let i=0;i<count;i++) {
    point.fromBufferAttribute(geometry.attributes.position,i).applyAxisAngle(up,yaw).add(offset);
    if (point.z < 0 && point.z > start.position[2]-6) {
      assert.ok(Math.abs(point.x)>2.3, "Keep the three deployment lanes clear");
    }
  }
}
check(ruins, ruins.attributes.position.count, 0, new Vector3());
for (let i=0; i<vertices.length; i+=3) {
  if (vertices[i+2] < 0 && vertices[i+2] > start.position[2]-6) assert.ok(Math.abs(vertices[i])>2.3);
}
for (const o of rocks) {
  const { geometry, solidVertexCount } = rockGeometry(o.rock);
  check(geometry, solidVertexCount, o.rotation[1], new Vector3(...o.position));
  triangles += geometry.index.count/3;
  geometry.dispose();
}
ruins.dispose();
assert.ok(triangles<75000);
console.log("PASS Arah:",rocks.length,"rock groups, clear approach,",triangles,"triangles including ruins");
for (const fps of [30,60,120]) {
  const camera = new PerspectiveCamera();
  const target = new Vector3();
  const eye = new Vector3(.55,2.95,-37.5), look = new Vector3(.55,2.73,-34);
  let ready=0;
  const shot=landingCamera(()=>ready++);
  const last = new Vector3();
  for(let i=0;i<4*fps;i++) {
    camera.position.copy(eye);
    target.copy(look);
    shot(camera,target,1/fps);
    const p = camera.position;
    assert.ok(p.y > ground(p.x,p.z)+1);
    assert.ok(p.z < target.z);
    if (i) assert.ok(p.distanceTo(last)*fps < 28, "No jump in the handoff");
    last.copy(p);
  }
  assert.equal(ready,1);
  assert.ok(camera.position.equals(eye) && target.equals(look));
}
console.log("PASS aerial descent and camera handoff at 30, 60 and 120 Hz");

// Public gameplay owns a snapshot, never the editor draft or a previous run.
const another = levelDemo("arah");
assert.deepEqual(another, scene);
assert.notEqual(another.objects[0].position, scene.objects[0].position);
assert.equal(objects.filter(o => o.type === "foundry").length, 1);
const enc = new Encounter(scene.spawn, scene.enemyHealth, scene.id);
const line = new FoundryLine(site);
const terrain = { ground: () => ({ y: .1, ny: 1 }), clear: () => true };
const player = new Vector3(...scene.spawn);
const live = () => [...line.units].filter(u => !u.fall);
const tick = seconds => {
  for (let i = 0; i < seconds * 10; i++) line.step(.1, enc, terrain, player, () => {});
};
const { run } = enc;
const progress = run.progress.getState;
const feet = new Vector3(0, .2, 4);
const kill = () => {
  const unit = live()[0];
  assert.ok(unit);
  unit.fall = { dispose() {} };
  enc.fallen.add(unit.fall);
  run.defeat(feet, terrain);
};
tick(10);
assert.equal(live().length, 2);
kill();
tick(10);
assert.equal(live().length, 1, "Never replace a defeated unit in the same quota");
kill();
assert.equal(progress().score, 250);
assert.equal(progress().wave, 2);
tick(3);
assert.equal(live().length, 0, "Time to collect pickups");
tick(2);
assert.equal(live().length, 3);
kill();
assert.equal(progress().kits.length, 1);
const near = new Vector3(0, 1, 4);
assert.equal(run.collect(player, terrain, 40, 100), 0);
assert.equal(run.collect(near, terrain, 0, 100), 0);
assert.equal(run.collect(near, terrain, 100, 100), 0);
assert.equal(run.collect(near, { clear: () => false }, 60, 100), 0);
assert.equal(run.collect(near, terrain, 90, 100), 10);
assert.equal(run.collect(near, terrain, 30, 100), 0);
const before = progress();
let teleported;
enc.hit({ setTranslation: v => { teleported = v.toArray(); }, setLinvel() {} }, 100);
assert.equal(useVitals.getState().hp, 0);
enc.update(RESPAWN_DELAY);
assert.deepEqual(teleported, scene.spawn);
assert.equal(useVitals.getState().hp, 100);
assert.equal(progress(), before, "Respawning retains score and wave");
kill();
kill();
for (let wave = 3; wave <= 16; wave++) {
  assert.equal(progress().wave, wave);
  assert.equal(progress().remaining, wave + 1);
  for (let i = wave + 1; i > 0; i--) {
    tick(25);
    assert.equal(live().length, Math.min(i, site.robotLimit));
    kill();
  }
}
assert.equal(progress().kits.length, 6, "Unclaimed kits are bounded");
assert.equal(run.collect(near, terrain, 20, 100), 30);
enc.reset();
assert.equal(progress().score, 0);
assert.equal(progress().kits.length, 0);
assert.equal(new Encounter(scene.spawn, 40, "foundry-preview").run, undefined);
console.log("PASS saved snapshot, 16 waves, 12 live cap, score, medkits, respawn and cleanup");

const at = point => point.clone().add(new Vector3(0,.9,0));
assert.ok(Math.abs(ground(recorder.x,recorder.z)-recorder.y)<.05);
assert.ok(Math.abs(ground(extraction.x,extraction.z)-extraction.y)<.05);
const valley = { ...terrain, ground:(x,z)=>({y:ground(x,z),ny:1}) };
const gate = at(consolePad), pod = at(recorder), home = at(extraction);
for (const fps of [30,60,120]) {
  function moveTo(p, seconds, alive=true) {
    for (let i=0; i<Math.round(fps*seconds); ++i) run.advance(1/fps,p,valley,alive);
  }
  moveTo(pod,1,false);
  assert.equal(progress().phase,"signal");
  run.defeat(feet,terrain);
  moveTo(pod,.2);
  assert.equal(progress().phase,"keys");
  moveTo(gate,UPLOAD+1);
  assert.equal(progress().charge,0);
  for (let i=1; i<ACCESS_KEYS; ++i) run.defeat(feet,terrain);
  assert.equal(progress().phase,"upload");
  moveTo(gate,1.5);
  assert.ok(progress().charge>=45 && progress().charge<=50);
  moveTo(home,1.2);
  assert.equal(progress().charge,0,"Leaving the pad drains charge");
  useVitals.setState({hp:17});
  for (let i=0; i<fps*UPLOAD; ++i) advanceMission(enc,1/fps,gate,valley);
  assert.equal(progress().phase,"escape");
  assert.equal(progress().score,1150);
  assert.equal(useVitals.getState().hp,100);
  assert.equal(run.barrage.pending,undefined);
  const production = new FoundryLine(site);
  for (let i=0; i<150; ++i) production.step(.1,enc,terrain,player,()=>{});
  assert.equal(production.units.size,0,"Factory stays down");
  enc.hit({setTranslation:v=>{teleported=v.clone();},setLinvel(){}},100);
  enc.update(RESPAWN_DELAY);
  assert.equal(teleported.z,consolePad.z,"A death cannot warp the pilot to the victory trigger");
  moveTo(gate,EVACUATION-2);
  moveTo(home,.25,false);
  assert.equal(progress().phase,"escape");
  moveTo(home,.25);
  assert.equal(progress().phase,"saved");
  assert.equal(progress().score,2200);
  const won = progress();
  moveTo(gate,4);
  run.defeat(feet,terrain);
  assert.equal(progress(),won,"No post-game score or time changes");
  enc.reset();
  assert.equal(progress().phase,"signal");
  assert.equal(run.bursts.length,0);
  for(let i=0; i<ACCESS_KEYS; ++i) run.defeat(feet,terrain);
  assert.equal(progress().phase,"signal");
  moveTo(pod,.2);
  assert.equal(progress().phase,"upload","Count kills from before the recording");
  moveTo(gate,UPLOAD+EVACUATION);
  assert.equal(progress().phase,"lost");
  assert.equal(progress().seconds,0);
  moveTo(home,1);
  assert.equal(progress().phase,"lost");
  enc.reset();
}
console.log("PASS black box, codes, interrupted upload, respawn, extraction, timeout and reset at 30/60/120 Hz");

const pilot = { mass:()=>1, linvel:()=>new Vector3(), applyImpulse(v){ this.impulse = v.clone(); } };
for (let i=0;i<52;i++) advanceMission(enc,.1,home,valley,pilot);
assert.equal(progress().danger,"inside");
const target = run.barrage.pending.point.clone();
assert.equal(target.y,ground(target.x,target.z));
const decoy = target.clone().add(new Vector3(2.85,0,0));
const release = registerTarget("lured",hit=>{
  assert.equal(hit.damage,enc.enemyHealth);
  run.defeat(decoy,terrain);
}, {alive:()=>true,feet:decoy});
const far = registerTarget("out-of-range",()=>assert.fail("Damage radius"),{alive:()=>true,feet:gate});
advanceMission(enc,.1,pod,valley,pilot);
assert.equal(progress().danger,"outside");
assert.deepEqual(run.barrage.pending.point,target);
for (let i=0; i<WARNING*10; ++i) advanceMission(enc,.1,pod,valley,pilot);
release();
far();
assert.equal(useVitals.getState().hp,100);
assert.equal(progress().salvaged,1);
assert.equal(progress().score,175);
assert.equal(progress().danger,"clear");
detonate({kind:"shell",point:target},enc,home,pilot);
assert.equal(useVitals.getState().hp,62);
assert.ok(pilot.impulse.y>0);
enc.reset();
console.log("PASS locked position, ground height, dodge, robot destruction, bonus and direct player damage");
