// node scripts/level-kit-stagger-motion.mjs
// Bake how the body is thrown by a blade in the recorded heavy reactions: the
// turn of every joint against the first frame, in the axes of the character,
// so that one recording fits every rig and can be aimed along any cut.
import { readFileSync, writeFileSync } from "node:fs";
import { AnimationMixer, LoopOnce, Quaternion, Vector3 } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";

const JOINTS = ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head", "LeftArm", "LeftForeArm", "RightArm", "RightForeArm"];
const round = x => Math.round(x * 10000) / 10000;

function extract(name) {
  const bytes = readFileSync("public/3d-models/animations-pack/" + name + ".fbx");
  const model = new FBXLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), "");
  const mixer = new AnimationMixer(model), clip = model.animations[0];
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  const bone = joint => model.getObjectByName("mixamorig" + joint);
  const pose = t => {
    mixer.setTime(t);
    model.updateMatrixWorld(true);
    return JOINTS.map(joint => bone(joint).getWorldQuaternion(new Quaternion()));
  };
  const first = pose(0).map(q => q.invert());
  const seat = bone("Hips").getWorldPosition(new Vector3());
  const frames = [];
  for (let i = 0; i <= Math.floor(clip.duration * 30); i++) {
    const turns = pose(i / 30).map((q, j) => q.multiply(first[j]));
    const hips = bone("Hips").getWorldPosition(new Vector3()).sub(seat).divideScalar(seat.y);
    frames.push([...hips.toArray(), ...turns.flatMap(q => (q.w < 0 ? [-q.x, -q.y, -q.z, -q.w] : q.toArray()))].map(round));
  }
  return frames;
}

const curves = {
  // The head and the shoulders are thrown to the right of the character.
  side: extract("Equip/Pro Melee Axe Pack/standing react large from left"),
  // Thrown open, onto the heels.
  back: extract("Great Sword Pack/great sword impact (3)"),
  // Doubled up over the blow.
  fold: extract("Great Sword Pack/great sword impact (2)"),
};
writeFileSync("src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/stagger-curves.json",
  JSON.stringify({ joints: JOINTS, ...curves }).replaceAll("],[", "],\n[") + "\n");
