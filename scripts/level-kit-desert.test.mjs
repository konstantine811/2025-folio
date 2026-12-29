// node_modules/.bin/esbuild scripts/level-kit-desert.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import RAPIER from "@dimforge/rapier3d-compat";
import { Euler, MeshStandardMaterial, Quaternion, Vector3 } from "three";
import { DesertTracks, DesertTrail, trackFootfalls } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/desert-tracks.ts";
import { buildDesert, desertLayout, desertSettings, liftSpawn } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/desert.ts";
import { parseLevelFile } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-storage.ts";

await RAPIER.init();
assert.equal(desertSettings({resolution: 99999}).resolution,384);
assert.equal(desertSettings({spacing: -3}).spacing,8);
assert.equal(desertSettings({seed: NaN}).seed,2187);

for (const [x,y,z] of [[240,8,240],[98,4,53],[45,7,128]]) {
  const object = {id:"dunes",type:"desert",position:[-5,3,8],scale:[x,y,z],rotation:[0,.47,0],
    physics:"static",desert:desertSettings({seed:2026,wind:-52,resolution:96})};
  const doc = await parseLevelFile(new File([JSON.stringify({version:1,objects:[object]})],"test.json"));
  const field = buildDesert(x,z,doc.objects[0].desert);
  const {rows,cols,heights} = field;
  assert.deepEqual(heights,buildDesert(x,z,object.desert).heights);
  assert.notDeepEqual(heights,buildDesert(x,z,{...object.desert,seed:17}).heights);
  const shape = new RAPIER.Heightfield(rows,cols,new Float32Array(heights),{x,y,z});
  const rotation = new Quaternion().setFromEuler(new Euler(...object.rotation));
  const pos = {x:-5,y:3,z:8};
  for(let i=0;i<32;i++) {
    const px = pos.x + Math.sin(i*7.11)*.3*Math.min(x,z);
    const pz = pos.z + Math.cos(i*1.73)*.3*Math.min(x,z);
    const spawn = [px,0,pz];
    liftSpawn(spawn,object,field,1.3);
    const ray = new RAPIER.Ray({x:px,y:100,z:pz},{x:0,y:-1,z:0});
    const t = shape.castRay(ray,pos,rotation,200,true);
    assert.ok(t>0 && Math.abs(spawn[1]-1.3-(100-t))<.0001,"Mesh and heightfield must match between vertices");
  }
  const outside = [x*3,2,z*3], above = [-5,30,8];
  liftSpawn(outside,object,field,1.3);
  liftSpawn(above,object,field,1.3);
  assert.equal(outside[1],2);
  assert.equal(above[1],30);
}
console.log("PASS: Seed and JSON round trip, bounded resolution, 96 rotated ray hits, spawn clearance");

const terrain = {position:[3,1,-2], rotation:[0,.42,0], scale:[48,6,48]};
const field = buildDesert(48,48,{resolution:48});
const indices = field.geometry.index.array.slice();
const heights = field.heights.slice();
const tracks = new DesertTracks(field,terrain);
tracks.material = new MeshStandardMaterial();
const steps = Array.from({length:36},(_,i)=>{
  const v = new Vector3(i-18.5,0,.4).applyEuler(new Euler(...terrain.rotation));
  const point = [v.x+3,-100,v.z-2];
  liftSpawn(point,terrain,field,0);
  return new Vector3(...point);
});
const foot = steps[0].clone();
const leg = {
  foot:{getWorldPosition:v=>v.copy(foot).setY(foot.y+.1)},
  toe:{getWorldPosition:v=>v.copy(foot).setZ(foot.z+.15)},
  ground:foot.y, plant:1,
};
const solver = {surfaceSink:[0,0],rig:{legs:[leg]},ankleRest:.1};
const onPose = trackFootfalls([tracks]);
function query(x,z,fromY,length) {
  assert.equal(x,foot.x);
  assert.equal(z,foot.z);
  assert.ok(fromY>foot.y && fromY-length<foot.y);
  return {y:foot.y};
}
const root = foot.clone();
const frame = (offset,moving=true,grounded=true) => {
  root.z=steps[0].z+offset;
  onPose(solver,grounded,query,root,moving);
};
frame(-.4,true,false);
foot.y+=.3;
frame(-.35);
foot.copy(steps[0]);
assert.equal(tracks.stamp(foot.clone().setY(foot.y+1),foot,1),false);
// Start a stride, brake while the heel is still ahead, then move away.
frame(-.3);
frame(-.12);
frame(-.12,false);
frame(-.25);
frame(-.33);
assert.equal(tracks.group.children.length,0);
frame(-.3,false);
frame(-.29);
frame(-.12);
frame(-.2); // reverse before passing the heel
frame(-.21,false);
assert.equal(tracks.group.children.length,0);
frame(-.19);
frame(-.01);
assert.equal(tracks.group.children.length,0);
frame(.15);
const patch = tracks.group.children[0];
assert.ok(patch);
const proxy=tracks.createShadowGeometry();
assert.equal(patch.castShadow,false);
assert.equal(patch.receiveShadow,true);
assert.notDeepEqual(field.geometry.index.array,indices);
assert.deepEqual(proxy.index.array,indices);
assert.deepEqual(proxy.attributes.position.array,field.geometry.attributes.position.array);
const colors = patch.geometry.attributes.color.array;
const lowest = mesh => mesh.geometry.attributes.color.array.reduce((a,b)=>Math.min(a,b),1);
const settle = (...tiles) => { for(let i=0;i<20;i++) for(const t of tiles) t.advance(1/60); };
assert.equal(lowest(patch),1);
const initial = patch.geometry.attributes.position.array.slice();
tracks.advance(.04);
const first = lowest(patch);
assert.ok(first<1 && first>.98);
assert.notDeepEqual(initial,patch.geometry.attributes.position.array);
tracks.advance(.04);
assert.ok(lowest(patch)<first);
settle(tracks);
assert.equal(tracks.group.children[0],patch);
assert.ok(colors.some(c=>c<.98) && colors.some(c=>c>1.003));
assert.ok(colors.every(c=>c>.96 && c<1.01),"Dry sand retains its base color");
frame(.15,false);
assert.equal(tracks.group.children[0],patch);
for(const p of steps.slice(1)) assert.ok(tracks.stamp(p,p.clone().setZ(p.z+.15),1));
settle(tracks);
assert.ok(tracks.group.children.includes(patch));
tracks.advance(3);
assert.equal(tracks.group.children.length,36,"A burst of steps must not evict earlier tracks");
assert.deepEqual(proxy.index.array,indices);
assert.ok(tracks.group.children.every(m=>m.receiveShadow && !m.castShadow));
tracks.advance(7.5);
assert.equal(tracks.group.children.length,35,"Each step has its own clock");
tracks.advance(.3);
assert.equal(tracks.group.children.length,0);
assert.ok(!tracks.group.children.includes(patch));
const firstCell = (24*48+5)*6;
assert.deepEqual(field.geometry.index.array.slice(firstCell,firstCell+6),indices.slice(firstCell,firstCell+6));
assert.deepEqual(field.heights,heights);
assert.deepEqual(proxy.index.array,indices);
proxy.dispose();
tracks.clear();
assert.equal(tracks.group.children.length,0);
assert.deepEqual(field.geometry.index.array,indices);

// A step must load over successive frames, including after a render hitch.
for (const dt of [1/120, 1/60, 1/30, 1/15, .19]) {
  assert.ok(tracks.stamp(foot,foot.clone().setZ(foot.z+.15),1));
  const patch = tracks.group.children[0];
  const depth = [0];
  for (let frame=0; frame<Math.max(5,Math.ceil(.3/dt)); frame++) {
    tracks.advance(dt);
    depth.push(1-lowest(patch));
  }
  const full = depth.at(-1);
  assert.ok(full > .02 && depth[1] > 0 && depth[1] <= full*.251);
  for (let i=1; i<depth.length; i++) {
    const change = (depth[i]-depth[i-1])/full;
    assert.ok(change >= 0 && change <= .251, "Smooth pressure at dt=" + dt);
  }
  tracks.clear();
}
console.log("PASS: gradual footprint pressure through long frames");

// A settled foot compresses the ground once. A hover, pivot or lift
// releases pressure without spending the permanent walking trail budget.
const stanceTrail = new DesertTrail(field.settings);
stanceTrail.register(tracks);
const stance = trackFootfalls([stanceTrail]);
const stand = (n,grounded=true,moving=false) => {
  for(let i=0;i<n;i++) {
    stance(solver,grounded,query,root,moving,1/60);
    stanceTrail.advance(1/60);
  }
};
stand(1,true,true);
assert.equal(tracks.group.children.length,0);
stand(1);
const loaded = tracks.group.children[0];
assert.ok(loaded && lowest(loaded)<1 && lowest(loaded)>.97,"First frame of the stop already presses the sand");
assert.ok(solver.surfaceSink[0]>0 && solver.surfaceSink[0]<.001);
const initialDepth = solver.surfaceSink[0];
const initialTone = lowest(loaded);
stand(11);
assert.equal(tracks.group.children[0],loaded);
assert.ok(solver.surfaceSink[0]>initialDepth && solver.surfaceSink[0]<.009);
assert.ok(lowest(loaded)<initialTone && lowest(loaded)>.75,"Pressure builds gradually");
stand(18);
assert.ok(loaded && solver.surfaceSink[0]>.013);
assert.equal(solver.surfaceSink[1],0);
stand(750);
assert.equal(tracks.group.children[0],loaded);
stand(1,false);
assert.equal(tracks.group.children.length,0);
stand(29,false);
assert.ok(solver.surfaceSink[0]<.0001);
assert.deepEqual(field.geometry.index.array,indices);
stand(30);
assert.ok(lowest(tracks.group.children[0])<.9);
const restingPatch=tracks.group.children[0];
stand(1,true,true);
assert.equal(tracks.group.children[0],restingPatch);
stand(1);
assert.equal(tracks.group.children[0],restingPatch,"Return to same stance after a tap");
stand(1,false);
assert.deepEqual(field.geometry.index.array,indices);
// Independent of frame rate, a planted foot and its shadow settle together.
for (const fps of [30,60,120]) {
  const trail = new DesertTrail(field.settings);
  trail.register(tracks);
  const update = trackFootfalls([trail]);
  solver.surfaceSink.fill(0);
  const press = dt => {
    update(solver,true,query,root,false,dt);
    trail.advance(dt);
  };
  let depth=0, tone=1;
  for(let i=0;i<fps/2;i++) {
    press(1/fps);
    const nextTone=lowest(tracks.group.children[0]);
    assert.ok(solver.surfaceSink[0]>=depth && nextTone<=tone);
    depth=solver.surfaceSink[0];
    tone=nextTone;
    if(i+1===fps/5) assert.ok(depth>.006 && depth<.008);
  }
  assert.ok(Math.abs(depth-trail.sink)<1e-6);
  tracks.clear();
}
console.log("PASS: Immediate and gradual stance at 30, 60 and 120 FPS");
// Physics can lead the locomotion flag by one frame.
const delayedTrail = new DesertTrail(field.settings);
delayedTrail.register(tracks);
const delayed = trackFootfalls([delayedTrail]);
for (let i=0;i<32;i++) {
  delayed(solver,true,query,root,false,1/60);
  tracks.advance(1/60);
}
const beforeMove = tracks.group.children[0];
assert.ok(beforeMove);
root.z+=.1;
foot.z+=.1;
delayed(solver,true,query,root,false,1/60);
assert.equal(tracks.group.children[0],beforeMove);
const oldTone=lowest(beforeMove);
for(let i=0;i<14;i++) {
  root.z+=.02;
  delayed(solver,true,query,root,true,1/60);
  delayedTrail.advance(1/60);
  assert.equal(tracks.group.children[0],beforeMove,"Keep the same geometry through confirmation");
  assert.ok(lowest(beforeMove)<.98,"Sand must never become flat between stance and step");
}
assert.ok(lowest(beforeMove)>oldTone,"Contact shadow eases off");
delayedTrail.advance(field.settings.trackDelay+field.settings.trackFade);
assert.equal(tracks.group.children.length,0);
assert.deepEqual(field.geometry.index.array,indices);
// A completed step underneath a standing foot must survive release.
assert.ok(delayedTrail.stamp(foot,foot.clone().setZ(foot.z+.15),1));
settle(tracks);
const previousTone=lowest(tracks.group.children[0]);
assert.ok(delayedTrail.stamp(foot,foot.clone().setZ(foot.z+.15),1,true));
settle(tracks);
assert.ok(lowest(tracks.group.children[0])<previousTone);
delayedTrail.release(1);
assert.equal(lowest(tracks.group.children[0]),previousTone);
tracks.clear();
console.log("PASS: Smooth contact, delayed movement flag, continuous stance-to-step transition and preserved walking tracks");
console.log("PASS: Settling, soft support, stable stance, lift and departure");
tracks.material.dispose();
field.geometry.dispose();
console.log("PASS: Foot contact, cancelled strides, reversal, airborne rejection, dry relief, idle, independent lifetimes and terrain restoration");

const endless = {...terrain, scale:[96,6,112], desert:{infinite:1,resolution:96,trackDepth:40,trackRim:20,trackSize:125,trackDelay:1}};
const layout = desertLayout(endless);
assert.equal(desertLayout(terrain).radius,0);
assert.equal(layout.radius,2);
assert.deepEqual(layout.locate(new Vector3(...layout.tile(-51,36).position)),[-51,36]);
assert.equal(desertSettings({trackDelay:999}).trackDelay,60);
assert.equal(desertSettings({trackCount:0}).trackDelay,0);
assert.equal(desertSettings({trackCount:32}).trackDelay,8);
const makeTile = (x,z) => buildDesert(layout.width,layout.depth,layout.settings,x,z);
const left = makeTile(-2,1), right = makeTile(-1,1), next = makeTile(-2,2);
const {cols,rows} = left;
function seam(a,i,b,j) {
  assert.equal(a.geometry.attributes.position.getY(i),b.geometry.attributes.position.getY(j));
  assert.deepEqual(new Vector3().fromBufferAttribute(a.geometry.attributes.normal,i),
                   new Vector3().fromBufferAttribute(b.geometry.attributes.normal,j));
}
for(let r=0;r<=rows;r++) seam(left,r*(cols+1)+cols,right,r*(cols+1));
for(let c=0;c<=cols;c++) seam(left,rows*(cols+1)+c,next,c);
const tile = layout.tile(-2,1);
const onSand = x => {
  const point = new Vector3(x,0,.35).applyEuler(new Euler(...tile.rotation)).add(new Vector3(...tile.position)).toArray();
  point[1]=-100;
  liftSpawn(point,tile,left,0);
  return new Vector3(...point);
};
const edge=onSand(layout.width/2-.01), inland=onSand(1.2);
const a=new DesertTracks(left,tile), b=new DesertTracks(right,layout.tile(-1,1));
a.material=b.material=new MeshStandardMaterial();
const trail=new DesertTrail(layout.settings);
trail.register(a);
const removeRight=trail.register(b);
assert.ok(trail.stamp(edge,edge.clone().setZ(edge.z+.15),1));
assert.ok(a.group.children.length && b.group.children.length);
settle(trail);
const tones = a.group.children.flatMap(mesh=>Array.from(mesh.geometry.attributes.color.array));
assert.ok(tones.some(t=>t<.94) && tones.some(t=>t>1.02));
removeRight();
b.clear();
const detachAgain=trail.register(b);
assert.ok(b.group.children.length);
assert.ok(trail.stamp(inland,inland.clone().setZ(inland.z+.15),-1));
assert.ok(b.group.children.length);
settle(trail);
assert.ok(b.group.children.length);
trail.advance(1.5);
const duringFade = b.group.children.map(mesh=>mesh.geometry.attributes.color.array.slice());
detachAgain();
b.clear();
const detachFading=trail.register(b);
assert.deepEqual(b.group.children.map(mesh=>mesh.geometry.attributes.color.array),duringFade);
detachFading();
b.clear();
trail.advance(2);
assert.ok(a.group.children.length,"Younger track is still fading");
trail.advance(1);
assert.equal(a.group.children.length,0);
b.clear();
trail.register(b);
assert.equal(b.group.children.length,0);
assert.equal(new DesertTrail(desertSettings({trackDelay:0})).stamp(edge,inland,1),false);
a.clear();
b.clear();
a.material.dispose();
for(const t of [left,right,next]) t.geometry.dispose();
console.log("PASS: Rotated streaming coordinates, seamless edges, split footprints, timed replay and expiry while unloaded");

const saved = {version:1,objects:[{...endless,id:"infinite",type:"desert",physics:"static"}]};
const parsed = await parseLevelFile(new File([JSON.stringify(saved)],"infinite.json"));
assert.deepEqual(desertSettings(parsed.objects[0].desert),layout.settings);

// Compare the same vertices midway through a gust blowing in opposite directions.
assert.equal(desertSettings({}).trackFade,3);
assert.equal(desertSettings({trackFade:99}).trackFade,60);
assert.equal(desertSettings({trackFade:0}).trackFade,1);
for (const [wind,trackFade] of [[0,4],[180,4],[0,60]]) {
  const sand = buildDesert(48,48,{resolution:48,wind,trackFade,trackDelay:1});
  const obj = {...terrain,rotation:[0,0,0],position:[0,0,0]};
  const ground = x => {
    const point=[x,-100,.5];
    liftSpawn(point,obj,sand,0);
    return new Vector3(...point);
  };
  const heel=ground(.43), nextHeel=ground(2.43);
  const marks=new DesertTracks(sand,obj);
  marks.material=new MeshStandardMaterial();
  const step = p => marks.stamp(p,p.clone().setX(p.x+.15),1);
  assert.ok(step(heel));
  settle(marks);
  const firstMesh=marks.group.children[0];
  const {color,position}=firstMesh.geometry.attributes;
  const original=color.array.slice();
  marks.advance(1-1/3);
  assert.ok(step(nextHeel));
  marks.advance(trackFade/2);
  let upwind=0,downwind=0;
  for(let i=0;i<color.count;i++) {
    const before=1-original[3*i];
    if(before<.005) continue;
    const ratio=(1-color.getX(i))/before;
    const offset=(position.getX(i)*48-.5)*(wind===0 ? 1 : -1);
    if(offset<-.045 && ratio<.45) upwind++;
    if(offset>.045 && ratio>.55) downwind++;
  }
  assert.ok(upwind>3 && downwind>3,"Wind fills the upwind side first");
  marks.advance(trackFade/2-.1);
  assert.ok(marks.group.children.includes(firstMesh));
  marks.advance(.11);
  assert.ok(!marks.group.children.includes(firstMesh));
  assert.equal(marks.group.children.length,1);
  marks.clear();
  marks.material.dispose();
  sand.geometry.dispose();
}
console.log("PASS: Directional sand fill in both wind directions, duration and cleanup");

// Begin walking after a 180° turn. The animation has already swung the
// heels sideways before the controller publishes movement.
const turnField=buildDesert(48,48,{resolution:48});
const turnTile=new DesertTracks(turnField,terrain);
turnTile.material=new MeshStandardMaterial();
const turnTrail=new DesertTrail(turnField.settings);
turnTrail.register(turnTile);
const pose=trackFootfalls([turnTrail]);
const origin=steps[10].clone();
const turnRoot=origin.clone();
const heels=[-.16,.16].map(offset=>{
  const point=[origin.x+offset,-100,origin.z];
  liftSpawn(point,terrain,turnField,0);
  return new Vector3(...point);
});
const turnedHeels=heels.map(h=>{
  const point=[h.x+.08,-100,h.z];
  liftSpawn(point,terrain,turnField,0);
  return new Vector3(...point);
});
const toes=heels.map(h=>h.clone().setZ(h.z+.15));
const rig={legs:heels.map((h,i)=>({
  foot:{getWorldPosition:v=>v.copy(h).setY(h.y+.1)},
  toe:{getWorldPosition:v=>v.copy(toes[i])},
  ground:h.y,plant:1,
}))};
const turnSolver={rig,surfaceSink:[0,0],ankleRest:.1};
function turnFrame(z,moving,yaw=0,turnActive=false) {
  turnRoot.z=origin.z+z;
  pose(turnSolver,true,x=>({y:heels.find(h=>h.x===x).y}),turnRoot,moving,1/60,yaw,turnActive);
  turnTrail.advance(1/60);
}
function recorded() {
  const contacts=[];
  const off=turnTrail.register({stamp:(h,t,side,id)=>contacts.push({h:h.clone(),t:t.clone(),side,id})});
  off();
  return contacts;
}
for(let i=0;i<30;i++) turnFrame(0,false);
const originals=recorded();
assert.equal(originals.length,2);
for(let i=0;i<2;i++) {
  heels[i].copy(turnedHeels[i]);
  rig.legs[i].ground=heels[i].y;
  toes[i].copy(heels[i]).z-=.15;
}
turnFrame(0,false);
turnFrame(-.04,true);
turnFrame(0,false);
assert.equal(recorded().filter(p=>p.id>0).length,0,"Cancelled turn must not leave a walking print");
assert.equal(recorded().filter(p=>p.id<0).length,2,"Both feet start loading on the first stopped frame");
for(let i=0;i<30;i++) turnFrame(0,false);
const plantedPair=recorded();
assert.equal(plantedPair.length,2);
for(let i=0;i<2;i++) {
  heels[i].copy(originals[i].h);
  rig.legs[i].ground=heels[i].y;
  toes[i].copy(heels[i]).x+=.15;
}
turnFrame(.01,false);
turnFrame(.05,true);
turnFrame(.18,true);
turnFrame(.30,true);
const pair=recorded();
assert.equal(pair.length,2);
for(const {h,t,side,id} of pair) {
  const planted=plantedPair.find(p=>p.side===side);
  assert.ok(id>0);
  assert.deepEqual(h,planted.h);
  assert.deepEqual(t,planted.t);
}
// No translation at all: one foot pivots and the other stays planted.
// Let the previous walking history expire while both feet are loaded.
for(let i=0;i<35;i++) turnFrame(.30,false);
turnTrail.advance(12);
const beforePivot=recorded();
assert.equal(beforePivot.length,2);
const stationary=beforePivot.find(p=>p.side===-1);
const originalPivot=beforePivot.find(p=>p.side===1);
for(let i=1;i<=20;i++) {
  const yaw=i*Math.PI/40;
  toes[0].copy(heels[0]).add(new Vector3(.15*Math.cos(yaw),0,-.15*Math.sin(yaw)));
  turnFrame(.30,false,yaw,true);
  const contacts=recorded();
  assert.equal(contacts.length,2,"No extra impressions in the middle of the turn");
  assert.deepEqual(contacts.find(p=>p.side===1).t,originalPivot.t);
}
for(let i=0;i<35;i++) turnFrame(.30,false,Math.PI/2);
const afterPivot=recorded();
assert.equal(afterPivot.length,3);
const oldPivot=afterPivot.find(p=>p.id>0);
assert.deepEqual(oldPivot.h,originalPivot.h);
assert.deepEqual(oldPivot.t,originalPivot.t);
assert.deepEqual(afterPivot.find(p=>p.side===-1),stationary);
assert.deepEqual(afterPivot.find(p=>p.side===1 && p.id<0).t,toes[0]);
turnTrail.advance(12);
assert.equal(recorded().length,2,"Wind clears only the old pivot");
// A direct yaw change without an animation clip also preserves both prints.
const beforeYaw=recorded();
for(let i=0;i<2;i++) {
  heels[i].copy(turnedHeels[i]);
  rig.legs[i].ground=heels[i].y;
  toes[i].copy(heels[i]).x-=.15;
}
for(let i=0;i<35;i++) turnFrame(.30,false,Math.PI);
const afterYaw=recorded();
assert.equal(afterYaw.length,4);
for(const {h,t,side} of beforeYaw) {
  const saved=afterYaw.find(p=>p.side===side && p.id>0);
  assert.deepEqual(saved.h,h);
  assert.deepEqual(saved.t,t);
}
console.log("PASS: Stationary turn retains the old contact, skips intermediate poses and preserves the supporting foot");
turnTile.clear();
turnField.geometry.dispose();
turnTile.material.dispose();
console.log("PASS: Both heel and toe anchors survive a turn, without duplicate or cancelled prints");

saved.objects[0].desert={...saved.objects[0].desert,trackFade:60};
const longFade=await parseLevelFile(new File([JSON.stringify(saved)],"long-fade.json"));
assert.equal(desertSettings(longFade.objects[0].desert).trackFade,60);
console.log("PASS: 60-second wind erosion and level round trip");

// Long runs keep their timestamps, but do not need meshes for the entire route.
const route = buildDesert(160,160,{resolution:160,trackDelay:60,trackFade:60});
const routeTracks = new DesertTracks(route,{position:[0,0,0],rotation:[0,0,0],scale:[160,6,160]});
routeTracks.material=new MeshStandardMaterial();
const routeTrail = new DesertTrail(route.settings);
routeTrail.register(routeTracks);
const places=Array.from({length:121},(_,i)=>{
  const point=[.5,-100,i-59.5];
  liftSpawn(point,{position:[0,0,0],rotation:[0,0,0],scale:[160,6,160]},route,0);
  return new Vector3(...point);
});
for(const heel of places) {
  assert.ok(routeTrail.stamp(heel,heel.clone().setZ(heel.z+.15),1));
  routeTrail.advance(.25,heel);
  assert.ok(routeTracks.group.children.length<=25,"Distant patches are released");
}
const routeIndex=route.geometry.index.array;
const initialCell=((20*160)+80)*6;
const initialIndex=()=>routeIndex[initialCell];
assert.notEqual(initialIndex(),0);
routeTrail.advance(45,places[0]);
assert.equal(initialIndex(),0,"Returning while the timer runs restores the old print");
assert.equal(routeTracks.group.children.length,8,"First frame restores the nearest batch");
routeTrail.advance(1/60,places[0]);
assert.equal(routeTracks.group.children.length,16);
routeTrail.advance(1/60,places[0]);
assert.equal(routeTracks.group.children.length,20,"Restore remaining contacts without duplicates");
routeTrail.advance(.1,places.at(-1));
assert.notEqual(initialIndex(),0);
routeTrail.advance(46,places[0]);
assert.notEqual(initialIndex(),0,"Expired prints cannot reappear after return");
routeTrail.advance(60,places[0]);
assert.equal(routeTracks.group.children.length,0);
routeTracks.clear();
routeTracks.material.dispose();
route.geometry.dispose();
console.log("PASS: Long route, bounded local geometry, timed return and complete cleanup");
