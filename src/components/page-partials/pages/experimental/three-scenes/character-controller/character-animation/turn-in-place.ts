import { AnimationClip, Object3D, Quaternion, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack } from "three";
import { adaptMixamoClip } from "./adapt-mixamo-clip";

/**
 * Turn in place driven by Mixamo turn clips ("Left Turn 90" …), root-motion
 * style: the clip's hips yaw is taken out of the animation and handed to the
 * controller as a curve, so the character turns exactly as the feet step —
 * no foot sliding, and the pose itself stays facing the model's forward.
 */

/** Shared between the controller (asks, applies the yaw) and the animator (plays). */
export class TurnInPlaceDriver {
  /** animator: clips loaded — only then does the controller ask for animated turns */
  ready = false;
  /** controller → animator: requested turn (rad, + = left); null when none */
  request: number | null = null;
  /** animator: a turn clip is playing */
  active = false;
  /** animator → controller: rotation done so far in this turn (rad) */
  yaw = 0;
}

export type TurnClip = {
  clip: AnimationClip;
  /** root yaw curve, relative to the first key (rad, + = left) */
  times: Float32Array;
  yaw: Float32Array;
  /** yaw at the end of the clip */
  total: number;
};

const UP = new Vector3(0, 1, 0);
const vF = new Vector3();
const qP = new Quaternion();
const qPInv = new Quaternion();
const qT = new Quaternion();
const qYaw = new Quaternion();
const qAxis = new Quaternion();

function findBone(root: Object3D, key: string) {
  let bone: Object3D | undefined;
  root.traverse((node) => {
    if (!bone && node.name.replace(/^mixamorig[:_]?/i, "").toLowerCase() === key) bone = node;
  });
  return bone;
}

/**
 * @param source  loaded Mixamo FBX with one turn animation
 * @param target  the character scene (GLB) the clip will play on
 * @param idle    the character's idle clip: the turn starts at its hips height
 */
export function createTurnClip(source: Object3D & { animations: AnimationClip[] }, target: Object3D, name: string, idle?: AnimationClip): TurnClip {
  const hips = findBone(target, "hips");
  if (!hips?.parent) throw new Error(`turn clip "${name}": target has no Hips`);
  const hipsName = hips.name;

  // A knee's local offset is the thigh length in skeleton units. Unlike the
  // animated hips height it stays constant even when the pack loads mid-step.
  // The pack and sample hub use cm, while the Obrii pilot uses metres.
  const from = findBone(source, "leftleg")?.position.length();
  const to = findBone(target, "leftleg")?.position.length();
  const translationScale = from && to ? to / from : 1;
  const clip = adaptMixamoClip({ source, target, name, translationScale, skipMissingBones: true });

  // P: hips-parent orientation in character space (e.g. a Z-up Armature)
  target.updateMatrixWorld(true);
  target.getWorldQuaternion(qT).invert();
  hips.parent.getWorldQuaternion(qP).premultiply(qT);
  qPInv.copy(qP).invert();

  const rotTrack = clip.tracks.find((t) => t.name === `${hipsName}.quaternion`) as QuaternionKeyframeTrack | undefined;
  if (!rotTrack) throw new Error(`turn clip "${name}": no hips rotation`);

  // Hips axis that points along character +Z at the first key.
  const q0 = new Quaternion().fromArray(rotTrack.values, 0);
  const axis = new Vector3(0, 0, 1).applyQuaternion(qPInv).applyQuaternion(q0.clone().invert());

  const n = rotTrack.times.length;
  const yaw = new Float32Array(n);
  let prev = 0;
  for (let i = 0; i < n; i += 1) {
    qAxis.fromArray(rotTrack.values, i * 4);
    vF.copy(axis).applyQuaternion(qAxis).applyQuaternion(qP); // hips forward in character space
    let a = Math.atan2(vF.x, vF.z);
    // unwrap: a 180° turn crosses ±π
    while (a - prev > Math.PI) a -= 2 * Math.PI;
    while (a - prev < -Math.PI) a += 2 * Math.PI;
    yaw[i] = prev = a;
    // strip it: q' = P⁻¹ · R(up, −yaw) · P · q
    qYaw.setFromAxisAngle(UP, -a);
    qAxis.premultiply(qP).premultiply(qYaw).premultiply(qPInv).toArray(rotTrack.values, i * 4);
  }

  // Hips height: relative to the clip's first key, on top of the idle's —
  // no pop when crossfading idle → turn → idle (and independent of the pose
  // the target happens to be in).
  const posTrack = clip.tracks.find((t) => t.name === `${hipsName}.position`) as VectorKeyframeTrack | undefined;
  const idlePos = idle?.tracks.find((t) => t.name === `${hipsName}.position`);
  if (posTrack && idlePos) {
    const v = posTrack.values;
    const [x0, y0, z0] = [v[0], v[1], v[2]];
    const [ix, iy, iz] = [idlePos.values[0], idlePos.values[1], idlePos.values[2]];
    for (let i = 0; i < v.length; i += 3) {
      v[i] = v[i] - x0 + ix;
      v[i + 1] = v[i + 1] - y0 + iy;
      v[i + 2] = v[i + 2] - z0 + iz;
    }
  }

  const y0 = yaw[0];
  for (let i = 0; i < n; i += 1) yaw[i] -= y0;
  return { clip, times: Float32Array.from(rotTrack.times), yaw, total: yaw[n - 1] };
}

/** Root yaw of a turn clip at time t (linear between keys). */
export function sampleTurnYaw(turn: TurnClip, t: number) {
  const { times, yaw } = turn;
  if (t <= times[0]) return yaw[0];
  const last = times.length - 1;
  if (t >= times[last]) return yaw[last];
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) lo = mid;
    else hi = mid;
  }
  const k = (t - times[lo]) / (times[hi] - times[lo]);
  return yaw[lo] + (yaw[hi] - yaw[lo]) * k;
}
