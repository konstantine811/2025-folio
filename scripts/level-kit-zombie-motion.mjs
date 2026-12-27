// node scripts/level-kit-zombie-motion.mjs
// Pack the recordings of the Scary Zombie Pack for the monsters and the infected:
// the body at a fixed rate, the fingers once per clip. Run again after replacing an FBX.
import { readFileSync, writeFileSync } from "node:fs";
import { AnimationMixer, LoopOnce, Quaternion, Vector3 } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";

const ROOT = "public/3d-models/animations-pack/Zombie/";
const SIDES = ["Left", "Right"];
const BODY = ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head",
  ...SIDES.flatMap(s => ["Shoulder", "Arm", "ForeArm", "Hand", "UpLeg", "Leg", "Foot", "ToeBase"].map(n => s + n))];
const FINGERS = SIDES.flatMap(s => ["Thumb", "Index", "Middle", "Ring", "Pinky"].flatMap(f => [1, 2, 3].map(i => s + "Hand" + f + i)));
const other = name => name.startsWith("Left") ? "Right" + name.slice(4) : name.startsWith("Right") ? "Left" + name.slice(5) : name;

function open(file) {
  const bytes = readFileSync(ROOT + file + ".fbx");
  const model = new FBXLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), "");
  const bones = new Map();
  model.traverse(node => { if (node.isBone) bones.set(node.name.replace(/^mixamorig[:_]?/i, ""), node); });
  const mixer = new AnimationMixer(model), clip = model.animations[0];
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  return { bones, seconds: clip.duration, at(t) { mixer.setTime(Math.min(t, clip.duration)); model.updateMatrixWorld(true); } };
}

// The T-pose of the same figure. Both sides are mirror images of each other in it.
const rest = open("Scary Zombie Pack/ps_man");
rest.at(0);
const world = bone => bone.getWorldQuaternion(new Quaternion());
const neutral = new Map([...rest.bones].map(([name, bone]) => [name, world(bone)]));
const STAND = 95;
const spot = name => rest.bones.get(name).getWorldPosition(new Vector3());
const leg = (spot("LeftUpLeg").distanceTo(spot("LeftLeg")) + spot("LeftLeg").distanceTo(spot("LeftFoot"))) / STAND;

/** The bone that shows where a joint points, for a body with other bone axes. */
const AIM = { Spine: "Spine1", Spine1: "Spine2", Spine2: "Neck", Neck: "Head", Head: "HeadTop_End",
  ...Object.fromEntries(SIDES.flatMap(s => [["Shoulder", "Arm"], ["Arm", "ForeArm"], ["ForeArm", "Hand"], ["Hand", "HandMiddle1"],
    ["UpLeg", "Leg"], ["Leg", "Foot"], ["Foot", "ToeBase"], ["ToeBase", "Toe_End"],
    ...["Thumb", "Index", "Middle", "Ring", "Pinky"].flatMap(f => [1, 2, 3].map(i => ["Hand" + f + i, "Hand" + f + (i + 1)]))].map(([a, b]) => [s + a, s + b]))) };
const short = values => values.map(x => Math.round(x * 1e4) / 1e4);
/** The resting pose: how each joint is turned in the world, what it points at and which way. */
const stance = Object.fromEntries([...BODY, ...FINGERS].map(name => [name, {
  turn: short(neutral.get(name).toArray()),
  ...(AIM[name] && rest.bones.has(AIM[name]) ? { to: AIM[name], way: short(spot(AIM[name]).sub(spot(name)).normalize().toArray()) } : {}),
}]));

/** Local rotations of one frame, or of its mirror image. */
function pose({ bones }, names, mirror) {
  if (!mirror) return names.map(name => bones.get(name).quaternion.clone());
  const turned = name => {
    const d = world(bones.get(other(name))).multiply(neutral.get(other(name)).clone().invert());
    return new Quaternion(d.x, -d.y, -d.z, d.w).multiply(neutral.get(name));
  };
  return names.map(name => {
    const parent = bones.get(name).parent.name.replace(/^mixamorig[:_]?/i, "");
    const q = turned(name);
    return name === "Hips" ? world(bones.get("Hips").parent).invert().multiply(q) : turned(parent).invert().multiply(q);
  });
}

function pack(file, fps, { hands = 0, mirror = false } = {}) {
  const take = open(file), count = Math.round(take.seconds * fps) + 1;
  const values = [], previous = [];
  const put = (q, j) => {
    // Neighbouring frames stay on the same side of the sphere.
    if (previous[j] && previous[j].dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
    if (j !== undefined) previous[j] = q;
    for (const x of q.toArray()) values.push(Math.round(x * 32767));
  };
  for (let i = 0; i < count; i++) {
    take.at(i / (count - 1) * take.seconds);
    const { x, y, z } = take.bones.get("Hips").position;
    for (const c of [mirror ? -x : x, y, z]) values.push(Math.round(c / STAND * 8000));
    pose(take, BODY, mirror).forEach(put);
  }
  take.at(hands);
  for (const q of pose(take, FINGERS, mirror)) put(q);
  if (values.some(x => Math.abs(x) > 32767 || Number.isNaN(x))) throw new Error("Out of range: " + file);
  return { seconds: Math.round(take.seconds * 1e4) / 1e4, frames: count, data: Buffer.from(Int16Array.from(values).buffer).toString("base64") };
}

const from = name => "Scary Zombie Pack/zombie " + name;
const clips = {
  attack: pack(from("attack"), 30, { hands: 1 }),
  attackLeft: pack(from("attack"), 30, { hands: 1, mirror: true }),
  bite: pack(from("neck bite"), 30, { hands: 1 }),
  feed: pack(from("biting (2)"), 15),
  scream: pack(from("scream"), 20, { hands: 1.4 }),
  idle: pack(from("idle"), 12),
  walk: pack(from("walk"), 15),
  run: pack(from("run"), 30),
  death: pack("Zombie Death", 30),
  dying: pack(from("dying"), 30),
  scramble: pack("Scary Zombie Pack/running crawl", 30),
};
const file = "src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/zombie-clips.json";
writeFileSync(file, JSON.stringify({ leg, body: BODY, fingers: FINGERS, rest: stance, clips }).replaceAll('},"', '},\n"') + "\n");
console.log(Object.entries(clips).map(([k, c]) => `${k} ${c.seconds}s ${c.frames}`).join(", "));
