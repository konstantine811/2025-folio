import { MathUtils, Quaternion, Vector3, type Object3D } from "three";
import { rotateBoneWorld } from "../../../character-controller/character-animation/ik-utils";
import { hitStance } from "./hit-stance";
import curves from "./hit-curves.json";

// 30 Hz curves from scripts/level-kit-hit-motion.mjs. The source clips
// have different ranges of travel. Roll is in radians around the shot line.
const timing = {
  front: { peak: 6, duration: 0.65, weight: 0.72, roll: 0.23 },
  back: { peak: 7, duration: 0.76, weight: 0.43, roll: 0.25 },
  walk: { peak: 5, duration: 0.62, weight: 0.91, roll: 0.21 },
  // The Stalker is large and lunges forward: a small flinch disappears into its stride.
  creature: { peak: 8, duration: 0.82, weight: 1, roll: -0.3 },
};
const attack = 0.1;
const burstGap = 0.24;
/** Every later round of a burst jolts a creature this much harder than a person. */
const CREATURE_JOLT = 2.3;
const damping = 30; // peak displacement about 33 ms after a round
const impulse = new Vector3(), axis = new Vector3();
const up = new Vector3(0, 1, 0);
const forward = new Vector3(), bend = new Vector3();
const delta = new Quaternion(), next = new Quaternion(), roll = new Quaternion();

// Exact critically damped step. Velocities add during a burst, positions
// remain continuous when the next round hits a different body part.
export function spring(position: Vector3, velocity: Vector3, rate: number, step: number) {
  const decay = Math.exp(-rate * step);
  impulse.copy(velocity).addScaledVector(position, rate);
  position.addScaledVector(impulse, step).multiplyScalar(decay);
  velocity.addScaledVector(impulse, -rate * step).multiplyScalar(decay);
}

/** Layer impact motion over the posed rig, preserving foot contacts,
 * the weapon grip and controller movement. */
export class HitReaction {
  private readonly direction = new Vector3();
  private readonly basis = new Quaternion();
  private readonly inverse = new Quaternion();
  private readonly joints = ["Spine", "Spine1", "Neck"].map(name => ({
    name: "mixamorig" + name, bone: undefined as Object3D | undefined,
    saved: new Quaternion(), last: new Quaternion(), from: new Quaternion(),
  }));
  private stance?: ReturnType<typeof hitStance>;
  private readonly shift = new Vector3();
  private readonly fromShift = new Vector3();
  private moving = false;
  private clip: keyof typeof curves = "front";
  private age = Infinity;
  private sinceHit = Infinity;
  private readonly tilt = new Vector3();
  private readonly speed = new Vector3();
  // Signed shoulder torque, neck extension and extra knee compression.
  private readonly contact = new Vector3();
  private readonly kick = new Vector3();
  private pulseSide = 1;
  private power = 1;
  private head = false;
  private mirror = false;
  private creature = false;

  start(dir: Vector3, moving: boolean, heavy: boolean, creature = false, bone = "") {
    // Keep the Mixamo clock running through automatic fire. Each new
    // wound deflects the torso in world space, even after the clip ends.
    const head = /head|neck/i.test(bone);
    const side = /left/i.test(bone) ? 1 : /right/i.test(bone) ? -1 : 0;
    if (/leg|foot|toe/i.test(bone)) this.kick.z = Math.min(6, this.kick.z + 4.2);
    else if (head) this.kick.y = Math.min(12, this.kick.y + 9);
    else if (side) this.kick.x = MathUtils.clamp(this.kick.x + side * 9, -13, 13);
    else if (bone) this.kick.y = Math.max(-6, this.kick.y - 3.5);
    // Let a heavy melee blow take over a lighter reaction.
    const repeated = this.sinceHit < burstGap && (!heavy || head || this.power > 1);
    this.sinceHit = 0;
    if (repeated) {
      this.pulseSide = side || -this.pulseSide;
      const scale = (heavy ? 1.25 : /leg|foot/i.test(bone) ? 0.75 : 1) * (creature ? CREATURE_JOLT : 1);
      // Bend along the shot and twist around it, favouring the struck side.
      axis.copy(dir).setY(0).normalize();
      if (!axis.lengthSq()) axis.copy(this.direction);
      impulse.crossVectors(up, axis).multiplyScalar(7).addScaledVector(axis, this.pulseSide * 8);
      impulse.y = this.pulseSide * 3;
      this.speed.addScaledVector(impulse, scale).clampLength(0, creature ? 30 : 16);
      return;
    }
    this.tilt.setScalar(0);
    this.speed.setScalar(0);
    this.direction.copy(dir).setY(0).normalize();
    if (!this.direction.lengthSq()) this.direction.z = -1;
    this.moving = moving;
    this.clip = creature ? "creature" : moving ? "walk" : "front";
    this.creature = creature;
    this.head = head;
    this.power = heavy ? 1.32 : /leg|foot/i.test(bone) ? 0.72 : 1;
    this.mirror = side ? side > 0 : !this.mirror;
    this.pulseSide = this.mirror ? 1 : -1;
    for (const joint of this.joints) joint.from.copy(joint.last);
    this.fromShift.copy(this.shift);
    this.age = 0;
  }

  restore() {
    this.stance?.restore();
    for (const joint of this.joints) {
      if (joint.bone) joint.bone.quaternion.copy(joint.saved);
      joint.bone = undefined;
    }
  }

  reset() {
    this.restore();
    this.age = this.sinceHit = Infinity;
    this.contact.setScalar(0);
    this.kick.setScalar(0);
    this.shift.setScalar(0);
    this.fromShift.setScalar(0);
    this.tilt.setScalar(0);
    this.speed.setScalar(0);
    for (const joint of this.joints) joint.last.identity();
  }

  apply(model: Object3D | null | undefined, dt: number, amount = 1, grounded = true) {
    if (!model || this.age === Infinity) return;
    if (!this.age) {
      model.getWorldDirection(forward);
      if (this.clip !== "creature" && forward.dot(this.direction) > 0.52) this.clip = "back";
      // The recorded torso recoils along -Z. Turn its whole arc into the hit.
      this.basis.setFromAxisAngle(up, Math.atan2(-this.direction.x, -this.direction.z));
      this.inverse.copy(this.basis).invert();
    }
    const { peak, duration, weight, roll: tilt } = timing[this.clip];
    const frames = curves[this.clip];
    const step = Math.min(dt, 0.1);
    this.age += step;
    this.sinceHit += step;
    if (this.age >= duration && this.sinceHit >= burstGap) return this.reset();
    spring(this.tilt, this.speed, damping, step);
    spring(this.contact, this.kick, 13, step);
    model.getWorldDirection(forward);
    bend.crossVectors(up, this.direction);
    const twist = -forward.dot(this.direction) * MathUtils.clamp(this.contact.x, -.42, .42) * amount;
    const angle = this.tilt.length();
    if (angle) axis.copy(this.tilt).divideScalar(angle);
    // Stretch the first two frames after impact. The head continues to
    // follow through while the shoulders stay displaced, even at low FPS.
    const follow = 0.225;
    const frame = this.age < attack ? peak * this.age / attack
      : this.age < follow ? peak + 2 * (this.age - attack) / (follow - attack)
      : peak + 2 + (frames.length - 3 - peak) * (Math.min(this.age, duration) - follow) / (duration - follow);
    const i = Math.min(Math.floor(frame), frames.length - 2);
    const strength = this.power * amount * (1 - MathUtils.smoothstep(this.age / duration, 0.55, 1));
    // The legs catch the weight a little after the upper body. The
    // first hit gets one compression, with no oscillating squat on bursts.
    const catchWeight = MathUtils.smoothstep(this.age, 0.075, 0.2) * (1 - MathUtils.smoothstep(this.age, 0.24, duration));
    if (grounded && !model.userData.injured) {
      const depth = (this.moving ? 0.055 : 0.12) * (this.creature ? 1.7 : 1) * strength * catchWeight
        + Math.min(this.contact.z, this.moving ? .075 : .145) * amount;
      this.shift.copy(this.direction).multiplyScalar(0.36).setY(-1).multiplyScalar(depth)
        .lerp(this.fromShift, 1 - MathUtils.smoothstep(this.age, 0, this.contact.z > .01 ? .075 : .18));
      if (this.shift.lengthSq() > 1e-8) {
        if (this.stance?.model !== model) this.stance = hitStance(model);
        this.stance?.apply(this.shift);
      }
    } else this.shift.setScalar(0);
    // Pitch alone is almost invisible when looking down the barrel.
    // Drop the struck shoulder, then unwind as the actor regains balance.
    const lean = MathUtils.smoothstep(this.age, 0, 0.125) * (1 - MathUtils.smoothstep(this.age, 0.19, duration * 0.84));
    roll.setFromAxisAngle(this.direction, (this.mirror ? 1 : -1) * tilt * strength * lean);
    for (const joint of this.joints) {
      const bone = model.getObjectByName(joint.name);
      if (!bone) continue;
      const neck = joint.name === "mixamorigNeck";
      const offset = neck ? 4 : 0;
      delta.fromArray(frames[i], offset).slerp(next.fromArray(frames[i + 1], offset), frame - i).normalize();
      if (this.mirror) delta.set(delta.x, -delta.y, -delta.z, delta.w);
      delta.premultiply(this.basis).multiply(this.inverse);
      const share = neck ? (this.head ? 1.26 : 0.74) : (joint.name === "mixamorigSpine" ? 0.58 : 0.42);
      joint.last.identity().slerp(delta, Math.min(neck ? 0.78 : 1, weight * strength * share));
      if (!neck) joint.last.premultiply(next.identity().slerp(roll, share));
      joint.last.slerp(joint.from, 1 - MathUtils.smoothstep(this.age, 0, 0.075));
      if (angle && !neck) joint.last.premultiply(next.setFromAxisAngle(axis, angle * amount * share));
      // A torso hit leaves the head behind briefly. A direct head hit
      // drives it along the shot. Both hands follow the struck shoulder.
      if (neck) joint.last.premultiply(next.setFromAxisAngle(bend, MathUtils.clamp(this.contact.y, -.2, .34) * amount));
      else joint.last.premultiply(next.setFromAxisAngle(up, twist * share));
      joint.bone = bone;
      joint.saved.copy(bone.quaternion);
      rotateBoneWorld(bone, joint.last);
    }
  }
}
