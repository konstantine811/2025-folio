import { MathUtils, Quaternion, Vector3, type AnimationClip, type Group, type Interpolant, type Object3D } from "three";
import { hubHandClip } from "../../games/starter-hub/hub-fingers";
import { adaptMixamoClip } from "../character-animation/adapt-mixamo-clip";
import { rotateBoneWorld } from "../character-animation/ik-utils";
import { boneId as key } from "../character-animation/pose-corrections";
import { smoothStride } from "../character-animation/smooth-stride";
import { buildRifleGrip, type RifleGrip } from "./rifle-grip";
import { RIFLE_CLIPS, type RifleClipName } from "./rifle-config";

export const NAMES = Object.keys(RIFLE_CLIPS) as RifleClipName[];
export const URLS = NAMES.map((name) => RIFLE_CLIPS[name]);
/**
 * The aimed walk in eight directions, counter-clockwise from forward (+Z)
 * toward the character's left (+X), 45° apart.
 */
export const AIM_WALK: RifleClipName[] = [
  "aimWalk", "aimWalkFwdLeft", "aimWalkLeft", "aimWalkBackLeft",
  "aimWalkBack", "aimWalkBackRight", "aimWalkRight", "aimWalkFwdRight",
];
/** full-body clips, cross-faded by weight */
export const BASE: RifleClipName[] = ["idle", "walk", "run", "sprint", "aimIdle", "air", ...AIM_WALK];

/** bones the fire and reload clips own: spine up, both arms and hands */
const isUpper = (bone: string) => /^(spine|neck|head)/.test(bone) || (/^(left|right)/.test(bone) && !/(upleg|leg|foot|toe)/.test(bone));

type Sampler = Interpolant | null;
type Channel = { bone: Object3D; upper: boolean; samples: Sampler[]; animated: Quaternion; written: Quaternion; /** The same joint of the right arm. */ twin?: Channel };
type Pelvis = { bone: Object3D; samples: Sampler[]; animated: Vector3; written: Vector3 };
export type Rig = {
  root: Object3D;
  channels: Channel[];
  pelvis: Pelvis | null;
  clips: AnimationClip[];
  grip: RifleGrip;
};

const interpolant = (clip: AnimationClip, track: string): Sampler => {
  const t = clip.tracks.find((k) => k.name === track);
  return t ? (t as unknown as { createInterpolant(): Interpolant }).createInterpolant() : null;
};
const sample = (s: Interpolant, time: number) => s.evaluate(time) as unknown as number[];

// Both forward walks turn the pilot's left boot inwards by about 20°.
// Correct the cloned keys once, before blending and terrain IK. In the
// boot's local frame the sole normal stays stable even during toe-off.
function alignPilotStep(clip: AnimationClip, aiming: boolean) {
  const turn = (joint: string, axis: Vector3, degrees: number) => {
    const track = clip.tracks.find(t => t.name === `mixamorigLeft${joint}.quaternion`);
    if (!track) return;
    const offset = new Quaternion().setFromAxisAngle(axis.normalize(), MathUtils.degToRad(degrees));
    const key = new Quaternion();
    for (let i = 0; i < track.values.length; i += 4) {
      key.fromArray(track.values, i).multiply(offset).toArray(track.values, i);
    }
  };
  // Turn the knee slightly out and keep the heel underneath it. The
  // deeper aiming crouch needs less twist to keep the feet apart.
  turn("UpLeg", new Vector3(0, -1, .3), aiming ? 3 : 6);
  turn("Foot", new Vector3(-.06, -.6, .8), aiming ? 25 : 23);
}

/** Identical skeletons can share the adapted tracks. Each instance still
 * creates its own interpolants, playback times and writable bones. */
export function adaptRifleClips(asset: Object3D, hips: Object3D, sources: Group[], hubHands: boolean) {
  const pilot = hips.getObjectByName("mixamorigLeftLegBend");
  return sources.map((source, i) => {
    let sourceHips: Object3D | undefined;
    source.traverse((o) => { if (key(o.name) === "hips") sourceHips = o; });
    const rest = sourceHips?.position.length() ?? 0;
    const clip = adaptMixamoClip({
      source, target: asset, name: "RIFLE_" + NAMES[i], skipMissingBones: true,
      translationScale: rest > 0 ? hips.position.length() / rest : 1,
    });
    const name = NAMES[i];
    if (pilot && (name === "walk" || name === "run" || name === "sprint" || AIM_WALK.includes(name))) {
      if (name === "walk" || name === "aimWalk") alignPilotStep(clip, name === "aimWalk");
      smoothStride(clip);
    }
    return name === "reload" && hubHands ? hubHandClip(clip) : clip;
  });
}

export function buildRig(root: Object3D, sources: Group[] | { clips: AnimationClip[] }): Rig | null {
  const bones = new Map<string, Object3D>();
  root.traverse((o) => {
    if ((o as { isBone?: boolean }).isBone && !bones.has(key(o.name))) bones.set(key(o.name), o);
  });
  const hips = bones.get("hips");
  const grip = buildRifleGrip(bones);
  if (!hips || !grip) return null;
  // the loaded model under the controller's group: never bake its heading into the clips
  let asset: Object3D = hips;
  while (asset.parent && asset.parent !== root) asset = asset.parent;

  // The clips move the pelvis in Mixamo centimetres; a rig in metres (the
  // Obrii pilot) takes them scaled by the ratio of the two hip heights.
  const clips = Array.isArray(sources)
    ? adaptRifleClips(asset, hips, sources, bones.has("leftfingerindex1"))
    : sources.clips;
  const channels: Channel[] = [];
  for (const [name, bone] of bones) {
    const track = `${bone.name}.quaternion`;
    // Keep the finger channels in the restore list, including joints a clip
    // doesn't key. Only the support hand needs animation while reloading.
    const finger = /^(left|right)(hand|finger)(index|middle|ring|pinky|thumb)[123]$/.test(name);
    const samples = clips.map((clip, i) => {
      if (finger && (NAMES[i] !== "reload" || name.startsWith("right"))) return null;
      return interpolant(clip, track);
    });
    if (!finger && !samples.some(Boolean)) continue;
    channels.push({ bone, upper: isUpper(name), samples, animated: new Quaternion(), written: new Quaternion(NaN, NaN, NaN, NaN) });
  }
  for (const c of channels) {
    const name = key(c.bone.name);
    if (/^left(shoulder|arm|forearm|hand)$/.test(name)) c.twin = channels.find(o => key(o.bone.name) === name.replace("left", "right"));
  }
  const hipSamples = clips.map((clip) => interpolant(clip, `${hips.name}.position`));
  return {
    root,
    channels,
    clips,
    pelvis: hipSamples.some(Boolean)
      ? { bone: hips, samples: hipSamples, animated: new Vector3(), written: new Vector3(NaN, NaN, NaN) }
      : null,
    grip,
  };
}

const vA = new Vector3();
const vB = new Vector3();
const q = new Quaternion();
const qBlend = new Quaternion();
const qHips = new Quaternion();

/** Yaw of a pelvis whose own turn would be `turn`, in the world. Mixamo hips look along +Z. */
function heading(turn: Quaternion, hips: Object3D) {
  vA.set(0, 0, 1).applyQuaternion(turn).applyQuaternion(hips.parent!.getWorldQuaternion(qHips));
  return Math.atan2(vA.x, vA.z);
}

export function restoreRifle(r: Rig) {
  // The mixer skips values that did not change between keys: put back the
  // locomotion pose our last write may have left in a bone.
  for (const c of r.channels) {
    if (c.bone.quaternion.equals(c.written)) c.bone.quaternion.copy(c.animated);
    c.animated.copy(c.bone.quaternion);
  }
  const p = r.pelvis;
  if (p) {
    if (p.bone.position.equals(p.written)) p.bone.position.copy(p.animated);
    p.animated.copy(p.bone.position);
  }
}

type Frame = {
  weights: number[]; times: number[]; armed: number;
  /** Walking sideways at the low ready: the directional clips move the legs only. */
  carry?: number;
  fire: number; reload: number; reloadTime: number;
  /** the draw or holster reach over the rifle pose: weight, clip index (-1: none) and time */
  equip?: number; equipIndex?: number; equipTime?: number;
  /** the reach the arm still comes from, on its way between the belt and the shoulder: share, clip index and time */
  cross?: number; crossIndex?: number; crossTime?: number;
};

/** A posture that replaces the standing body under the upper-body layers. */
type Low = { bone(bone: Object3D, armed: number): void; standing(bone: string, reloading: boolean): number; pelvis(): void };

/** `pair`: both hands reach for a blade of their own, the left one as a mirror of the right. */
export function sampleRifle(r: Rig, b: Frame, fireTime: number, pair = false, low?: Low) {
  const p = r.pelvis;
  const fireIndex = NAMES.indexOf("fire");
  const reloadIndex = NAMES.indexOf("reload");
  const carry = b.carry ?? 0, walkIndex = NAMES.indexOf("walk");
  let lent = 0;
  if (carry) for (const name of AIM_WALK) lent += b.weights[NAMES.indexOf(name)] * carry;
  /** The low ready keeps its own pelvis under the chest, whatever way the legs point. */
  let twist = 0;
  for (const c of r.channels) {
    let total = 0;
    for (const name of BASE) {
      const i = NAMES.indexOf(name);
      let w = b.weights[i];
      if (lent && c.upper) {
        if (i === walkIndex) w += lent;
        else if (AIM_WALK.includes(name)) w *= 1 - carry;
      }
      const s = c.samples[i];
      if (!w || !s) continue;
      q.fromArray(sample(s, b.times[i]));
      total += w;
      if (total === w) qBlend.copy(q);
      else qBlend.slerp(q, w / total);
    }
    if (total > 0) c.bone.quaternion.slerp(qBlend, b.armed);
    if (lent && c.bone === p?.bone && c.samples[walkIndex]) {
      // How far the hips turn away from the ones the upper body was recorded on.
      q.fromArray(sample(c.samples[walkIndex]!, b.times[walkIndex]));
      twist = heading(q, c.bone) - heading(qBlend, c.bone);
      twist = Math.atan2(Math.sin(twist), Math.cos(twist)) * b.armed * Math.min(1, lent / Math.max(lent, total));
    }
    low?.bone(c.bone, b.armed);
    if (!c.upper) continue;
    const fire = c.samples[fireIndex];
    // A low posture has its own recordings of the shot.
    if (b.fire > 0.002 && fire && !low) c.bone.quaternion.slerp(q.fromArray(sample(fire, fireTime)), b.fire * b.armed);
    const reload = c.samples[reloadIndex];
    if (b.reload > 0.002 && reload) c.bone.quaternion.slerp(q.fromArray(sample(reload, b.reloadTime)), b.reload * b.armed * (low?.standing(c.bone.name, true) ?? 1));
    const equip = b.equip && b.equip > 0.002 && b.equipIndex !== undefined && b.equipIndex >= 0 ? (pair && c.twin || c).samples[b.equipIndex] : null;
    if (!equip) continue;
    q.fromArray(sample(equip, b.equipTime ?? 0));
    const other = b.cross ? (pair && c.twin || c).samples[b.crossIndex!] : null;
    if (other) q.slerp(qBlend.fromArray(sample(other, b.crossTime!)), b.cross!);
    if (pair && c.twin) q.set(q.x, -q.y, -q.z, q.w);
    c.bone.quaternion.slerp(q, b.equip! * b.armed * (low?.standing(c.bone.name, false) ?? 1));
  }
  if (p) {
    let total = 0;
    vA.set(0, 0, 0);
    for (const name of BASE) {
      const i = NAMES.indexOf(name);
      const s = p.samples[i];
      if (!b.weights[i] || !s) continue;
      vA.addScaledVector(vB.fromArray(sample(s, b.times[i])), b.weights[i]);
      total += b.weights[i];
    }
    if (total > 0) p.bone.position.lerp(vA.divideScalar(total), b.armed);
  }
  if (twist && !low) {
    // Spread the turn of the waist over the whole back.
    r.root.updateWorldMatrix(true, true);
    qBlend.setFromAxisAngle(vA.set(0, 1, 0), twist / 3);
    for (const name of ["spine", "spine1", "spine2"]) {
      const bone = r.channels.find(c => key(c.bone.name) === name)?.bone;
      if (bone) rotateBoneWorld(bone, qBlend);
    }
  }
  low?.pelvis();
}
