import { AnimationMixer, Vector3, type AnimationClip, type Object3D } from "three";

export type Source = Object3D & { animations: AnimationClip[] };
/** The pelvis, both wrists and both ankles of a recording, in metres of an actor whose pelvis is 1.04 m up. */
export type Track = (time: number, out: Vector3) => Vector3;
export type Motion = { duration: number; hips: Track; left: Track; right: Track; leftFoot: Track; rightFoot: Track };
const ACTOR_HIPS = 1.04, RATE = 30;

/** Play a recording on its own rig once and keep where the body and the hands went. */
export function readMotion(source: Source): Motion {
  const joints = ["Hips", "LeftHand", "RightHand", "LeftFoot", "RightFoot"].map(name => source.getObjectByName("mixamorig" + name)!);
  const clip = source.animations[0], unit = ACTOR_HIPS / joints[0].position.y;
  const frames = Math.ceil(clip.duration * RATE), paths = joints.map(() => new Float32Array((frames + 1) * 3));
  const mixer = new AnimationMixer(source), at = new Vector3();
  mixer.clipAction(clip).play();
  for (let i = 0; i <= frames; i++) {
    mixer.setTime(Math.min(clip.duration - 1e-4, i / RATE));
    source.updateMatrixWorld(true);
    joints.forEach((joint, j) => joint.getWorldPosition(at).multiplyScalar(unit).toArray(paths[j], i * 3));
  }
  // Leaves the shared rig in the pose it was loaded with.
  mixer.stopAllAction();
  mixer.uncacheRoot(source);
  source.updateMatrixWorld(true);
  const read = (path: Float32Array): Track => (time, out) => {
    const f = Math.min(frames, Math.max(0, time * RATE)), i = Math.min(frames - 1, Math.floor(f)), t = f - i;
    return out.set(...[0, 1, 2].map(k => path[i * 3 + k] * (1 - t) + path[i * 3 + 3 + k] * t) as [number, number, number]);
  };
  const [hips, left, right, leftFoot, rightFoot] = paths.map(read);
  return { duration: clip.duration, hips, left, right, leftFoot, rightFoot };
}

/** What a recording asks of the body in this frame. World metres. */
export interface Recorded<Name extends string = string> {
  /** Actor metres to world metres on this character. Zero until the recordings are in. */
  scale: number;
  motions?: Record<Name, Motion>;
  /** Share over locomotion. */
  weight(): number;
  /** The recordings playing now, the later one over the earlier. */
  layers: { name: Name; time: number; weight: number; /** The legs come from this one instead. */ legs?: Name }[];
  /** `soles`: the model's origin in this frame. */
  pelvis(soles: Vector3, out: Vector3): Vector3;
  /** Where a wrist holds on, and how firmly. */
  hand(side: "left" | "right", out: Vector3): number;
  /** Where an ankle comes down or pushes off, and how firmly. */
  foot?(side: "left" | "right", out: Vector3): number;
  /** Share of a foot still standing where the recording left it, once the body is free again on its feet. */
  foothold?(side: "left" | "right"): number | undefined;
  show(dt: number): void;
  cancel(): void;
}
