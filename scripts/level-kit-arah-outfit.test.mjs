// node_modules/.bin/esbuild scripts/level-kit-arah-outfit.test.mjs --bundle --platform=node --format=esm | node --input-type=module
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AnimationMixer, Box3, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { dressPilot, desertOutfit, mantleOptions } from "../src/components/page-partials/pages/experimental/three-scenes/games/arah/field-armor.ts";
import { CapeSim } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/character-attachment/cape-core.ts";

const loader = new GLTFLoader().register(() => ({name:"skip-images", loadTexture: async () => new Texture()}));
const bytes = new Uint8Array(readFileSync("public/3d-models/obrii/pilot.glb"));
const {scene: deck, animations} = await loader.parseAsync(bytes.buffer, "");
const pilot = clone(deck);
const skin = deck.getObjectByName("ObriiPilot").material;
const body = pilot.getObjectByName("ObriiPilot");
const mixer = new AnimationMixer(pilot);
pilot.scale.setScalar(.92);
const restore = dressPilot(pilot, desertOutfit);
const armor = pilot.getObjectByName("ArahArmor");
const geometry = armor.geometry;
assert.equal(armor.skeleton, body.skeleton);
assert.notEqual(body.material, skin);
assert.equal(geometry.groups.length, 0);
assert.ok(geometry.index.count / 3 < 16000);
for (const name of ["Helmet","Portrait"]) {
  assert.equal(pilot.getObjectByName(name).visible, false);
  assert.equal(deck.getObjectByName(name).visible, true);
}
for (const clip of animations.filter(a => ["Idle","Walk","Run","FallingIdle"].includes(a.name))) {
  mixer.stopAllAction();
  mixer.clipAction(clip).play();
  for (let j = 0; j < 12; j++) {
    mixer.setTime(clip.duration * j / 12);
    pilot.updateMatrixWorld(true);
    const bounds = new Box3().setFromObject(armor, true);
    assert.ok(bounds.getSize(new Vector3()).length() < 2.7, clip.name);
    assert.ok(bounds.max.y > 1.2 && bounds.min.y < .5, clip.name);
  }
}
mixer.stopAllAction();
mixer.clipAction(animations.find(a=>a.name==="Idle")).play();
mixer.setTime(0);
function windTest(fps, windHeading) {
  const cloth = new CapeSim({...mantleOptions,windHeading});
  pilot.position.set(0,0,0);
  const pos = cloth.geometry.attributes.position;
  for (let j = 0; j < fps * 2; j++) cloth.update(pilot, 1/fps);
  const edge = pos.getX(pos.count-10);
  const pin = pos.getX(9);
  pilot.position.x += 30;
  cloth.update(pilot, 1/fps);
  assert.ok(pos.array.every(Number.isFinite));
  assert.ok(Math.abs(pos.getX(9) - pin - 30) < .001);
  assert.ok(Math.abs(pos.getX(pos.count-10) - 30) < 1.5, "Reset after respawn");
  cloth.dispose();
  return edge;
}
for (const fps of [30,60,120]) {
  assert.ok(windTest(fps,0) > .08 && windTest(fps,Math.PI) < -.08, "World-space wind at "+fps);
}
restore();
assert.equal(body.material, skin);
assert.equal(pilot.getObjectByName("Helmet").visible, true);
assert.equal(pilot.getObjectByName("ArahArmor"), undefined);
const revert = dressPilot(pilot, {...desertOutfit, arms:"bracers", legs:"boots"});
assert.ok(pilot.getObjectByName("ArahArmor").geometry.index.count < geometry.index.count);
revert();
console.log("PASS Arah pilot: " + geometry.index.count/3 + " armor triangles, shared rig, equipment swap, deck isolation, wind at 30/60/120 Hz, respawn");
