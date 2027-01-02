import { AnimationMixer, Vector3, type AnimationClip, type Object3D, type Quaternion } from "three";

export type Source = Object3D & { animations: AnimationClip[] };
/** The pelvis, both wrists and both ankles of a recording, in metres of an actor whose pelvis is 1.04 m up. */
export type Track = (time: number, out: Vector3) => Vector3;
export type Motion = { duration: number; hips: Track; left: Track; right: Track; leftFoot: Track; rightFoot: Track;
  /** Where the pelvis is from side to side on average. */
  middle?: number;
  /** Radians the body has turned, where the pose keeps facing ahead. */
  yaw?: (time: number) => number;
};
const ACTOR_HIPS = 1.04, RATE = 30;

/** Some downloads call the joints plain "Hips". Gives them the names every rig here has. */
export function mixamoNames(source: Source) {
  if (source.getObjectByName("mixamorigHips") || !source.getObjectByName("Hips")) return source;
  source.traverse(o => { if ((o as { isBone?: boolean }).isBone) o.name = "mixamorig" + o.name; });
  for (const clip of source.animations) {
    // The axes of the rig itself stay as the model has them.
    clip.tracks = clip.tracks.filter(track => !track.name.startsWith("Armature"));
    for (const track of clip.tracks) track.name = "mixamorig" + track.name;
  }
  return source;
}

/** Play a recording on its own rig once and keep where the body and the hands went. */
export function readMotion(source: Source, clip = source.animations[0], rest = source.getObjectByName("mixamorigHips")!.position.y): Motion {
  const joints = ["Hips", "LeftHand", "RightHand", "LeftFoot", "RightFoot"].map(name => source.getObjectByName("mixamorig" + name)!);
  const unit = ACTOR_HIPS / rest;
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
  let middle = 0;
  for (let i = 0; i <= frames; i++) middle += paths[0][i * 3] / (frames + 1);
  return { duration: clip.duration, middle, hips, left, right, leftFoot, rightFoot };
}

/** What a recording asks of the body in this frame. World metres. */
export interface Recorded<Name extends string = string> {
  /** Actor metres to world metres on this character. Zero until the recordings are in. */
  scale: number;
  motions?: Record<Name, Motion>;
  /** Share over locomotion. */
  weight(): number;
  /** The recordings playing now, the later one over the earlier. */
  layers: { name: Name; time: number; weight: number; /** The legs come from this one instead, at that time. */ legs?: Name; legsAt?: number }[];
  /** `soles`: the model's origin in this frame. */
  pelvis(soles: Vector3, out: Vector3): Vector3;
  /** Lean along a banked surface or turn into a push-off, about the pelvis. `tilt`: what the body sits in leans by this much. */
  orientation?(): { bank: number; yaw: number; tilt?: Quaternion };
  /** Where a wrist holds on, and how firmly. */
  hand(side: "left" | "right", out: Vector3): number;
  /** Share of the recording in the arms. All of it by default. */
  arms?(): number;
  /** Where an ankle comes down or pushes off, and how firmly. */
  foot?(side: "left" | "right", out: Vector3): number;
  /** Height of the floor the feet keep over, and how firmly. The knees bend for it. */
  ground?(): { floor: number; hold: number } | undefined;
  /** Share of a foot still standing where the recording left it, once the body is free again on its feet. */
  foothold?(side: "left" | "right"): number | undefined;
  /** Both ankles from the pelvis in the finished pose, in the body's frame and actor metres. Asked for while `alert`. */
  feel?(left: Vector3, right: Vector3, dt: number): void;
  readonly alert?: boolean;
  show(dt: number): void;
  cancel(): void;
}
