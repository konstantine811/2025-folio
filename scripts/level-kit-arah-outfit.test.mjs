// node_modules/.bin/esbuild scripts/level-kit-arah-outfit.test.mjs --bundle --platform=node --format=esm | node --input-type=module
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import RAPIER from "@dimforge/rapier3d-compat";
import { AnimationMixer, Box3, Group, Matrix4, PerspectiveCamera, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { dressPilot, desertOutfit, fieldModel } from "../src/components/page-partials/pages/experimental/three-scenes/games/arah/field-armor.ts";
import { HipDrape } from "../src/components/page-partials/pages/experimental/three-scenes/games/arah/hip-drape.ts";
import { WindExposure } from "../src/components/page-partials/pages/experimental/three-scenes/games/arah/field-wind.ts";
import { SCENERY_GROUPS } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/physics-layers.ts";

const loader = new GLTFLoader().register(() => ({name:"EXT_texture_webp", loadTexture:async()=>new Texture()}));
const load = data => loader.parseAsync(new Uint8Array(data).buffer, "");
const { scene: deck, animations: original } = await load(readFileSync("public/3d-models/obrii/pilot.glb"));
const bytes = readFileSync("public" + fieldModel);
assert.ok(bytes.length < 3100000);
const {scene, animations} = await load(bytes);
const pilot = clone(scene);
const root = new Group();
root.scale.setScalar(.92);
root.add(pilot);
const head = pilot.getObjectByName("Portrait");
const deckFace = deck.getObjectByName("Portrait");
assert.deepEqual(head.geometry.attributes.position.array, deckFace.geometry.attributes.position.array);
assert.deepEqual(head.geometry.attributes.uv.array, deckFace.geometry.attributes.uv.array);
assert.equal(head.parent.name, deckFace.parent.name);
assert.equal(deck.getObjectByName("FacialHair"), undefined);
const hair = pilot.getObjectByName("FacialHair");
assert.equal(hair.parent, head);
const shared = hair.geometry;
assert.ok(shared.index.count / 3 <= 350);
assert.ok((shared.index.count + head.geometry.index.count - deckFace.geometry.index.count) / 3 <= 300);
assert.ok(hair.material.transparent && hair.material.map);
assert.ok(head.visible && deck.getObjectByName("Helmet").visible);
assert.equal(pilot.getObjectByName("Helmet"), undefined);
const pieces = pilot.children.filter(n=>n.isSkinnedMesh);
assert.equal(pieces.length,12);
assert.equal(pilot.getObjectByName("Mask"),undefined);
function influences(name) {
  const {geometry, skeleton} = pilot.getObjectByName(name);
  const {skinIndex,skinWeight} = geometry.attributes;
  const joints = new Set();
  for(let i=0; i<skinIndex.array.length; i++){
    if(skinWeight.array[i]) joints.add(skeleton.bones[skinIndex.array[i]].name);
  }
  return joints;
}
assert.deepEqual(influences("Hood"),new Set(["mixamorigHead","mixamorigNeck","mixamorigSpine2"]));
for(const side of ["Left","Right"]){
  for(const part of ["Foot","ToeBase","Leg"]) assert.ok(influences("Boots").has("mixamorig"+side+part));
}
for (const clip of original) {
  const tracks=animations.find(a=>a.name===clip.name).tracks;
  assert.deepEqual(tracks.map(t=>[t.name,t.times,t.values]),clip.tracks.map(t=>[t.name,t.times,t.values]));
}
const restore = dressPilot(pilot, desertOutfit);
const suit = pilot.getObjectByName("ArahOutfit");
assert.notEqual(hair.geometry, shared);
assert.ok(hair.material.forceSinglePass && !hair.material.depthWrite);
const camera = new PerspectiveCamera(48, 1, .01, 20);
const viewHair = (distance, dt, heading = 0, strength = 1) => {
  camera.position.set(0, .02, .14 + distance);
  head.localToWorld(camera.position);
  suit.hair.update(camera, dt, heading, strength);
};
viewHair(-1, 1/60);
assert.ok(!hair.visible, "Rear camera skips the cards");
viewHair(5, 1/60);
assert.ok(!hair.visible, "Far camera uses the portrait alone");
viewHair(2, 1/60);
assert.ok(hair.visible && hair.geometry.drawRange.count === hair.userData.silhouette);
assert.ok(hair.userData.silhouette > 0 && hair.userData.silhouette < shared.index.count);
viewHair(.5, 1/60);
assert.equal(hair.geometry.drawRange.count, shared.index.count);
assert.deepEqual(hair.geometry.attributes.color.array, shared.attributes.color.array);

// Freeze the entire skeleton so walking or idle motion cannot pass a wind test.
const { position: roots, uv: fibers } = shared.attributes;
const tips = Array.from({ length: roots.count }, (_,i) => i).filter(i => fibers.getY(i) === 1);
const chin = tips.find(i => fibers.getX(i) > .5 && Math.abs(roots.getX(i)) < .01 && roots.getY(i) < -.05);
const jaw = tips.find(i => fibers.getX(i) > .5 && roots.getX(i) > .06);
const whisker = tips.find(i => fibers.getX(i) < .5 && roots.getX(i) > .089);
const offset = i => hair.geometry.attributes.position.getX(i) - roots.getX(i);
for (const fps of [30, 60, 120]) {
  const samples = (heading, wind) => {
    const values = [];
    for (let j=0; j<4*fps; j++) {
      viewHair(.5, 1/fps, heading, wind);
      if (j>fps/2) values.push([offset(chin), offset(jaw), offset(whisker)]);
    }
    return values;
  };
  const breeze = samples(0, 1);
  const range = a => Math.max(...a) - Math.min(...a);
  const travel = range(breeze.map(a => a[0]));
  assert.ok(travel > .0016 && travel > range(breeze.map(a => a[1])), "Chin moves more than cheeks");
  assert.ok(range(breeze.map(a => a[2])) > .001, "Whiskers flutter at rest");
  assert.ok(breeze.every(a => a[0]<0) && samples(Math.PI, 1).every(a => a[0]>0), "Reversing gusts");
  // The wind clock keeps running, so compare whole gusts rather than
  // assuming both samples include an identical peak.
  const meanDrift = rows => rows.reduce((sum, a) => sum + Math.abs(a[0]), 0) / rows.length;
  const ratio = meanDrift(samples(0, .48)) / meanDrift(breeze);
  assert.ok(ratio > .25 && ratio < .75, "Lighter open-country wind");
  assert.ok(samples(0, 0).flat().every(x => Math.abs(x)<.00001), "Still air lets all tips settle");
}
console.log("PASS: idle beard and moustache gusts, direction and still air at 30, 60 and 120 Hz");

await RAPIER.init();
const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
const probe = new Group();
const wind = new WindExposure(world, RAPIER, 0);
const block = (x,y,z) => world.createCollider(RAPIER.ColliderDesc.cuboid(.1,1,1)
  .setTranslation(x,y,z).setCollisionGroups(SCENERY_GROUPS));
block(-.5,1.6,0);
block(-.5,1.6,3).setSensor(true);
block(0,4,6);
world.step();
probe.position.set(0,1.6,3);
assert.equal(wind.update(probe,1/60),1,"Sensors let the wind through");
probe.position.z = 6;
assert.ok(wind.update(probe,1/60) < .2, "Overhead cover");
probe.position.z = .9;
assert.equal(wind.update(probe,1/60),0,"Upwind wall");
assert.equal(new WindExposure(world,RAPIER,Math.PI).update(probe,1/60),1,"Downwind wall");
probe.position.z = 1.2;
const fade = Array.from({length:60}, () => wind.update(probe,1/60));
assert.ok(fade.some(v => v>0 && v<.2) && fade.at(-1)>.98,"Smooth exit from cover");
world.free();
console.log("PASS: wind exposure behind cover and on open ground");

const source = pilot.getObjectByName("Drape");
// The field kit shares one material; the fitted boots bring their own maps.
const boots = pilot.getObjectByName("Boots");
assert.deepEqual(suit.material, [source.material, boots.material]);
assert.notEqual(boots.material, source.material);
assert.deepEqual(suit.geometry.groups.map(g=>[g.start+g.count,g.materialIndex]),
  [[suit.geometry.index.count-boots.geometry.index.count,0],[suit.geometry.index.count,1]]);
assert.equal(suit.skeleton, pilot.getObjectByName("Tunic").skeleton);
assert.ok(source.visible===false && scene.getObjectByName("Drape").visible);
assert.ok(suit.material.every(m=>m.map && m.roughnessMap && m.metalnessMap && m.normalMap));
assert.ok(pieces.every(piece=>suit.material.includes(piece.material) && !piece.visible));
assert.equal(suit.geometry.index.count+source.geometry.index.count,
  pieces.reduce((sum,piece)=>sum+piece.geometry.index.count,0));
const triangles = (source.geometry.index.count+suit.geometry.index.count)/3;
assert.ok(triangles<24500);
assert.deepEqual(suit.skeleton.bones.map(b=>b.name),deck.getObjectByName("ObriiPilot").skeleton.bones.map(b=>b.name));
const weights = suit.geometry.attributes.skinWeight;
for(let i=0; i<weights.count; ++i) {
  assert.ok(Math.abs(weights.getX(i)+weights.getY(i)+weights.getZ(i)+weights.getW(i)-1)<1e-5);
}
console.log("PASS preserved portrait, rig and clips, isolated deck, 12 wardrobe pieces,",triangles,"triangles,",bytes.length,"bytes");
const mixer = new AnimationMixer(pilot);
const beltIndex = source.skeleton.bones.findIndex(b=>b.name==="mixamorigHips");
const bone = source.skeleton.bones[beltIndex], inverse = source.skeleton.boneInverses[beltIndex];
const rest = source.geometry.attributes.position;
const p = new Vector3(), expected = new Vector3(), belt = new Matrix4();
// The portrait is rigid, while the inner collar is part of the skinned tunic.
// Match the upper edge in bind space first, including duplicates at the UV seam.
const tunic = pilot.getObjectByName("Tunic");
const collar = tunic.geometry.attributes;
const headJoint = tunic.skeleton.bones.indexOf(head.parent);
const face = head.geometry.attributes.position;
const seam = [];
for (let i=0; i<collar.position.count; i++) {
  if (collar.skinIndex.getX(i)!==headJoint || collar.skinWeight.getX(i)!==1) continue;
  p.fromBufferAttribute(collar.position,i).applyMatrix4(tunic.skeleton.boneInverses[headJoint]);
  let j=0;
  while (j<face.count && p.distanceTo(expected.fromBufferAttribute(face,j))>1e-6) j++;
  assert.ok(j<face.count,"Collar must meet the portrait");
  seam.push([i,j]);
}
assert.equal(new Set(seam.map(([,j])=>j)).size,44,"Complete neckline");
function checkNeck() {
  for (const [i,j] of seam) {
    tunic.getVertexPosition(i,p).applyMatrix4(tunic.matrixWorld);
    expected.fromBufferAttribute(face,j).applyMatrix4(head.matrixWorld);
    assert.ok(p.distanceTo(expected)<1e-5,"Neck separated from the animated portrait");
  }
}
const pin = Array.from({length: rest.count},(_,i)=>i).find(i=>rest.getY(i)>1.1);
const hem = Array.from({length:rest.count},(_,i)=>i).sort((a,b)=>rest.getY(a)-rest.getY(b))[0];
const hood = pilot.getObjectByName("Hood").geometry.attributes.position;
const fitted = suit.geometry.attributes.position;
const originalPositions = fitted.array.slice();
// Find the free corners by position, independent of export order and UV splits.
function nearest(x,y,z) {
  const target = new Vector3(x,y,z);
  let best = Infinity, id = -1;
  for (let i=0; i<hood.count; i++) {
    const distance = target.distanceToSquared(p.fromBufferAttribute(hood,i));
    if (distance<best) { best=distance; id=i; }
  }
  return id;
}
const cheek = nearest(.11,1.715,-.1), nape = nearest(0,1.72,.14);
function checkHood() {
  const [range] = fitted.updateRanges;
  assert.equal(range.count,hood.count*3);
  const start = range.start/3;
  for (let i=0; i<hood.count; i++) {
    const distance = p.fromBufferAttribute(fitted,start+i).distanceTo(expected.fromBufferAttribute(hood,i));
    assert.ok(distance < .035,"Hood stayed close to the pilot");
    if (hood.getY(i)<1.61 || hood.getY(i)>1.878) assert.equal(distance,0,"Scarf and crown anchors");
  }
  return [fitted.getX(start+cheek), fitted.getZ(start+nape)];
}
function move(fps, heading, name, moving=false) {
  const cloth = new HipDrape(source);
  root.add(cloth.mesh);
  root.position.setScalar(0);
  root.rotation.y=0;
  const clip=animations.find(a=>a.name===name);
  mixer.stopAllAction();
  mixer.clipAction(clip).play();
  const pos=cloth.mesh.geometry.attributes.position;
  const front=[],back=[];
  let min=Infinity, max=-Infinity, length=0, beard=0, moustache=0;
  for(let j=0; j<=fps*2; j++) {
    const t=j/fps;
    if (moving) {
      root.position.z=t*4.4;
      root.rotation.y=t>1? (t-1)*Math.PI:0;
      mixer.setTime(t);
    } else mixer.setTime(.1);
    root.updateMatrixWorld(true);
    checkNeck();
    viewHair(.45, 1/fps, heading);
    const { position, uv } = shared.attributes;
    for (let i=0; i<position.count; i++) {
      const drift = p.fromBufferAttribute(position,i)
        .distanceTo(expected.fromBufferAttribute(hair.geometry.attributes.position,i));
      if (uv.getY(i)===0) assert.equal(drift,0,"Hair roots stay on the moving portrait");
      assert.ok(drift<=.00301,"No runaway strands");
      if (uv.getX(i)<.5) moustache=Math.max(moustache,drift);
      else beard=Math.max(beard,drift);
    }
    suit.hood.update(1/fps,heading);
    const [side,depth]=checkHood();
    if(t>.5){front.push(side);back.push(depth);}
    cloth.update(1/fps,heading);
    assert.ok(pos.array.every(Number.isFinite));
    expected.fromBufferAttribute(rest,pin).applyMatrix4(belt.multiplyMatrices(bone.matrixWorld,inverse));
    assert.ok(p.fromBufferAttribute(pos,pin).applyMatrix4(root.matrixWorld).distanceTo(expected)<1e-4,"Pinned to the belt");
    p.fromBufferAttribute(pos,hem);
    if(t>.5){min=Math.min(min,p.x);max=Math.max(max,p.x);}
    length=Math.max(length,p.length());
    if (j % Math.floor(fps/4)===0) {
      const box = new Box3().setFromObject(suit,true);
      assert.ok(box.getSize(new Vector3()).length()<2.8,name+" bounds");
    }
  }
  const edge=p.fromBufferAttribute(pos,hem).x;
  assert.ok(length<1.65,"No runaway fabric");
  root.position.x+=30;
  root.updateMatrixWorld(true);
  viewHair(.45, 1/fps);
  assert.deepEqual(hair.geometry.attributes.position.array, shared.attributes.position.array, "Reset on respawn");
  if (moving) assert.ok(moustache>.001 && beard>.0005,"Both sets of tips respond to motion");
  checkNeck();
  suit.hood.update(1/fps,heading);
  checkHood();
  cloth.update(1/fps,heading);
  assert.ok(p.fromBufferAttribute(pos,hem).length()<1.7,"No trail after respawn");
  cloth.dispose();
  assert.equal(cloth.mesh.parent,null);
  if (name==="Idle") {
    assert.ok(Math.max(...front)-Math.min(...front)>.003,"Hood edge flutters at rest");
    assert.ok(Math.max(...back)-Math.min(...back)>.004,"Wind reaches the back panel");
  }
  return {edge,sway:max-min,side:front.reduce((a,b)=>a+b)/front.length};
}
for(const fps of [30,60,120]){
  const a=move(fps,0,"Idle"),b=move(fps,Math.PI,"Idle");
  const run=move(fps,.31,"Run",true);
  console.log("PASS wind and turn at",fps,"Hz, idle hem travel",Math.round(a.sway * 92),"cm");
  assert.ok(a.sway>.012 && b.sway>.012,"Wind moves hem at rest");
  assert.ok(a.edge>b.edge+.01,"Wind direction");
  assert.ok(Math.abs(a.side-b.side)>.004,"Reversing the wind moves the hood");
  assert.ok(run.sway>.12,"Run and turn");
}
for (const name of ["Walk", "FallingIdle"]) move(60, .31, name, true);
const [{start,count}]=fitted.updateRanges;
assert.deepEqual(fitted.array.subarray(0,start),originalPositions.subarray(0,start));
assert.deepEqual(fitted.array.subarray(start+count),originalPositions.subarray(start+count));
assert.deepEqual(hood.array, originalPositions.subarray(start,start+count),"Keep the cached GLTF unchanged");
restore();
assert.equal(hair.geometry, shared);
assert.equal(hair.material, scene.getObjectByName("FacialHair").material);
assert.ok(pilot.getObjectByName("Drape").visible);
assert.equal(pilot.getObjectByName("ArahOutfit"),undefined);
const undo=dressPilot(pilot,{equipment:["Scarf","Belt"],drape:false});
assert.equal(pilot.getObjectByName("ArahOutfit").hood,undefined);
assert.ok(pilot.getObjectByName("ArahOutfit").geometry.index.count<suit.geometry.index.count);
undo();
console.log("PASS field kit, equipment swap, animated walk, airborne pose and respawn");

// The backpack rides the upper spine: it swings and bounces on a run, never
// far from the back, the same at any frame rate, and settles when the pilot stops.
{
  const { FieldPack } = await import("../src/components/page-partials/pages/experimental/three-scenes/games/arah/field-pack.ts");
  const { BACK_MOUNT } = await import("../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/back-carry.ts");
  const travel = {};
  for (const fps of [30, 60, 120]) {
    const body = clone(scene);
    const undress = dressPilot(body, desertOutfit);
    const pack = new FieldPack(body, body.getObjectByName("ArahOutfit"), new Group());
    assert.equal(body.getObjectByName(BACK_MOUNT).parent, pack.object);
    const mixer = new AnimationMixer(body);
    const run = mixer.clipAction(animations.find(a => a.name === "Run")).play();
    const rigid = new Matrix4(), spine = body.getObjectByName("mixamorigSpine2");
    const bind = body.getObjectByName("ArahOutfit").skeleton.boneInverses[body.getObjectByName("ArahOutfit").skeleton.bones.indexOf(spine)];
    const at = new Vector3(), still = new Vector3();
    let far = 0, rest = 0;
    for (let i = 0; i < fps * 5; i++) {
      if (i === fps * 3) { run.stop(); mixer.clipAction(animations.find(a => a.name === "Idle")).play(); }
      mixer.update(1 / fps);
      body.updateMatrixWorld(true);
      pack.update(1 / fps);
      // The load point of the pack against where a rigid mount would hold it.
      rigid.multiplyMatrices(spine.matrixWorld, bind).multiply(pack.seat);
      at.set(0, -.3, .13).applyMatrix4(pack.object.matrix);
      still.set(0, -.3, .13).applyMatrix4(rigid);
      const gap = at.distanceTo(still);
      assert.ok(gap < .019, `pack ${gap} m from the back at ${fps} Hz`);
      if (i > fps && i < fps * 3) far = Math.max(far, gap);
      if (i > fps * 4.5) rest = Math.max(rest, gap);
    }
    assert.ok(far > .008, `the pack moves on a run (${far} m at ${fps} Hz)`);
    assert.ok(rest < .004, `the pack settles (${rest} m at ${fps} Hz)`);
    travel[fps] = far;
    // Freeze the pose and carry the whole pilot at constant speed. A world
    // position spring would keep pulling the bag back throughout this run.
    for (let i = 0; i < fps; i++) {
      body.position.z += 6 / fps;
      pack.update(1 / fps);
    }
    assert.ok(at.set(0, -.3, .13).applyMatrix4(pack.object.matrix).distanceTo(still) < 1e-5);
    body.position.set(11, 1, -10);
    pack.update(1 / fps);
    assert.ok(at.set(0, -.3, .13).applyMatrix4(pack.object.matrix).distanceTo(still) < 1e-5);
    pack.dispose();
    assert.equal(body.getObjectByName("FieldPack"), undefined);
    undress();
  }
  assert.ok(Math.max(...Object.values(travel)) - Math.min(...Object.values(travel)) < .002, JSON.stringify(travel));
  console.log("PASS backpack swing on a run at 30, 60 and 120 Hz:", Object.values(travel).map(v => (v * 100).toFixed(1) + " cm").join(", "));
}

// The pack file seats the bag on the back and carries straps that bend with the
// pilot's skeleton: over the shoulders, down the chest and under the arms.
{
  const { FieldPack, packModel } = await import("../src/components/page-partials/pages/experimental/three-scenes/games/arah/field-pack.ts");
  const file = readFileSync("public" + packModel);
  const model = (await loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), "")).scene;
  assert.ok(file.byteLength < 900000, `pack ${file.byteLength} bytes`);
  const body = clone(scene);
  const undress = dressPilot(body, desertOutfit);
  const suit = body.getObjectByName("ArahOutfit");
  const pack = new FieldPack(body, suit, model);
  const seat = new Vector3().setFromMatrixPosition(pack.seat);
  assert.ok(seat.y > 1.45 && seat.y < 1.6 && seat.z > .18 && seat.z < .3, `the bag hangs behind the shoulders (${seat.toArray()})`);
  const straps = body.getObjectByName("PackStraps");
  assert.ok(straps.isSkinnedMesh && straps.parent === suit.parent);
  const anchor = straps.skeleton.getBoneByName("PackAnchor");
  assert.equal(anchor.parent, pack.object);
  assert.ok(!suit.skeleton.bones.includes(anchor));
  for (const bone of straps.skeleton.bones) {
    if (bone !== anchor) assert.equal(bone, suit.skeleton.getBoneByName(bone.name));
  }
  const { position, skinIndex, skinWeight, uv } = straps.geometry.attributes;
  const box = new Box3().setFromBufferAttribute(position);
  const ends = new Map();
  const u = Array.from({ length: uv.count }, (_, i) => uv.getX(i));
  const v = Array.from({ length: uv.count }, (_, i) => uv.getY(i));
  assert.ok(Math.max(...u) - Math.min(...u) > .1 && Math.max(...v) - Math.min(...v) > .3, "full leather and hardware swatches");
  // Front of the chest, top of the shoulders, both sides of the ribs.
  assert.ok(box.min.z < -.12 && box.max.y > 1.55 && box.min.x < -.17 && box.max.x > .17 && box.min.y < 1.3, JSON.stringify(box));
  for (let i = 0; i < position.count; i++) {
    const sum = skinWeight.getX(i) + skinWeight.getY(i) + skinWeight.getZ(i) + skinWeight.getW(i);
    assert.ok(Math.abs(sum - 1) < 1e-3, `strap weights ${sum}`);
    const primary = straps.skeleton.bones[skinIndex.getX(i)];
    assert.match(primary.name, /Spine|PackAnchor/);
    if (primary === anchor && skinWeight.getX(i) > .999) {
      assert.ok(position.getZ(i) > seat.z, "the fixed tabs reach into the pack");
      const key = (position.getX(i) < 0 ? "left" : "right") + (position.getY(i) < 1.35 ? "Lower" : "Upper");
      if (!ends.has(key)) ends.set(key, []);
      ends.get(key).push(i);
    }
  }
  assert.equal(ends.size, 4);
  // Check both sides of each strap through a walk, a running turn and a stop.
  const mixer = new AnimationMixer(body);
  const chest = [...Array(position.count).keys()].reduce((a, b) => position.getZ(b) < position.getZ(a) ? b : a);
  const spine = body.getObjectByName("mixamorigSpine2");
  const bind = suit.skeleton.boneInverses[suit.skeleton.bones.indexOf(spine)];
  const at = new Vector3(), rigid = new Vector3();
  const inverseSeat = pack.seat.clone().invert();
  body.scale.setScalar(.92);
  for (const gait of ["Walk", "Run", "Idle"]) {
    mixer.stopAllAction();
    mixer.clipAction(animations.find(a => a.name === gait)).play();
    for (let i = 0; i < 45; i++) {
      mixer.update(1 / 30);
      if (gait === "Run") body.rotation.y += .055;
      if (gait !== "Idle") body.translateZ(gait === "Run" ? .19 : .06);
      pack.update(1 / 30);
      body.updateMatrixWorld(true);
      straps.getVertexPosition(chest, at).applyMatrix4(straps.matrixWorld);
      rigid.fromBufferAttribute(position, chest).applyMatrix4(bind).applyMatrix4(spine.matrixWorld);
      assert.ok(at.distanceTo(rigid) < .002, `strap ${at.distanceTo(rigid)} m off the chest`);
      for (const [name, tabs] of ends) for (const index of tabs) {
        straps.getVertexPosition(index, at).applyMatrix4(straps.matrixWorld);
        rigid.fromBufferAttribute(position, index).applyMatrix4(inverseSeat).applyMatrix4(pack.object.matrixWorld);
        assert.ok(at.distanceTo(rigid) < 1e-5, `${name} strap detached in ${gait}`);
      }
    }
  }
  pack.dispose();
  assert.equal(body.getObjectByName("PackStraps"), undefined);
  undress();
  console.log("PASS backpack chest fit and four anchors in motion;", position.count, "vertices,", file.byteLength, "bytes");
}
