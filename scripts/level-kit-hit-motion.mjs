// node scripts/level-kit-hit-motion.mjs
// Bake the two angular differences that can be shared across all rigs.
// FBX meshes, root travel and baked weapon hand positions stay out of Play.
import { readFileSync, writeFileSync } from "node:fs";
import { AnimationMixer, LoopOnce, Quaternion } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";

function extract(name, start, end) {
  const bytes = readFileSync("public/3d-models/animations-pack/Hit_Reaction/" + name + ".fbx");
  const model = new FBXLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), "");
  const mixer = new AnimationMixer(model);
  const clip = model.animations[0];
  if (end > Math.round(30 * clip.duration)) throw Error("Short clip " + name);
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  const orientation = joint => model.getObjectByName("mixamorig" + joint).getWorldQuaternion(new Quaternion());
  mixer.setTime(start / 30);
  const chestRest = orientation("Spine2").invert(), headRest = orientation("Head").invert();
  const frames = [];
  for (let i = start; i <= end; ++i) {
    mixer.setTime(i / 30);
    const chest = orientation("Spine2").multiply(chestRest);
    const head = orientation("Head").multiply(headRest).premultiply(chest.clone().invert());
    frames.push([...chest.toArray(), ...head.toArray()].map(x => Math.round(x * 10000) / 10000));
  }
  return frames;
}

const curves = {
  front: extract("Hit Reaction", 0, 18),
  back: extract("Hit On The Back", 1, 34),
  walk: extract("Walking Hit Reaction", 9, 37),
  creature: extract("Zombie Reaction Hit", 10, 48),
};
writeFileSync("src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/hit-curves.json", JSON.stringify(curves).replaceAll("],[", "],\n[") + "\n");
