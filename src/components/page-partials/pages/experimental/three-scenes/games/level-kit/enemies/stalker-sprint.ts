import { AnimationClip, AnimationMixer, Quaternion, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack, type Object3D } from "three";
import { placeElbow, rotateBoneWorld, setBoneWorldQuaternion } from "../../../character-controller/character-animation/ik-utils";
import { SPRINT_CYCLE, SPRINT_STRIDE, STALKER_SCALE } from "./stalker-motion";

const runs = new WeakMap<AnimationClip, AnimationClip>();
const TAU = 2 * Math.PI;
const REACH = SPRINT_STRIDE / 8;
const ANKLE = 0.256;

// Phase, forward position, height, forward and vertical velocity per cycle.
// At both ends of the swing the foot is already travelling at ground speed.
const swing = [
  [0.25, -REACH, ANKLE, -SPRINT_STRIDE, 5.6],
  [0.36, -1.10, 0.87, 0, 4.2],
  [0.51, -0.68, 1.03, 5.2, -1.6],
  [0.74, 0.54, 0.62, 4.8, -1.2],
  [0.92, 0.97, 0.43, 0, -1.5],
  [1, REACH, ANKLE, -SPRINT_STRIDE, -3.6],
];

function anklePath(t: number, x: number, out: Vector3) {
  if (t <= 0.25) return out.set(x, ANKLE, REACH - SPRINT_STRIDE * t);
  let i = 1;
  while (swing[i][0] < t) i++;
  const a = swing[i - 1], b = swing[i], dt = b[0] - a[0];
  const u = (t - a[0]) / dt, v = 1 - u;
  const hermite = (j: number) => a[j] * (1 + 2 * u) * v * v + b[j] * (1 + 2 * v) * u * u
    + dt * u * v * (v * a[j + 2] - u * b[j + 2]);
  return out.set(x, hermite(2), hermite(1));
}

/** Author a two-step sprint in metres on the scaled, unparented rig.
 * Sample the neutral pose once. All hunters share the resulting tracks. */
export function stalkerSprint(model: Object3D, idle: AnimationClip) {
  const cached = runs.get(idle);
  if (cached) return cached;
  const mixer = new AnimationMixer(model);
  mixer.clipAction(idle).play();
  mixer.update(0);
  const bone = (name: string) => model.getObjectByName("mixamorig" + name)!;
  const hips = bone("Hips"), spine = bone("Spine"), neck = bone("Neck");
  const veil = [1, 2, 3, 4].map(i => model.getObjectByName("Veil0" + i)!);
  const sides = ["Left", "Right"].map((s, i) => ({
    sign: i ? -1 : 1,
    thigh: bone(s + "UpLeg"), shin: bone(s + "Leg"), foot: bone(s + "Foot"),
    flat: bone(s + "Foot").getWorldQuaternion(new Quaternion()),
    arm: bone(s + "Arm"), fore: bone(s + "ForeArm"), hand: bone(s + "Hand"),
  }));
  const joints = [hips, spine, neck, ...veil, ...sides.flatMap(s => [s.thigh, s.shin, s.foot, s.arm, s.fore, s.hand])];
  const neutral = joints.map(j => j.quaternion.clone());
  const times = Array.from({ length: 49 }, (_, i) => SPRINT_CYCLE * i / 48);
  const position = new VectorKeyframeTrack(hips.name + ".position", times, new Float32Array(times.length * 3));
  const tracks = joints.map(j => new QuaternionKeyframeTrack(j.name + ".quaternion", times, new Float32Array(times.length * 4)));
  const x = new Vector3(1, 0, 0), y = new Vector3(0, 1, 0), z = new Vector3(0, 0, 1);
  const q = new Quaternion(), target = new Vector3(), pole = new Vector3();
  const knee = new Vector3(), ankle = new Vector3(), aim = new Vector3();
  const rotate = (joint: Object3D, axis: Vector3, angle: number) => rotateBoneWorld(joint, q.setFromAxisAngle(axis, angle));

  for (let i = 0; i < times.length; i++) {
    joints.forEach((joint, j) => joint.quaternion.copy(neutral[j]));
    const phase = i / 48, beat = phase * TAU;
    const load = Math.sin(2 * beat), weight = Math.cos(beat - 0.7);
    const twist = Math.cos(beat + 0.18);
    hips.position.set(0.05 * weight, 1.385 - 0.083 * load, 0.035).divideScalar(STALKER_SCALE);
    rotate(hips, y, -0.19 * twist);
    rotate(hips, z, 0.055 * weight);
    // Shoulders counter-rotate over the loaded leg. The gaze stays forward.
    rotate(spine, x, 0.45 + 0.038 * load);
    rotate(spine, y, 0.41 * twist);
    rotate(spine, z, -0.095 * weight);
    rotate(neck, x, -0.29 - 0.08 * load);
    rotate(neck, y, -0.20 * twist);
    veil.forEach((joint, j) => {
      rotate(joint, x, (j === 0 ? 0.78 : 0.055) + 0.10 * Math.sin(2 * beat - 0.75 * j));
      rotate(joint, y, 0.07 * Math.cos(beat - 0.65 * j));
    });
    for (const { sign, thigh, shin, foot, flat, arm, fore, hand } of sides) {
      const t = (phase + (sign < 0 ? 0.5 : 0)) % 1;
      anklePath(t, sign * 0.175, target);
      // Use the analytic two-link solve with an explicit knee plane. A
      // nearly straight leg at push-off gives an unreliable bend normal.
      shin.getWorldPosition(knee);
      const upper = thigh.getWorldPosition(aim).distanceTo(knee);
      const lower = foot.getWorldPosition(ankle).distanceTo(knee);
      placeElbow(thigh, shin, foot, upper, lower, target, pole.set(sign * 0.09, 0, 1));
      shin.getWorldPosition(knee);
      foot.getWorldPosition(ankle).sub(knee).normalize();
      rotateBoneWorld(shin, q.setFromUnitVectors(ankle, aim.subVectors(target, knee).normalize()));
      setBoneWorldQuaternion(foot, flat);
      const swingPhase = Math.max(0, (t - 0.25) / 0.75);
      const flex = Math.sin(swingPhase * Math.PI);
      rotate(foot, x, flex * (0.5 + 0.71 * Math.sin(TAU * swingPhase)));
      const drive = Math.cos(TAU * t - 0.12);
      rotate(arm, x, -0.43 + 0.92 * drive);
      rotate(arm, z, sign * 0.11);
      rotate(fore, x, -0.42 - 0.23 * Math.cos(TAU * t - 0.6));
      rotate(hand, x, 0.19 * Math.cos(TAU * t - 1));
    }
    hips.position.toArray(position.values, i * 3);
    joints.forEach((joint, j) => joint.quaternion.toArray(tracks[j].values, i * 4));
  }
  mixer.stopAllAction();
  const replacements = new Map([position, ...tracks].map(t => [t.name, t]));
  const clip = new AnimationClip("Stalker_Sprint", SPRINT_CYCLE, idle.tracks.map(t => replacements.get(t.name) ?? t.clone().trim(0, 0)));
  runs.set(idle, clip);
  return clip;
}
