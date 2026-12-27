import { AnimationClip, MathUtils, Matrix4, Quaternion, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack, type Interpolant, type Object3D, type SkinnedMesh } from "three";
import { solveTwoBone } from "../../../character-controller/character-animation/ik-utils";
import pack from "./zombie-clips.json";

export type ZombieTake = keyof typeof pack.clips;

const UNIT = 8000;

type Recording = { seconds: number; frames: number; data: string };

/** Metres (for hips one metre up) and turns of a recording, unpacked once. */
const decoded = new Map<ZombieTake, { seconds: number; frames: number; values: Int16Array }>();
function recording(name: ZombieTake) {
  let take = decoded.get(name);
  if (!take) {
    const { seconds, frames, data }: Recording = pack.clips[name];
    const raw = atob(data), bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    take = { seconds, frames, values: new Int16Array(bytes.buffer) };
    decoded.set(name, take);
  }
  return take;
}
const STRIDE = 3 + 4 * pack.body.length;

export const takeSeconds = (name: ZombieTake) => pack.clips[name].seconds;

/** Where the hips are at `t` seconds, as shares of their standing height: right, up and ahead. */
export function takeHips(name: ZombieTake, t: number, out: Vector3) {
  const { seconds, frames, values } = recording(name);
  const k = Math.min(frames - 1, Math.max(0, t / seconds * (frames - 1))), i = Math.min(frames - 2, Math.floor(k));
  const at = (c: number) => values[i * STRIDE + c] + (values[(i + 1) * STRIDE + c] - values[i * STRIDE + c]) * (k - i);
  return out.set(at(0), at(1), at(2)).divideScalar(UNIT);
}

/** Set a body straight into a frame of a clip, without a mixer. */
export function clipPlayer(model: Object3D, clip: AnimationClip) {
  const tracks = clip.tracks.map(track => {
    const [joint, property] = track.name.split(".");
    return { value: model.getObjectByName(joint)![property as "quaternion" | "position"],
      curve: (track as unknown as { createInterpolant(): Interpolant }).createInterpolant() };
  });
  return (t: number) => { for (const { value, curve } of tracks) value.fromArray(curve.evaluate(t) as unknown as number[]); };
}

/** Metres covered by one cycle of a gait, for hips that stand one metre up. */
export function takeStride(name: ZombieTake) {
  const last = (pack.clips[name].frames - 1) * STRIDE, { values } = recording(name);
  return Math.hypot(values[last] - values[0], values[last + 2] - values[2]) / UNIT;
}

/** Length of the toes against the distance from the ankle to the ball of the foot. */
const TOES = 0.6;
const FEET = ["LeftFoot", "RightFoot", "LeftToeBase", "RightToeBase"];
/** What may touch the floor when the body goes down, and how thick it is there, in shares of the standing height. */
const PADS: [string, number][] = [["Hips", 0.1], ["Spine1", 0.1], ["Spine2", 0.11], ["Head", 0.07], ["LeftLeg", 0.09], ["RightLeg", 0.09],
  ["LeftHand", 0.035], ["RightHand", 0.035], ["LeftForeArm", 0.04], ["RightForeArm", 0.04]];

/** Size of a body against the recorded one, taken from the pose it stands in now. */
export function takeBuild(model: Object3D) {
  model.updateWorldMatrix(true, true);
  const floor = model.getWorldPosition(new Vector3()).y;
  const spot = (name: string) => model.getObjectByName("mixamorig" + name)!.getWorldPosition(new Vector3());
  const leg = spot("LeftUpLeg").distanceTo(spot("LeftLeg")) + spot("LeftLeg").distanceTo(spot("LeftFoot"));
  return {
    /** Metres between the floor and the hips of this body in the recordings. */
    standing: leg / pack.leg,
    /** Heights of the ankles and toes in a flat-footed stance. */
    feet: FEET.map(name => spot(name).y - floor),
    /** Where the toes end, as seen from their joint. */
    tips: ["Left", "Right"].map(side => {
      const ball = spot(side + "ToeBase"), out = ball.clone().sub(spot(side + "Foot")).setY(0).multiplyScalar(TOES);
      return model.getObjectByName("mixamorig" + side + "ToeBase")!.worldToLocal(ball.add(out).setY(floor));
    }),
  };
}
export type TakeBuild = ReturnType<typeof takeBuild>;

type Rest = { turn: number[]; to?: string; way?: number[] };
/**
 * Bones of two Mixamo bodies share names, but not always axes: those of the
 * Stalker and the robot are rolled by a quarter turn. For every joint, the turn
 * from the recorded bone to the one of this body, found between their rests.
 */
function boneTurns(model: Object3D) {
  let skin: SkinnedMesh | undefined;
  model.traverse(node => {
    const mesh = node as SkinnedMesh;
    if (!skin && mesh.isSkinnedMesh && mesh.skeleton.bones.some(bone => bone.name === "mixamorigHips")) skin = mesh;
  });
  if (!skin) throw new Error("No skeleton for the recordings");
  const { skeleton, bindMatrix } = skin, undo = bindMatrix.clone().invert(), m = new Matrix4(), scale = new Vector3();
  const rest = new Map(skeleton.bones.map((bone, i) => {
    const at = new Vector3(), turn = new Quaternion();
    m.copy(skeleton.boneInverses[i]).invert().premultiply(undo).decompose(at, turn, scale);
    return [bone.name.replace("mixamorig", ""), { at, turn }];
  }));
  const turns = new Map<string, Quaternion>(), aims = new Map<string, Quaternion>();
  const from = new Vector3(), goal = new Vector3();
  for (const [name, joint] of Object.entries(pack.rest as Record<string, Rest>)) {
    const own = rest.get(name), end = joint.to && rest.get(joint.to);
    if (!own) continue;
    let aim = new Quaternion();
    if (end && joint.way) {
      from.copy(end.at).sub(own.at);
      goal.fromArray(joint.way);
      // Feet stand flat in both rests, whatever the height of the heel.
      if (/Foot|Toe/.test(name)) from.y = goal.y = 0;
      aim.setFromUnitVectors(from.normalize(), goal.normalize());
    } else if (name === "Head") aim = aims.get("Neck")?.clone() ?? aim;
    aims.set(name, aim);
    turns.set(name, new Quaternion().fromArray(joint.turn).normalize().invert().multiply(aim).multiply(own.turn));
  }
  return turns;
}

/**
 * A recording as a clip for any Mixamo body. Travel along the floor belongs to
 * the enemy: `sway` keeps either the whole shift of the hips ("free"), the
 * shift around a steady movement ("gait") or nothing. The body is set down on
 * the floor in every frame, and a sole just above the floor reaches it.
 */
export function zombieClip(model: Object3D, take: ZombieTake, name: string, { standing, feet, tips }: TakeBuild,
  sway: "free" | "gait" | "none" = "free") {
  const { seconds, frames, values } = recording(take);
  const times = Array.from({ length: frames }, (_, i) => i / (frames - 1) * seconds);
  const joints = new Map<string, Object3D>();
  model.traverse(node => joints.set(node.name.replace("mixamorig", ""), node));
  const hips = joints.get("Hips")!;
  // Not the model itself: writing its turn back as a quaternion would split a yaw beyond
  // a right angle over all three Euler angles, and the next `rotation.y` would face it backwards.
  const own = [...joints.values()].filter(node => node !== model).map(node => ({ node, turn: node.quaternion.clone() })), seat = hips.position.clone();
  // The hips of some models hang under an axis conversion.
  const upright = new Quaternion();
  for (let node = hips.parent; node && node !== model; node = node.parent) upright.premultiply(node.quaternion);
  upright.normalize().invert();
  const rolls = boneTurns(model), q = new Quaternion();
  /** From a recorded local rotation to one of this body. */
  const fit = (joint: string, turn: Quaternion) => {
    const above = joints.get(joint)!.parent!.name.replace("mixamorig", ""), roll = rolls.get(joint), base = rolls.get(above);
    if (base) turn.premultiply(q.copy(base).invert());
    return roll ? turn.multiply(roll) : turn;
  };
  model.updateWorldMatrix(true, true);
  const unit = hips.parent!.getWorldScale(new Vector3()).y, floor = model.getWorldPosition(new Vector3()).y;
  const p = new Vector3(), w = new Vector3();
  const first = takeHips(take, 0, new Vector3()), last = takeHips(take, seconds, new Vector3());
  const turns = pack.body.map(() => [] as number[]), seats: number[] = [];
  const legs = ["Left", "Right"].map((side, i) => ({
    bones: ["UpLeg", "Leg", "Foot", "ToeBase"].map(part => joints.get(side + part)!), sign: i ? -1 : 1, ankle: feet[i], toe: feet[i + 2], end: tips[i],
  }));
  const facing = model.getWorldQuaternion(new Quaternion()), pole = new Vector3(), goal = new Vector3();
  const height = (joint: string) => joints.get(joint)!.getWorldPosition(w).y - floor;
  for (let i = 0; i < frames; i++) {
    pack.body.forEach((joint, j) => {
      const bone = joints.get(joint);
      if (!bone) return;
      fit(joint, bone.quaternion.fromArray(values, i * STRIDE + 3 + j * 4).normalize());
      if (!j) bone.quaternion.premultiply(upright);
    });
    takeHips(take, times[i], p);
    const k = sway === "gait" ? i / (frames - 1) : 0;
    p.x = sway === "none" ? 0 : p.x - first.x - (last.x - first.x) * k;
    p.z = sway === "none" ? 0 : p.z - first.z - (last.z - first.z) * k;
    const share = p.y;
    const settle = (drop: number) => {
      hips.position.copy(w.copy(p).multiplyScalar(standing)).y -= drop;
      hips.position.divideScalar(unit).applyQuaternion(upright);
    };
    settle(0);
    hips.updateWorldMatrix(true, true);
    // On their sides the feet lie lower than they stand.
    const stands = MathUtils.smoothstep(share, 0.3, 0.55);
    const gap = Math.min(...FEET.map((foot, f) => height(foot) - MathUtils.lerp(0.045 * standing, feet[f], stands)),
      ...PADS.flatMap(([joint, pad]) => joints.has(joint) ? [height(joint) - pad * standing] : []));
    settle(gap);
    hips.updateWorldMatrix(true, true);
    for (const { bones: [thigh, knee, foot, tip], sign, ankle, toe, end } of legs) {
      const above = Math.min(foot.getWorldPosition(goal).y - floor - ankle, tip.getWorldPosition(w).y - floor - toe);
      goal.y -= stands * above * (1 - MathUtils.smoothstep(above, 0.04 * standing, 0.14 * standing));
      // Toes that hang on the way forward are carried over the floor.
      const sunk = floor - tip.localToWorld(w.copy(end)).y;
      if (sunk > 0) goal.y += sunk;
      if (above > 0 || sunk > 0) solveTwoBone(thigh, knee, foot, goal, pole.set(0.25 * sign, 0, 1).applyQuaternion(facing));
    }
    pack.body.forEach((joint, j) => { if (joints.has(joint)) turns[j].push(...joints.get(joint)!.quaternion.toArray()); });
    seats.push(...hips.position.toArray());
  }
  for (const { node, turn } of own) node.quaternion.copy(turn);
  hips.position.copy(seat);
  model.updateWorldMatrix(true, true);
  const tracks = pack.body.flatMap((joint, j) => turns[j].length ? [new QuaternionKeyframeTrack("mixamorig" + joint + ".quaternion", times, turns[j])] : []);
  pack.fingers.forEach((joint, j) => {
    if (!joints.has(joint)) return;
    const turn = fit(joint, new Quaternion().fromArray(values, frames * STRIDE + j * 4).normalize());
    tracks.push(new QuaternionKeyframeTrack("mixamorig" + joint + ".quaternion", [0], turn.toArray()));
  });
  return new AnimationClip(name, seconds, [...tracks, new VectorKeyframeTrack("mixamorigHips.position", times, seats)]);
}
