// node_modules/.bin/esbuild scripts/level-kit-arsenal.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import RAPIER from "@dimforge/rapier3d-compat";
import { PerspectiveCamera, Texture, Vector3 } from "three";
import { useVFXStore } from "../src/components/page-partials/pages/experimental/three-scenes/vfx-engine/vfxs/vfx-store.ts";
import { shockWave } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/shock-wave.ts";
import { grenadeEffect } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/grenade-effect.ts";
import { fieldGeometry } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/field-models.ts";
import { registerTarget, TARGET_GROUP } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-targets.ts";
import { pressTrigger, resetRifle, rifleRuntime, startReload, stepRifle, useRifle } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-store.ts";
import { loaded, WEAPONS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/weapons.ts";
import { usePlaySession } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/play-session.ts";
import { besideRack, rackChoice, RACK_SLOTS } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/weapon-rack.ts";
import { GRENADE_LIMIT, resetLoadout, selectGear, takeWeapon, useLoadout } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/player-loadout.ts";
import { useVitals } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/level-combat.ts";
import { exchange, useLoot } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/weapon-loot.ts";
import { areaWeapons, grenade, FUSE, BLAST_RANGE } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/area-weapons.ts";
import { groups, LAYER, ENEMY_BODY, SCENERY_GROUPS } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/physics-layers.ts";

const gear = useLoadout.getState;
const hand = useRifle.getState;
resetRifle();
resetLoadout("ak",true);
usePlaySession.setState({playStatus:"ready"});
assert.equal(selectGear("Digit2"),false);
assert.equal(selectGear("Digit4"),false);
useLoadout.setState({near:true});
assert.ok(selectGear("Digit2"));
assert.equal(hand().weapon,"machineGun");
assert.deepEqual(gear().rack[0],loaded("ak"));
useRifle.setState({ammo:27});
assert.ok(selectGear("Digit3"));
assert.equal(hand().weapon,"flamethrower");
assert.equal(gear().rack[1].ammo,27);
pressTrigger();
for(let frame=0;frame<60;frame++) stepRifle(1/60);
assert.equal(hand().ammo,70);
assert.ok(selectGear("Digit4"));
assert.equal(rifleRuntime.trigger,false);
assert.equal(hand().weapon,"pistol");
assert.equal(gear().spare.ammo,70);
pressTrigger();
rifleRuntime.trigger=false;
assert.ok(stepRifle(1/60));
for(let frame=0;frame<40;frame++) assert.ok(!stepRifle(1/60));
assert.equal(hand().ammo,11);
pressTrigger();
startReload();
stepRifle(5);
assert.equal(hand().ammo,12);
assert.equal(stepRifle(.1),false);
assert.ok(selectGear("Digit4"));
assert.equal(hand().ammo,70);
assert.ok(selectGear("Digit3"));
assert.equal(hand().ammo,27);
assert.equal(gear().rack[1].ammo,70);
console.log("PASS rack trades preserve ammo, fuel rate, single-click pistol and reload");

for(let i=0;i<GRENADE_LIMIT;i++) assert.ok(selectGear("Digit5"));
assert.equal(selectGear("Digit5"),false);
useLoadout.setState({near:false});
assert.ok(selectGear("Digit4"));
const drop={id:"robot",position:new Vector3(),...loaded("saw")};
useLoot.setState({drops:[drop]});
exchange(drop);
assert.equal(hand().weapon,"saw");
assert.deepEqual(gear().spare,loaded("pistol"));
assert.deepEqual(useLoot.getState().drops[0],{...drop,weapon:"machineGun",ammo:27});
assert.ok(selectGear("Digit4"));
assert.ok(selectGear("KeyG"));
assert.equal(gear().grenades,GRENADE_LIMIT-1);
for (const key of ["KeyG","Digit4","Digit5"]) assert.equal(selectGear(key),false);
useLoadout.setState({throwing:false});
assert.equal(selectGear("Digit5"),false);
useLoadout.setState({near:true});
assert.ok(selectGear("Digit5"));
usePlaySession.setState({playMenu:true});
assert.equal(selectGear("KeyG"),false);
usePlaySession.setState({playMenu:false});
useVitals.setState({hp:0});
assert.equal(selectGear("Digit2"),false);
assert.equal(selectGear("KeyG"),false);
resetLoadout();
assert.equal(gear().spare,null);
assert.equal(gear().grenades,0);
assert.equal(gear().enabled,false);
console.log("PASS stowed weapon on loot exchange, grenade limit, restock, throw lock, menu, death and restart");

// The stand holds every weapon of the game, gives whatever it is pointed at, and never runs out.
assert.deepEqual([...new Set(RACK_SLOTS.map(o=>o.weapon))].sort(),Object.keys(WEAPONS).sort());
for (const slot of RACK_SLOTS) assert.equal(rackChoice({x:slot.at[0],y:slot.at[1]},9),slot);
assert.equal(rackChoice(null,1.3).weapon,"saw");
assert.ok(besideRack(0,0,1.2) && !besideRack(0,0,-1) && !besideRack(3,0,1) && !besideRack(0,3,1));
useVitals.setState({hp:100});
resetRifle();
resetLoadout();
assert.ok(takeWeapon("machineGun"));
assert.ok(takeWeapon("sword","medieval"));
assert.equal(hand().look,"medieval");
assert.equal(gear().sheathed.weapon,"machineGun","the sword is drawn over the gun");
assert.ok(takeWeapon("sword","flat"),"the other long sword");
assert.equal(hand().look,"flat");
assert.ok(takeWeapon("dual"));
assert.equal(gear().sheathed.weapon,"machineGun");
assert.ok(takeWeapon("flamethrower"));
assert.equal(hand().weapon,"flamethrower");
assert.equal(hand().ammo,WEAPONS.flamethrower.magazine);
assert.equal(gear().sheathed,null);
useVitals.setState({hp:0});
assert.equal(takeWeapon("ak"),false);
resetLoadout();
console.log("PASS weapon stand: every weapon, choice by look, gun kept under a sword");

for (const item of ["pistol","flamethrower","grenade"]) {
  const geo=fieldGeometry(item);
  geo.computeBoundingSphere();
  assert.ok(geo.boundingSphere.radius>0 && geo.boundingSphere.radius<1);
  assert.equal(geo.attributes.position.count,geo.attributes.color.count);
  geo.dispose();
}
console.log("PASS generated rack and hand models");

await RAPIER.init();
const world=new RAPIER.World({x:0,y:-9.81,z:0});
const combat=areaWeapons({world,rapier:RAPIER});
const hits=new Map();
function target(id,x,z,regular=false) {
  const b=world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x,1,z));
  b.userData={target:id};
  for (let n=0;n<(regular ? 2 : 1);n++) {
    const sensor=RAPIER.ColliderDesc.capsule(.65,.4).setSensor(!regular);
    world.createCollider(sensor.setCollisionGroups(regular ? ENEMY_BODY : groups(TARGET_GROUP,[LAYER.player])),b);
  }
  registerTarget(id,hit=>{
    assert.ok(!hits.has(id),"one wound per target per pulse");
    assert.ok(Math.abs(hit.dir.length()-1)<.001);
    hits.set(id,hit.damage);
  });
}
function box(x,y,z,w,h,d) {
  world.createCollider(RAPIER.ColliderDesc.cuboid(w,h,d).setTranslation(x,y,z).setCollisionGroups(SCENERY_GROUPS));
}
box(0,-.1,0,30,.1,30);
box(0,2,4,.99,2,.1);
box(13,2,0,.1,2,5);
target("gh9-pack-1",0,2);
target("robot",.65,3,true);
target("behind wall",0,4.7);
target("side",3,1);
target("behind",0,-2);
target("far",0,11);
world.step();
const muzzle=new Vector3(0,1,0), aim=new Vector3(0,1,10);
const spray=combat.spray(muzzle,aim);
assert.ok(Math.abs(spray.length-3.9)<.001);
assert.deepEqual([...hits.keys()].sort(),["gh9-pack-1","robot"]);
assert.equal(hits.get("robot"),WEAPONS.flamethrower.damage);
hits.clear();
combat.detonate(muzzle);
assert.deepEqual([...hits.keys()].sort(),["behind","gh9-pack-1","robot","side"]);
assert.ok(hits.get("gh9-pack-1")>hits.get("side"));
console.log("PASS flame cone, grenade falloff, solid cover, duplicate colliders and pack sensors");

for (const fps of [15,60,144]) {
  const heat=areaWeapons({world,rapier:RAPIER});
  let damage=0, z=2;
  const bind=()=>registerTarget("gh9-pack-1",hit=>{damage+=hit.damage;},undefined,
    points=>{points.forEach(p=>p.set(0,1,z));return "alive";});
  const release=bind();
  hits.clear();
  heat.spray(muzzle,aim);
  z=3.2;
  const read=dt=>Array.from(heat.burn(dt));
  assert.equal(read(0)[0].points[0].z,z);
  assert.equal(read(0)[0].remaining,2.4);
  for(let i=0;i<fps;i++) read(1/fps);
  assert.equal(damage,WEAPONS.flamethrower.damage+4);
  hits.clear();
  heat.spray(muzzle,aim);
  assert.equal(read(0).length,1,"sustained flame refreshes one burn");
  for(let i=0;i<fps*3;i++) read(1/fps);
  assert.equal(damage,2*WEAPONS.flamethrower.damage+16);
  assert.equal(read(0).length,0);
  hits.clear();
  heat.spray(muzzle,aim);
  release();
  const next=bind();
  assert.equal(read(.5).length,0,"slot reuse never ignites the next occupant");
  next();
}
console.log("PASS ignition, moving emitters, pause, refresh, release, expiry and target reuse at 15/60/144 Hz");

const direct=grenade(muzzle,new Vector3(0,0,1));
assert.equal(combat.advance(direct,.24),true);
assert.ok(direct.position.z<2 && direct.position.z>1);
for (const fps of [15,60,144]) {
  const g=grenade(new Vector3(10,1.25,0),new Vector3(1,0,0));
  let reflected=false;
  while (!combat.advance(g,1/fps)) {
    assert.ok(g.position.x<12.9 && g.position.y>.06);
    reflected ||= g.velocity.x<0;
    assert.ok(g.age<FUSE);
  }
  assert.ok(reflected && g.age>=FUSE && g.age<FUSE+1/fps);
}
console.log("PASS swept enemy impact, wall bounce, floor and timed detonation at 15/60/144 FPS");

const physics={world,rapier:RAPIER};
const wave=shockWave(physics);
assert.ok(Math.abs(wave.start(muzzle)-1)<.001);
assert.ok(Math.abs(wave.reach(Math.PI/2)-3.9)<.001,"wave reaches the wall, ignoring the zombie");
assert.ok(Math.abs(wave.reach(-Math.PI/2)-BLAST_RANGE)<.001);
wave.draw(.01);
assert.equal(wave.mesh.visible,false,"airburst has not reached the floor yet");
wave.draw(.12);
assert.equal(wave.mesh.visible,true);
assert.ok(Math.abs(wave.mesh.position.y)<.001);
const front=wave.mesh.geometry.attributes.position;
const zExtent=()=>Math.max(...Array.from({length:front.count},(_,i)=>Math.abs(front.getX(i))<.1 ? front.getZ(i) : 0));
const first=zExtent();
wave.draw(.36);
assert.ok(zExtent()>first && zExtent()<=3.901);
wave.draw(.6);
assert.equal(wave.mesh.visible,false);
wave.start(new Vector3(40,2,40));
wave.draw(.18);
assert.equal(wave.mesh.visible,false,"no floating ring over a pit");
wave.dispose();
console.log("PASS shock front reaches ground, expands up to cover and skips unsupported airbursts");

const camera=new PerspectiveCamera();
camera.position.set(0,4,10);
camera.lookAt(0,1,0);
camera.updateMatrixWorld();
const countEmitters=()=>Object.keys(useVFXStore.getState().emitters).length;
const before=countEmitters();
const fx=grenadeEffect(physics,new Texture());
const disconnect=fx.connect();
const mesh=name=>fx.mesh.getObjectByName("Grenade · "+name);
const light=fx.mesh.children.find(child=>child.isPointLight);
const visible=()=>fx.mesh.children.filter(m=>m.isMesh && m.visible);
fx.draw(camera,0,[{flight:grenade(muzzle,aim)}]);
assert.equal(visible().length,1,"lit fuse while the shell flies");
fx.blast(muzzle);
fx.draw(camera,0,[]);
assert.ok(light.intensity>0 && mesh("debris").count>0);
fx.draw(camera,.1,[]);
fx.draw(camera,.1,[]);
const snapshot=()=>["dust","sparks","flash and trails"].map(name=>{
  const {geometry,visible}=mesh(name);
  assert.ok(visible && geometry.drawRange.count>0);
  const array=geometry.attributes.position.array.slice(0,geometry.drawRange.count*2);
  assert.ok(array.every(Number.isFinite));
  return array;
});
const flying=snapshot();
fx.draw(camera,0,[]);
assert.deepEqual(snapshot(),flying,"paused particles stay in place");
fx.draw(camera,.06,[]);
assert.notDeepEqual(snapshot(),flying);
for(let i=0;i<GRENADE_LIMIT;i++) fx.blast(new Vector3(i,.08,1));
fx.draw(camera,.08,[]);
assert.ok(mesh("debris").count<=mesh("debris").instanceMatrix.count);
fx.draw(camera,.1,[]);
assert.equal(visible().filter(m=>m.name.endsWith("pressure wave")).length,GRENADE_LIMIT);
for(let i=0;i<20;i++) fx.draw(camera,.1,[]);
assert.equal(visible().length,0);
assert.equal(light.intensity,0);
disconnect();
assert.equal(countEmitters(),before);
fx.dispose();
console.log("PASS grenade fuse, lit flash, airborne debris, smoke, sparks, pause, simultaneous blasts and cleanup");

world.free();
