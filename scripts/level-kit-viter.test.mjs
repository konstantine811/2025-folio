// node_modules/.bin/esbuild scripts/level-kit-viter.test.mjs --bundle --platform=node --format=esm --packages=external | node --input-type=module
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import RAPIER from "@dimforge/rapier3d-compat";
import { AnimationMixer, BufferAttribute, BufferGeometry, DoubleSide, Group, Matrix4, Ray, Raycaster, Texture, Vector3 } from "three";
import { MeshBVH } from "three-mesh-bvh";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { pilotClips, obriiPilotRig } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/obrii-pilot-rig.ts";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { HipDrape } from "../src/components/page-partials/pages/experimental/three-scenes/games/arah/hip-drape.ts";
import { WindExposure } from "../src/components/page-partials/pages/experimental/three-scenes/games/arah/field-wind.ts";
import { SCENERY_GROUPS } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/physics-layers.ts";
import { ViterHair } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/inventory/viter-hair.ts";
import { heroModels } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/hero-models.ts";
import { viterMount } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/inventory/viter-pack.ts";
import { dressViter, viterParts } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/inventory/viter.ts";
import { VITER_SLOTS } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/inventory/items.ts";
import { applyViterFitting, followViterFitting, gather, readKit, selectWardrobe, startingKit, takeOff, useInventory, viterOutfits, wardrobeOf, wear, wearViterOutfit } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/inventory/inventory-store.ts";
import { playLink } from "../outputs/level-kit/viter-tripo/fit.mjs";
import { saveViterFitting } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/inventory/inventory-kit.ts";
import { buildRifleGrip } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-grip.ts";
import { BLADES } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/weapons.ts";

globalThis.self = globalThis;
const loader = new GLTFLoader().register(() => ({name:"EXT_texture_webp", loadTexture:async()=>new Texture()}));
const load = url => loader.parseAsync(new Uint8Array(readFileSync("public" + url)).buffer, "");
const { scene, animations } = await load(heroModels.viter);
const body = scene.getObjectByName("Viter"), source = scene.getObjectByName("Mantle");
const { skeleton } = body;
assert.equal(skeleton.bones.length, 65);
assert.equal(animations.length, 6);
const piece = name => scene.getObjectByName(name);
const keepers = piece("Keepers");
const kit = startingKit("viter");
assert.deepEqual(kit.worn, viterOutfits.traveller);
assert.equal(Object.keys(kit.worn).length, 9);
const keys = name => Object.entries(piece(name).morphTargetDictionary)
  .filter(([, i]) => piece(name).morphTargetInfluences[i]).map(([key]) => key).sort();
const combinations = VITER_SLOTS.reduce((all, slot) => {
  const pieces = new Set([viterOutfits.scout[slot], viterOutfits.traveller[slot]].filter(Boolean));
  return all.flatMap(worn => [worn, ...Array.from(pieces, id => ({ ...worn, [slot]: id }))]);
}, [{}]);
assert.equal(combinations.length, 2592);
const names = new Set(Object.values(viterParts));
for (const worn of combinations) {
  const release = dressViter(scene, worn);
  const equipped = new Set(Object.values(worn).map(id => viterParts[id]));
  for (const name of names) {
    const visible = equipped.has(name) || (name === "Guards" && equipped.has("Cuffs"));
    assert.equal(piece(name).visible, visible, name);
    if (piece(name+"Lining")) assert.equal(piece(name+"Lining").visible, visible, name+"Lining");
  }
  assert(body.visible && piece("Hair").visible && piece("Hands").visible);
  const vest = equipped.has("Vest"), tunic = equipped.has("Tunic"), pants = equipped.has("Trousers");
  for (const [layer, visible] of Object.entries({
    Torso: !vest, Arms: !vest, UpperArms: !worn.body, Suit: vest, Palms: !worn.hands,
    Feet: !worn.feet, BareLegs: !worn.legs, Keepers: !!worn.back, ShoulderStraps: !!worn.back,
  })) assert.equal(piece(layer).visible, visible, layer);
  const seat = worn.hip ? (worn.body ? [] : ["CapeOnly"]) : [worn.body ? "WithoutCape" : "WithoutOuterwear"];
  assert.deepEqual(keys("Mantle"), worn.body ? [] : ["BodyOnly"]);
  assert.deepEqual(keys("Pack"), worn.neck ? seat : [...seat, "WithoutScarf"].sort());
  assert.deepEqual(keys("Keepers"), seat);
  const shoulders = vest ? [worn.hip ? "Vest" : "VestOnly"]
    : tunic && worn.hip ? [] : [tunic ? "TunicOnly" : worn.hip ? "CapeOnly" : "BodyOnly"];
  assert.deepEqual(keys("Scarf"), worn.back ? shoulders : [...shoulders, "Loose"].sort());
  assert.deepEqual(keys("ShoulderStraps"), shoulders);
  assert.deepEqual(keys("Vest"), vest && worn.hands ? ["Tucked"] : []);
  const field = equipped.has("FieldLegs");
  const tension = !worn.waist ? ["Unbelted"] : tunic && pants ? [] : ["SingleLayer"];
  for (const part of ["Tunic", "TunicLining", "Trousers", "TrousersLining"]) {
    assert.deepEqual(keys(part), tension);
  }
  assert.deepEqual(keys("FieldLegs"), field && equipped.has("Belt") ? ["Cinched"] : []);
  assert.deepEqual(keys("Belt"), field || (tunic && pants) ? [] : [tunic ? "TunicOnly" : pants ? "TrousersOnly" : "BodyOnly"]);
  release();
  for (const part of ["Mantle", "Scarf", "Pack", "Keepers", "ShoulderStraps", "Belt", "Tunic", "Trousers", "FieldLegs"]) assert.deepEqual(keys(part), []);
}
const saves = new Map();
Object.defineProperty(globalThis, "localStorage", {configurable:true,value:{
  getItem: k => saves.get(k) ?? null, setItem: (k,v) => saves.set(k,v),
}});
const state = useInventory.getState;
const stacks = ({pack,worn}) => [...pack.filter(Boolean).map(s => s.id + "/" + s.count),
  ...Object.values(worn).map(id => id + "/1")].sort();
const oldKit = { worn: viterOutfits.traveller, pack: kit.pack.slice(4) };
const migrate = data => readKit(JSON.stringify(data), "viter");
assert.deepEqual(migrate(oldKit).worn, kit.worn);
assert.deepEqual(stacks(migrate(oldKit)), stacks(kit));
const custom = { ...oldKit, worn: { ...oldKit.worn, body: "viter-tunic-night" } };
assert.deepEqual(migrate(custom).worn, custom.worn);
assert.deepEqual(migrate(migrate(custom)),migrate(custom));
const full = { ...oldKit, pack: kit.pack.map(() => ({id:"medkit",count:3})) };
assert.deepEqual(migrate(full),full);
const equip = id => assert.equal(wear(state().pack.findIndex(stack => stack?.id===id)), "ok", id);
selectWardrobe("viter");
assert.equal(wearViterOutfit("traveller"),"ok");
assert.deepEqual(migrate(state()).worn, viterOutfits.traveller);
assert.deepEqual(stacks(state()),stacks(kit));
assert.equal(wearViterOutfit("scout"),"ok");
assert.deepEqual(state().worn, viterOutfits.scout);
assert.deepEqual(migrate(state()).worn, viterOutfits.scout);
// Reproduce a saved Scout wearing the scarf, with the cape still in the pack.
equip("viter-scarf");
const mixed = state().worn, viterKey = "level-kit-inventory:viter", mixedSave = saves.get(viterKey);
const slots = Object.values(viterOutfits.traveller).map(id => id.slice("viter-".length));
const fittingParams = active => new URL(playLink(slots.values(), new Set(active)), "http://localhost").searchParams;
selectWardrobe("field");
assert.equal(applyViterFitting(new URLSearchParams("demo=arah&outfit=traveller")), undefined);
assert.equal(state().wardrobe, "field");
assert.equal(applyViterFitting(new URLSearchParams("demo=viter")), undefined);
assert.deepEqual(wardrobeOf("viter").worn, mixed);
assert.equal(applyViterFitting(fittingParams(slots)), "ok");
assert.deepEqual(state().worn, kit.worn);
assert.deepEqual(stacks(state()), stacks(kit));
assert.deepEqual(migrate(JSON.parse(saves.get(viterKey))).worn, kit.worn);
const applied = saves.get(viterKey);
assert.equal(applyViterFitting(new URLSearchParams("demo=viter&outfit=traveller&without=unknown")), "wrong");
assert.equal(saves.get(viterKey), applied);
// Every subset visible in the fitting room must be wearable and reversible.
for (let mask = 0; mask < 2 ** slots.length; mask++) {
  const active = slots.filter((_, index) => mask & (1 << index));
  assert.equal(applyViterFitting(fittingParams(active)), "ok");
  assert.deepEqual(Object.values(state().worn).sort(), active.map(name => "viter-" + name).sort());
  assert.deepEqual(stacks(state()), stacks(kit));
}
assert.equal(takeOff("body"), "ok");
selectWardrobe("field");
assert.equal(applyViterFitting(new URLSearchParams("demo=viter")), undefined);
selectWardrobe("viter");
assert.equal(state().worn.body, undefined);
// Another tab changes the outfit while Play is running. Don't re-save its kit.
globalThis.window = new EventTarget();
const unwatch = followViterFitting();
const incoming = json => {
  saves.set(viterKey, json);
  window.dispatchEvent(Object.assign(new Event("storage"), {key: viterKey, newValue: json}));
};
incoming(mixedSave);
assert.deepEqual(state().worn, mixed);
assert.equal(saves.get(viterKey), mixedSave);
assert.equal(saveViterFitting([]), "ok");
assert.deepEqual(stacks(readKit(saves.get(viterKey), "viter")), stacks(kit));
incoming(saves.get(viterKey));
assert.deepEqual(state().worn, kit.worn);
assert.equal(saveViterFitting(["tunic"]), "ok");
incoming(saves.get(viterKey));
assert.equal(state().worn.body, undefined);
assert.equal(state().worn.neck, "viter-scarf");
assert.equal(state().worn.hip, "viter-cape");
const packed = JSON.stringify(full);
saves.set(viterKey, packed);
assert.equal(saveViterFitting(["cape"]), "full");
assert.equal(saves.get(viterKey), packed);
incoming(applied);
unwatch();
delete globalThis.window;
console.log("PASS fitting room → Play, all 512 subsets, manual changes and another open world");
assert.equal(wearViterOutfit("traveller"),"ok");
assert.deepEqual(state().worn, kit.worn);
for (const slot of Object.keys(kit.worn)) assert.equal(takeOff(slot), "ok");
assert.deepEqual(state().worn, {});
assert(state().pack.every(Boolean));
assert.equal(gather("ronin-haori"),1);
assert.equal(gather("hood"),1);
selectWardrobe("ronin");
assert.equal(wearViterOutfit("scout"), "wrong");
assert.deepEqual(wardrobeOf("viter").worn,{});
assert.deepEqual(state().worn, startingKit("ronin").worn);
selectWardrobe("field");
assert.deepEqual(state().worn, startingKit().worn);
selectWardrobe("viter");
assert.deepEqual(state().worn, {});
for (const id of Object.values(kit.worn)) equip(id);
assert.deepEqual(state().worn, kit.worn);
for (const id of ["viter-cape-rust","viter-tunic-night","viter-trousers-ash"]) equip(id);
const baseMaterial = body.material;
const dyed = ["Mantle","Tunic","Trousers"].map(name => [piece(name),piece(name).material]);
const release = dressViter(scene,state().worn);
for (const [mesh,original] of dyed) {
  assert.notEqual(mesh.material,original);
  assert.equal(mesh.material.map,original.map);
  assert(!mesh.material.color.equals(original.color));
}
assert.equal(body.material,baseMaterial);
release();
for (const [mesh,original] of dyed) assert.equal(mesh.material,original);
assert.deepEqual(readKit(saves.get("level-kit-inventory:viter"),"viter").worn, state().worn);
console.log("PASS all 2592 combinations, coverage, presets, old kits, tints and separate saves");
for (const piece of scene.children.filter(o => o.isSkinnedMesh)) {
  assert.equal(piece.skeleton.bones[0], skeleton.bones[0]);
  const { position, normal, color, uv, skinWeight, skinIndex } = piece.geometry.attributes;
  assert.equal((uv ?? color).count, position.count);
  if (uv) assert(piece.material.map);
  for (let i = 0; i < position.count; i++) {
    assert(Math.abs(new Vector3().fromBufferAttribute(normal,i).length() - 1) < .001);
    let sum = 0;
    for (let j = 0; j < 4; j++) {
      sum += skinWeight.getComponent(i,j);
      assert(skinIndex.getComponent(i,j) < skeleton.bones.length);
    }
    assert(Math.abs(sum - 1) < .00001);
  }
}

const mixer = new AnimationMixer(scene), root = new Group();
root.add(scene);
root.scale.setScalar(.92);

// Keep the model absolutely still to separate wind from the idle clip. Probe
// skinned vertices in model space so moving the actor alone cannot pass.
const hair = piece("Hair");
const originalHair = hair.geometry, hairRig = hair.skeleton;
const head = hairRig.getBoneByName("mixamorigHead"), children = [...head.children];
const marker = originalHair.getAttribute("_lock"), tips = new Map(), roots = [];
const boundaryKey = (attr, i) => new Vector3().fromBufferAttribute(attr, i).toArray().join();
const face = body.geometry.getAttribute("position");
const headPositions = new Set(Array.from({length:face.count}, (_, i) => boundaryKey(face, i)));
let boundary = 0;
for (let i = 0; i < marker.count; i++) {
  if (headPositions.has(boundaryKey(originalHair.attributes.position, i))) {
    boundary++;
    assert.equal(marker.getY(i), 0, "No open seam between the moving hair and the head");
  }
  if (marker.getY(i) === 65535) tips.set(marker.getX(i), i);
  if (marker.getY(i) === 0) roots.push(i);
}
assert(boundary > 0);
assert.equal(tips.size, 12);
const delta = new Vector3(), restTip = new Vector3();
const displacement = i => hair.getVertexPosition(i, delta).sub(restTip.fromBufferAttribute(originalHair.attributes.position,i));
const peak = () => Math.max(...Array.from(tips.values(), i => displacement(i).length()));
const runs = [];
for (const fps of [30,60,120]) {
  const sim = new ViterHair(hair);
  assert.equal(body.skeleton, skeleton);
  const step = (power = 0, heading = 0, dt = 1 / fps) => {
    sim.update(dt, heading, power);
    root.updateMatrixWorld(true);
  };
  const sample = heading => {
    const shifts = [];
    for (let i = 0; i < 3 * fps; i++) {
      step(1, heading);
      if (i >= fps) shifts.push(Array.from(tips.values(), j => displacement(j).x));
    }
    for (const i of roots) assert(displacement(i).length() < .00001, "Pinned scalp and roots");
    const mean = shifts.map(values => values.reduce((a,b) => a+b,0)/values.length);
    assert(Math.max(...mean)-Math.min(...mean) > .003, "Gust at rest");
    return mean.reduce((a,b) => a+b,0)/mean.length;
  };
  for (let i=0; i<fps; i++) step();
  assert(peak() < .00001, "No wind indoors");
  const wind = sample(0);
  assert(wind > .003 && sample(Math.PI) < -.003, "World-space wind changes sides");
  runs.push(wind);
  for (let i=0; i<fps; i++) step();
  assert(peak() < .00002, "Shelter cuts the gusts");
  for (let i=0; i<fps/2; i++) { root.position.x += 4/fps; step(); }
  assert(peak() > .006 && peak() < .035, "Motion still bends the tips indoors");
  for (let i=0; i<fps; i++) step();
  assert(peak() < .00002, "Settles after braking");
  for (let i=0; i<fps/3; i++) { root.rotation.y += 5/fps; step(); }
  assert(peak() > .001, "A turn with no forward motion");
  root.rotation.y = 0;
  root.position.x = 0;
  step();
  assert(peak() < .00001, "Reset on respawn");
  sim.dispose();
  assert.equal(hair.geometry, originalHair);
  assert.equal(hair.skeleton, hairRig);
  assert.deepEqual(head.children, children);
  console.log("PASS Viter hair at", fps, "Hz, mean crosswind deflection", (wind * 1000).toFixed(2), "mm");
}
assert(Math.max(...runs) - Math.min(...runs) < .0005);

await RAPIER.init();
const world = new RAPIER.World({ x:0, y:0, z:0 });
const air = new WindExposure(world, RAPIER, 0);
const ceiling = world.createCollider(RAPIER.ColliderDesc.cuboid(4,.1,4).setTranslation(0,12,0).setCollisionGroups(SCENERY_GROUPS));
world.step();
air.update(head, 1/60);
assert(air.underRoof, "High ceiling");
ceiling.setSensor(true);
world.step();
for (let i=0; i<18; i++) air.update(head,1/60);
assert(!air.underRoof, "A trigger volume is not a roof");
world.free();

const rest = source.geometry.attributes.position, cache = rest.array.slice();
let pin = 0, tip = 0;
for (let i=1; i<rest.count; i++) {
  if (rest.getY(i)>rest.getY(pin)) pin = i;
  if (rest.getY(i)<rest.getY(tip)) tip = i;
}
const p = new Vector3(), posed = new Vector3();
for (const fps of [30,60,120]) {
  const cape = new HipDrape(source, true);
  scene.add(cape.mesh);
  const idle = mixer.clipAction(animations.find(a => a.name === "Idle")).play();
  const run = mixer.clipAction(animations.find(a => a.name === "Run"));
  const pos = cape.mesh.geometry.attributes.position;
  const seam = new Vector3();
  let restoreFit;
  const changes = [];
  for (let frame=0; frame<4*fps; frame++) {
    const t = frame / fps;
    if (frame === fps) {
      source.getVertexPosition(pin, seam);
      restoreFit = dressViter(scene, { ...kit.worn, body: undefined });
      assert(source.getVertexPosition(pin, posed).distanceTo(seam) > .01, "Refit the live shoulder seam");
    }
    if (frame === 3*fps) restoreFit();
    if (frame===2*fps) { idle.stop(); run.play(); }
    if (frame===3*fps) { run.stop(); idle.play(); }
    mixer.update(1/fps);
    root.rotation.y = Math.min(Math.PI, Math.max(0,t-2)*5);
    root.position.set(2,0,Math.min(1,Math.max(0,t-2))*4);
    root.updateMatrixWorld(true);
    cape.update(1/fps, .2);
    assert(p.fromBufferAttribute(pos,pin).distanceTo(source.getVertexPosition(pin,posed)) < .00001, "Shoulder seam");
    assert(p.fromBufferAttribute(pos,tip).length()<1.8, "No runaway hem");
    if (t>.5 && t<2) changes.push(p.x);
  }
  const sway = Math.max(...changes) - Math.min(...changes);
  assert(sway>.02, "The wind reaches the hem");
  root.position.x += 120;
  cape.update(1/fps,.2);
  assert(p.fromBufferAttribute(pos,tip).length()<1.8, "Reset on respawn");
  cape.dispose();
  assert.equal(cape.mesh.parent,null);
  assert.deepEqual(rest.array,cache,"Shared geometry stays unchanged");
  mixer.stopAllAction();
  console.log("PASS Viter cape at",fps,"Hz, idle swing",Math.round(sway*1000),"mm");
}

// Sample the deformed surfaces, including the shoulder rotation. The
// static fitting-room check cannot detect clipping introduced by the rig.
const identity = new Matrix4();
function surface(name) {
  const mesh = piece(name), count = mesh.geometry.attributes.position.count;
  const geometry = new BufferGeometry().setIndex(mesh.geometry.index);
  const pos = new BufferAttribute(new Float32Array(count * 3), 3);
  geometry.setAttribute("position", pos);
  for (let i = 0; i < count; i++) mesh.getVertexPosition(i, p).toArray(pos.array, i * 3);
  geometry.boundsTree = new MeshBVH(geometry, { indirect: true });
  return geometry;
}

// The lining and the outer leather share a ring at the inside of every
// rolled hem. Measure that ring against the visible skin after posing.
const seamPoints = new Set();
const coordinates = (attribute, i) => [attribute.getX(i), attribute.getY(i), attribute.getZ(i)].join();
const shell = piece("Guards").geometry.attributes.position;
for (let i = 0; i < shell.count; i++) seamPoints.add(coordinates(shell, i));
const lining = piece("GuardsLining"), rim = lining.geometry.attributes.position;
const hems = Array.from({ length: rim.count }, (_, i) => i).filter(i => seamPoints.has(coordinates(rim, i)));
assert(hems.length > 400);
function checkGloves(label, hands, arms) {
  const point = new Vector3();
  for (const i of hems) {
    lining.getVertexPosition(i, point);
    const near = hands.boundsTree.closestPointToPoint(point, {}, 0, .003) ??
      arms.boundsTree.closestPointToPoint(point, {}, 0, .003);
    assert(near, [label, "Loose glove hem", i].join(" / "));
  }
}

// Measure attachment points in the frame of the rigid pack, even when
// the character bends or twists. Both ends must remain sewn into the case.
function checkStraps(label, straps, pack) {
  const chest = skeleton.getBoneByName("mixamorigSpine2");
  const frame = piece("Pack").bindMatrixInverse.clone().multiply(chest.matrixWorld)
    .multiply(skeleton.boneInverses[skeleton.bones.indexOf(chest)]).multiply(piece("Pack").bindMatrix).invert();
  const anchors = new Set(), point = new Vector3();
  straps.boundsTree.bvhcast(pack.boundsTree, identity, {
    intersectsTriangles(a, b) {
      if (!a.intersectsTriangle(b)) return false;
      const { x, y } = point.copy(a.a).applyMatrix4(frame);
      if (Math.abs(x) > .065 && (y < 1.27 || y > 1.45)) anchors.add([Math.sign(x), y > 1.45].join());
      return false;
    },
  });
  assert.equal(anchors.size, 4, label);
}
// Follow the measured blend of pelvis and spine, so the rays stay on the
// belt even at full stride. Test inside contact and outside clearance.
function checkWaist(label, top, legs) {
  const belt = piece("Belt"), band = surface("Belt").boundsTree;
  const layers = [surface(top).boundsTree, surface(legs).boundsTree];
  const { skinIndex, skinWeight } = belt.geometry.attributes;
  const frame = new Matrix4().multiplyScalar(0);
  for (let j = 0; j < 4; j++) {
    const i = skinIndex.getComponent(0, j), w = skinWeight.getComponent(0, j);
    const bone = skeleton.bones[i].matrixWorld.clone().multiply(skeleton.boneInverses[i]);
    bone.elements.forEach((x, k) => { frame.elements[k] += x * w; });
  }
  frame.premultiply(belt.bindMatrixInverse).multiply(belt.bindMatrix);
  const ray = new Ray();
  for (const height of [1.092, 1.11, 1.143]) for (let i = 0; i < 72; i++) {
    const angle = Math.PI * i / 36;
    ray.origin.set(0, height, -.02292);
    ray.direction.set(Math.sin(angle), 0, Math.cos(angle));
    ray.applyMatrix4(frame);
    const strap = band.raycast(ray, DoubleSide).map(h => h.distance);
    const cloth = Math.max(...layers.flatMap(l => l.raycast(ray, DoubleSide).map(h => h.distance)));
    assert(Math.min(...strap) - cloth < .002 && Math.max(...strap) > cloth,
      [label, height, i * 5, cloth, ...strap].join(" / "));
  }
}
const undress = dressViter(scene, kit.worn);
// Play uses a longer stride from the locomotion pack and stabilizes the
// head when moving. Exercise that path as well as the embedded GLB clips.
const sprint = new FBXLoader().parse(new Uint8Array(readFileSync("public" + decodeURI(obriiPilotRig.runClip))).buffer, "");
const gait = pilotClips(scene, animations, sprint).filter(c => ["Walk", "Run"].includes(c.name));
for (const clip of gait) {
  clip.tracks = clip.tracks.filter(t => !/^mixamorig(?:Head|Neck)/.test(t.name));
  clip.name += " in Play";
}
const samples = animations.filter(c => ["Idle", "Walk", "Run", "FallingIdle", "SadWalking"].includes(c.name)).concat(gait);
function checkBareShoulders(label) {
  const skin = Object.fromEntries(["Viter", "Torso", "UpperArms", "Arms"].map(name => [name, surface(name)]));
  for (const hip of [undefined, "viter-cape"]) for (const back of [undefined, "viter-pack"]) {
    const reset = dressViter(scene, { ...kit.worn, body: undefined, hip, back });
    const scarf = surface("Scarf").boundsTree;
    const layers = { ...skin };
    if (hip) {
      layers.Mantle = surface("Mantle");
      // The free hem below the back is simulated separately in HipDrape.
      for (const part of ["Viter", "Torso", "UpperArms"]) {
        assert(!layers.Mantle.boundsTree.intersectsGeometry(skin[part], identity), [label, "Mantle", part].join(" / "));
      }
    }
    if (back) {
      layers.ShoulderStraps = surface("ShoulderStraps");
      layers.Pack = surface("Pack");
      checkStraps([label, hip], layers.ShoulderStraps, layers.Pack);
    }
    for (const [part, layer] of Object.entries(layers)) {
      assert(!scarf.intersectsGeometry(layer, identity), [label, hip, back, "Scarf", part].join(" / "));
    }
    reset();
  }
}
for (const clip of samples) {
  const name = clip.name;
  mixer.clipAction(clip).play();
  for (let i = 0; i < 10; i++) {
    mixer.setTime(clip.duration * i / 10);
    root.updateMatrixWorld(true);
    checkBareShoulders(name + " " + i);
    if (name === "Idle" || name.endsWith(" in Play")) checkWaist(name + " " + i, "Tunic", "Trousers");
    const scarf = surface("Scarf").boundsTree;
    const straps = surface("ShoulderStraps"), pack = surface("Pack");
    checkStraps([name, i], straps, pack);
    assert(!scarf.intersectsGeometry(straps, identity), [name, i, "ShoulderStraps"].join(" / "));
    assert(!scarf.intersectsGeometry(pack, identity), [name, i, "Pack"].join(" / "));
    const hands = surface("Hands"), arms = surface("Arms");
    checkGloves([name,i], hands, arms);
    for (const part of ["Tunic", "Viter", "Mantle", "Arms", "Hands", "Palms", "Guards"]) {
      const layer = part === "Hands" ? hands : part === "Arms" ? arms : surface(part);
      assert(!scarf.intersectsGeometry(layer, identity), [name, i, part].join(" / "));
    }
  }
  mixer.stopAllAction();
}
undress();
for (const body of [undefined, "viter-tunic", "viter-vest"]) for (const hip of [undefined, "viter-cape"]) {
  for (const neck of [undefined, "viter-scarf"]) {
    const release = dressViter(scene, { back: "viter-pack", body, neck, hip });
    root.updateMatrixWorld(true);
    checkStraps([body, neck, hip], surface("ShoulderStraps"), surface("Pack"));
    release();
  }
}
console.log("PASS four strap anchors in 70 poses and 12 pack fits");
const releaseField = dressViter(scene, { ...viterOutfits.scout, waist: "viter-belt" });
root.updateMatrixWorld(true);
checkWaist("Scout", "Suit", "FieldLegs");
releaseField();
console.log("PASS contact around the waist at rest and in motion");
console.log("PASS scarf and shoulder clearance in 70 poses with the tunic and four bare-shoulder combinations");

// The two actual blades pass behind the four leather loops in the GLB.
const bones = new Map(skeleton.bones.map(b => [b.name.slice(9).toLowerCase(), b]));
const rig = { root, grip: buildRifleGrip(bones) };
const fingers = [...rig.grip.left.fingers, ...rig.grip.right.fingers];
const relaxed = fingers.map(({ bone }) => bone.quaternion.clone());
for (const bend of [.25, .5, .75, 1, 0]) {
  fingers.forEach(({ bone, rotation }, i) => bone.quaternion.copy(relaxed[i]).slerp(rotation, bend));
  root.updateMatrixWorld(true);
  checkGloves("Rifle grip " + bend, surface("Hands"), surface("Arms"));
}
console.log("PASS both gloves in 70 poses and when closing and opening the rifle grip");
const asset = await load(BLADES.uruk.url);
const blades = [new Group(), new Group()];
for (const holder of blades) {
  holder.matrixAutoUpdate = false;
  const group = new Group();
  group.rotation.z = BLADES.uruk.roll;
  group.add(asset.scene.clone());
  holder.add(group);
}
const ray = new Raycaster(), pose = new Matrix4();
for (const worn of [kit.worn, viterOutfits.scout, { back: "viter-pack" }, { ...kit.worn, body: undefined }]) {
  const restore = dressViter(scene, worn);
  const mount = viterMount(keepers, worn.waist === "viter-belt" ? piece("Belt") : undefined);
  for (const clip of animations) {
    mixer.clipAction(clip).play();
    mixer.setTime(clip.duration*.41);
    root.updateMatrixWorld(true);
    mount.carry(rig, blades[0], "dual", 0);
    mount.carryPair(rig, ...blades);
    root.updateMatrixWorld(true);
    keepers.computeBoundingSphere();
    pose.multiplyMatrices(mount.parent.matrixWorld, skeleton.boneInverses[skeleton.bones.indexOf(mount.parent)]);
    for (const [i, item] of blades.entries()) {
      const stowed = item.matrix.clone();
      mount.hang(item,"dual",!!i);
      assert(stowed.equals(item.matrix));
      for (const y of [1.246,1.384]) {
        ray.set(p.set(i ? -.093 : .093,y,-.49).applyMatrix4(pose), posed.set(0,0,1).transformDirection(pose));
        const strap = ray.intersectObject(keepers)[0]?.distance;
        const steel = ray.intersectObject(item)[0]?.distance;
        assert(strap < steel && steel-strap < .03, [clip.name,i,y,strap,steel].join(" / "));
      }
    }
    mixer.stopAllAction();
  }
  mount.removeFromParent();
  restore();
}
console.log("PASS Viter rig, UVs, vertex colours, blade mounts at all four pack depths and clothing");
