// node_modules/.bin/esbuild scripts/level-kit-blades.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import RAPIER from "@dimforge/rapier3d-compat";
import { Group, Vector3 } from "three";
import { bladeContacts } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/blade-contact.ts";
import { rifleRuntime as r, useRifle, pressTrigger, equipWeapon, stepRifle, bladeMove, blockMelee, setSawGuard } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-store.ts";
import { registerTarget, TARGET_GROUP } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-targets.ts";
import { CUT_TIME, loaded } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/weapons.ts";
import { usePlaySession } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/play-session.ts";
import { selectGear, useLoadout, resetLoadout } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/player-loadout.ts";
import { Runner } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/greenhouse/pursuit.ts";
import { levelDemo } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-demos.ts";
import { migrateLevel } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-objects.ts";

const hand = useRifle.getState;
usePlaySession.setState({playStatus:"ready"});
resetLoadout("ak",true);
equipWeapon({weapon:"ak",ammo:9});
useLoadout.setState({near:true});
selectGear("Digit4");
useRifle.setState({ammo:5});
selectGear("Digit6");
selectGear("Digit7");
assert.equal(hand().weapon,"dual");
selectGear("Digit7");
assert.equal(hand().weapon,"pistol");
assert.equal(hand().ammo,5);
selectGear("Digit4");
assert.equal(hand().ammo,9);
assert.equal(migrateLevel(JSON.parse(JSON.stringify(levelDemo("swords")))).objects.find(o=>o.type==="playerStart").blade,"sword");
console.log("PASS switch styles, preserve both magazines and reload PlayerStart");

await RAPIER.init();
const world = new RAPIER.World({x:0,y:-9.81,z:0});
const p=new Vector3(0,1,0), front=new Vector3(0,0,1);
const ray = new RAPIER.Ray(p,front);
const runner = new Runner();
Object.assign(runner,{active:true,hp:20,swing:.22});
for(const [target,x,z] of [["front",0,1.28],["rear",0,-1.28],["left",1.36,0],["covered",-1.35,0]]) {
  const body=world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x,1,z));
  body.userData={target};
  world.createCollider(RAPIER.ColliderDesc.capsule(.65,.25),body);
  registerTarget(target,()=>{},undefined,undefined,dir=>runner.shove(dir));
}
world.createCollider(RAPIER.ColliderDesc.cuboid(.08,1,.54).setTranslation(-.7,1,0));
world.step();
for(const fps of [10,30,60,120]) for(const style of ["sword","dual"]) {
  const hit=[];
  equipWeapon(loaded(style));
  const tick=()=>{
    stepRifle(1/fps);
    if(hand().firing) bladeContacts(world,ray,0xffffffff,p,front,style,r,h=>hit.push(h));
  };
  const move=technique=>{
    bladeMove(technique);
    tick();
    assert.ok(hand().firing);
    for(let i=0;hand().firing && i<2*fps;i++)tick();
    assert.equal(hand().firing,false);
  };
  move("spin");
  assert.deepEqual(hit.splice(0).map(h=>h.target).sort(),["front","left","rear"]);
  move("heavy");
  assert.deepEqual(hit.splice(0).map(h=>h.target),["front"]);
  // The pair has four cuts: across, down, back with both and both apart.
  for(const expected of style==="dual" ? [0,0,1,2] : [0,1,2]){
    move("light");
    assert.equal(r.attack,expected);
    assert.equal(hit.length,1);
    const contact=hit.pop();
    assert.equal(contact.target,"front");
    if (expected<2) assert.equal(Math.sign(contact.dir.x),expected===0 ? 1 : -1);
  }
  assert.equal(r.shots,0);
  setSawGuard(true);
  stepRifle(.12);
  assert.equal(blockMelee(p,new Vector3(0,1,-1)),false);
  assert.ok(blockMelee(p,front));
  assert.ok(hand().counterReady);
  pressTrigger();
  r.trigger=false;
  for(let i=0;i<fps;i++)tick();
  assert.equal(hit.length,1);
  assert.ok(r.blades.riposte);
  assert.ok(hit[0].damage>=50);
  setSawGuard(true);
  stepRifle(.34);
  assert.ok(blockMelee(p,front));
  assert.equal(hand().counterReady,false);
  setSawGuard(false);
  stepRifle(.17);
  move("kick");
  assert.equal(runner.swing,0);
  assert.equal(runner.hp,20);
  let dist=0;
  while(runner.shoveTime)dist+=runner.pushDistance(1/fps);
  assert.ok(Math.abs(dist-1.85)<.001);
}
// A body on the ground: two low cuts and a leap that ends the series. The
// heavy strike and a long gap leap at once, and a wall still protects it.
{
  const lying=new Group(), ends=[new Group(),new Group()];
  ends[0].position.set(0,.2,1); ends[1].position.set(.2,.2,1.5);
  lying.position.set(.1,.2,1.25);
  let prone=true;
  registerTarget("lying",()=>{},{surface:undefined,feet:new Vector3(),alive:()=>true,proneTorso:()=>prone ? {center:lying,ends} : undefined});
  const open=new RAPIER.World({x:0,y:0,z:0});
  for(const fps of [10,30,60,120]) {
    const cut=(technique,distance)=>{
      const hit=[];
      r.blades.scan=()=>prone ? {distance} : undefined;
      bladeMove(technique);
      let leaps=0;
      for(let i=0;i<3*fps && (!i || hand().firing);i++) {
        stepRifle(1/fps);
        if(hand().firing) bladeContacts(open,ray,0xffffffff,p,front,"sword",r,h=>hit.push(h));
        leaps=r.blades.slam ? 1 : leaps;
      }
      return {leaps,hits:hit.length,damage:hit[0]?.damage,down:hit[0]?.dir.y};
    };
    equipWeapon(loaded("sword"));
    const series=["light","light","light"].map(t=>cut(t,1.25));
    assert.deepEqual(series.map(s=>s.leaps),[0,0,1]);
    assert.deepEqual(series.map(s=>s.hits),[1,1,1]);
    assert.ok(series[2].damage>series[0].damage*2 && series.every(s=>s.down<-.9));
    equipWeapon(loaded("sword"));
    assert.equal(cut("heavy",1.25).leaps,1);
    equipWeapon(loaded("sword"));
    assert.equal(cut("light",2.6).leaps,1);
    prone=false;
    equipWeapon(loaded("sword"));
    assert.deepEqual(cut("heavy",1.25),{leaps:0,hits:0,damage:undefined,down:undefined});
    prone=true;
  }
  open.createCollider(RAPIER.ColliderDesc.cuboid(2,1,.05).setTranslation(0,1,.6));
  open.step();
  const blocked=[];
  equipWeapon(loaded("sword"));
  r.blades.scan=()=>({distance:1.25});
  bladeMove("heavy");
  for(let i=0;i<120;i++) { stepRifle(1/60); if(hand().firing) bladeContacts(open,ray,0xffffffff,p,front,"sword",r,h=>blocked.push(h)); }
  assert.equal(blocked.length,0);
  r.blades.scan=undefined;
  prone=false;
  open.free();
  console.log("PASS strikes at a body on the ground: two low cuts, the leap, reach and cover");
}
world.free();
for(const fps of [30,60,120]){
  const strike=(weapon,technique,metal)=>{
    equipWeapon(loaded(weapon));
    bladeMove(technique);
    stepRifle(1/fps);
    let t=0, pause=0;
    for(;hand().firing && t<2;t+=1/fps) {
      const before=r.sinceShot;
      stepRifle(1/fps);
      assert.ok(r.sinceShot>before);
      if(r.sinceShot===.46 && metal!==undefined){
        const contact=r.blades.connect(weapon,r.attack,metal);
        assert.equal(r.blades.connect(weapon,r.attack,metal),undefined);
        r.bite=pause=contact.pause;
      }
    }
    assert.ok(t<2);
    return {t,pause};
  };
  const miss=strike("sword","heavy");
  const chop=strike("sword","heavy",true);
  assert.ok(chop.t-miss.t>.05 && chop.t-miss.t<.14);
  assert.ok(chop.pause>strike("sword","light",true).pause);
  assert.ok(strike("sword","light",false).pause>strike("dual","light",false).pause);
  const victim=new Runner();
  Object.assign(victim,{active:true,hp:100,swing:.2});
  victim.wound(32,front,p,true);
  assert.equal(victim.swing,0);
  let dist=0;
  while(victim.shoveTime) dist+=victim.pushDistance(1/fps);
  assert.ok(Math.abs(dist-.26)<1e-6);
  victim.wound(10,front,p);
  assert.equal(victim.shoveTime,0);
}
// From a height the blade waits overhead and lands together with the feet,
// however far and at whatever frame rate the fall goes.
{
  const gravity=9.81*3, outward=[];
  for(const fps of [20,30,60,120]) for(const height of [2,6,20]) {
    const field=new RAPIER.World({x:0,y:0,z:0});
    const put=(name,x,z)=>{
      const body=field.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x,1,z));
      body.userData={target:name};
      field.createCollider(RAPIER.ColliderDesc.capsule(.5,.3).setCollisionGroups(1<<TARGET_GROUP<<16 | 0xffff),body);
      registerTarget(name,()=>{},{surface:undefined,feet:new Vector3(x,0,z),alive:()=>true,canKick:()=>true,kick:dir=>outward.push(dir.x*x+dir.z*z)});
    };
    put("ahead",0,1.2); put("behind",0,-1.6); put("covered",1.8,0); put("far",0,4);
    field.createCollider(RAPIER.ColliderDesc.cuboid(.05,1,.6).setTranslation(1.1,1,0));
    field.step();
    equipWeapon(loaded("sword"));
    r.blades.reset();
    outward.length=0;
    let y=height, v=0, landed=0, frozen=0;
    const hits=[];
    bladeMove("light");
    for(let i=0;i<4*fps && !hits.length;i++) {
      v-=gravity/fps; y=Math.max(0,y+v/fps);
      const grounded=y===0;
      if(grounded) landed++; else v=Math.min(v,0);
      r.blades.air=grounded ? undefined : (v+Math.sqrt(v*v+2*gravity*y))/gravity;
      r.blades.drop=height;
      const before=r.sinceShot;
      stepRifle(1/fps);
      if(i) assert.ok(r.blades.plunge);
      if(!grounded) { assert.ok(r.sinceShot<CUT_TIME,`cut in the air ${fps} ${height}`); if(before===r.sinceShot) frozen++; }
      bladeContacts(field,ray,0xffffffff,p,front,"sword",r,h=>hits.push(h));
    }
    assert.ok(landed && landed/fps<=.1,`late ${fps} ${height} ${landed}`);
    if(height===20) assert.ok(frozen/fps>.5,`no frozen pose ${frozen/fps}`);
    assert.deepEqual(hits.map(h=>h.target),["ahead","behind"]);
    assert.ok(hits[0].saw && !hits[1].saw && hits[0].damage>hits[1].damage*2);
    assert.ok(outward.length===2 && outward.every(d=>d>0));
    field.free();
  }
  r.blades.reset();
  equipWeapon(loaded("sword"));
  console.log("PASS strike from a height: frozen in the air, lands with the feet, throws everybody around");
}
// One early click per cut links the series without a return to guard. A
// single click settles back, and the guard interrupts only the recovery.
for(const fps of [30,60,120]) {
  equipWeapon(loaded("sword"));
  bladeMove("light");
  stepRifle(1/fps);
  const order=[r.attack];
  let low=1;
  for(let i=0;i<4*fps && hand().firing;i++) {
    const {serial}=r.blades, before=r.sinceShot;
    if(before>.6 && before<.7 && r.attack<2) bladeMove("light");
    stepRifle(1/fps);
    if(r.blades.serial!==serial) order.push(r.attack);
    if(order.length>1 && order.length<3) low=Math.min(low,r.blades.weight);
  }
  assert.deepEqual(order,[0,1,2]);
  assert.ok(low>.8,"series returned to guard "+low);
  for(let i=0;i<fps/2;i++) stepRifle(1/fps);
  assert.equal(r.blades.weight,0);
  bladeMove("light");
  stepRifle(1/fps);
  setSawGuard(true);
  while(r.sinceShot<.6) { stepRifle(1/fps); assert.ok(r.cooldown); }
  for(let i=0;i<fps*.35;i++) stepRifle(1/fps);
  assert.ok(r.guard>.75);
  setSawGuard(false);
  for(let i=0;i<fps/2;i++) stepRifle(1/fps);
}
console.log("PASS linked series, settling and guard cancel");
console.log("PASS impact resistance once per strike, misses, directional cuts and stagger");
console.log("PASS combos, spin once per target, cover, front guard, counter timing and push kick at 10/30/60/120 Hz");

// Walking with a drawn blade: it goes up before it reaches anybody, and comes down again.
{
  const { BladeClearance } = await import("../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/blade-clearance.ts");
  const clearance=new BladeClearance(), feet=new Vector3(0,0,30), at=new Vector3(0,0,20), ahead=new Vector3(0,0,1), open=()=>undefined;
  const leave=registerTarget("passer",()=>{},{feet,alive:()=>true,bystander:{}});
  for(const style of ["sword","dual"]) {
    at.z=20;
    let near=0;
    while(at.z<29.4) {
      at.z+=1.8/60;
      near=clearance.update(1/60,style,at,ahead,false,open);
      if(feet.z-at.z>2.3) assert.equal(near,0);
      if(feet.z-at.z<(style==="sword" ? 1.35 : 1)) assert.ok(near>.8,style+" still down at "+(feet.z-at.z).toFixed(2)+": "+near.toFixed(2));
    }
    // A strike needs the blade at once.
    for(let i=0;i<9;i++) near=clearance.update(1/60,style,at,ahead,true,open);
    assert.ok(near<.05);
    at.z=31.5;
    for(let i=0;i<90;i++) near=clearance.update(1/60,style,at,ahead,false,open);
    assert.ok(near<.05,"somebody behind does not matter");
  }
  leave();
  at.set(0,0,100);
  let wall=0;
  for(let i=0;i<60;i++) wall=clearance.update(1/60,"sword",at,ahead,false,()=>1);
  assert.ok(wall>.9,"a wall raises it as well");
  console.log("PASS the drawn blade is raised near people and walls");
}
