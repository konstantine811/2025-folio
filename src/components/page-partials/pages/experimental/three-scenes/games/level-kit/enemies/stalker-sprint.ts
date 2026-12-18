import { AnimationClip, AnimationMixer, Quaternion, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack, type Object3D } from "three";
import { rotateBoneWorld, solveTwoBone } from "../../../character-controller/character-animation/ik-utils";
import { SPRINT_STRIDE, STALKER_SCALE } from "./stalker-brain";

const runs = new WeakMap<AnimationClip, AnimationClip>();

/** Bake once per GLB on the first unparented, scaled clone. Reuse the
 * finger, spine and tendril motion of SandWalk with a longer running gait. */
export function stalkerSprint(model: Object3D, walk: AnimationClip) {
  const cached = runs.get(walk);
  if (cached) return cached;
  const mixer = new AnimationMixer(model);
  mixer.clipAction(walk).play();
  const bone = (name: string) => model.getObjectByName("mixamorig" + name)!;
  const hips = bone("Hips"), spine = bone("Spine"), neck = bone("Neck");
  const sides = ["Left", "Right"].map((s, i) => ({
    sign: i ? -1 : 1,
    thigh: bone(s + "UpLeg"), shin: bone(s + "Leg"), foot: bone(s + "Foot"),
    arm: bone(s + "Arm"), fore: bone(s + "ForeArm"),
  }));
  const joints = [spine, neck, ...sides.flatMap(s => [s.thigh, s.shin, s.foot, s.arm, s.fore])];
  const times = Array.from({ length: 25 }, (_, i) => walk.duration * i / 24);
  const position = new VectorKeyframeTrack(hips.name + ".position", times, new Float32Array(times.length * 3));
  const tracks = joints.map(j => new QuaternionKeyframeTrack(j.name + ".quaternion", times, new Float32Array(times.length * 4)));
  const x = new Vector3(1, 0, 0), q = new Quaternion(), target = new Vector3(), pole = new Vector3();
  const pitch = (joint: Object3D, angle: number) => rotateBoneWorld(joint, q.setFromAxisAngle(x, angle));
  for (let i = 0; i < times.length; i++) {
    mixer.setTime(times[i]);
    const phase = i / 24;
    const load = Math.sin(phase * Math.PI * 4);
    hips.position.y -= (0.1 + 0.075 * load) / STALKER_SCALE;
    pitch(spine, 0.41 + 0.05 * load);
    pitch(neck, -0.27);
    for (const { sign, thigh, shin, foot, arm, fore } of sides) {
      const t = (phase + (sign < 0 ? 0.5 : 0)) % 1;
      // Plant for one quarter-cycle at ground speed. The heel kicks back,
      // folds under the hip and reaches forward through the flight phase.
      const swing = Math.max(0, (t - 0.25) / 0.75);
      const lift = Math.sin(swing * Math.PI);
      const z = t < 0.25 ? (0.125 - t) * SPRINT_STRIDE
        : -SPRINT_STRIDE / 8 * Math.cos(swing * Math.PI) - 0.42 * Math.sin(swing * 2 * Math.PI);
      target.set(sign * 0.18, 0.26 + 0.74 * lift * (1 - 0.35 * swing), z);
      solveTwoBone(thigh, shin, foot, target, pole.set(sign * 0.12, 0, 1));
      pitch(foot, 0.55 * lift);
      pitch(arm, 0.37 * Math.cos((t - 0.05) * 2 * Math.PI));
      pitch(fore, -0.44);
    }
    hips.position.toArray(position.values, i * 3);
    joints.forEach((joint, j) => joint.quaternion.toArray(tracks[j].values, i * 4));
  }
  mixer.stopAllAction();
  const replacements = new Map([position, ...tracks].map(t => [t.name, t]));
  const clip = new AnimationClip("Stalker_Sprint", walk.duration, walk.tracks.map(t => replacements.get(t.name) ?? t));
  runs.set(walk, clip);
  return clip;
}
