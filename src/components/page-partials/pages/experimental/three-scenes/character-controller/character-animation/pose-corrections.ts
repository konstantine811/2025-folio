import { Euler, MathUtils, Matrix4, Object3D, Quaternion, Vector3, type AnimationAction } from "three";
import { GripMotion } from "./grip-motion";
import { isMotionId, readMotions, sampleMotion, type GeneratedMotion, type MotionId, type MotionLibrary, type MotionRig } from "./generated-motion";
import { RIFLE_CLIPS, type RifleClipName } from "../rifle/rifle-config";

export type Motion = "idle" | "walk" | "run" | "air";
export type PoseId = `rifle.${RifleClipName}` | `${"free" | "torch" | "lit"}.${Motion}` | MotionId;
export type Triple = [number, number, number];
export type Offset = { rotation: Triple; shift: Triple };
/** Normalized clip time. Position in mm, rotation in local XYZ degrees. */
export type OffsetKey = Offset & { time: number };
export type PoseTrack = { base?: Offset; keys: OffsetKey[] };
export type PoseEdit = Record<string, PoseTrack>;
export type PoseSet = Partial<Record<PoseId, PoseEdit>>;
export type PoseLibrary = Partial<Record<MotionRig, PoseSet>> & { motions?: MotionLibrary };
export const ITEM = "$item";
export const GRIP = "$grip";
export const isProp = (name: string) => name === ITEM || name === GRIP;
export const ZERO: Offset = { rotation: [0, 0, 0], shift: [0, 0, 0] };
const START: OffsetKey = { ...ZERO, time: 0 };
export const boneId = (name: string) => name.replace(/^.*mixamorig[:_]?/i, "").toLowerCase();
const validBone = /^(?:(?:left|right)(?:shoulder|arm|forearm|finger(?:index|middle|ring|pinky)[123]|hand(?:(?:index|middle|ring|pinky|thumb)[123])?|upleg|leg|foot|toebase)|hips|spine[12]?|neck|head)$/;
export const editableBone = (name: string) => validBone.test(boneId(name));

function validId(id: string): id is PoseId {
  return isMotionId(id) || /^(free|lit|torch)\.(idle|walk|run|air)$/.test(id)
    || (id.startsWith("rifle.") && Object.prototype.hasOwnProperty.call(RIFLE_CLIPS, id.slice(6)));
}

const triple = (v: unknown, limit: number): v is Triple =>
  Array.isArray(v) && v.length === 3 && v.every(n => Number.isFinite(n) && Math.abs(n) <= limit);
const validOffset = (v: Offset) => v && triple(v.rotation, 180) && triple(v.shift, 300);

/** A malformed channel in an imported level must never inject NaNs into a skeleton. */
export function readPoses(value?: PoseLibrary): PoseLibrary {
  const library: PoseLibrary = {};
  const motions = readMotions(value?.motions);
  if (motions) library.motions = motions;
  for (const rig of ["hub", "obrii"] as const) {
    const poses: PoseSet = {};
    for (const id of Object.keys(value?.[rig] ?? {})) {
      if (!validId(id)) continue;
      if (isMotionId(id) && !motions?.[rig]?.some(clip => clip.id === id)) continue;
      const edit: PoseEdit = value?.[rig]?.[id] ?? {};
      const result: PoseEdit = {};
      for (const name of Object.keys(edit)) {
        const track = edit[name];
        if (!isProp(name) && !validBone.test(name)) continue;
        if (name === GRIP && id.startsWith("free.")) continue;
        if (!Array.isArray(track?.keys)) continue;
        const base = track.base && validOffset(track.base) ? track.base : undefined;
        const keys = track.keys.filter(k => validOffset(k) && Number.isFinite(k.time) && k.time >= 0 && k.time <= 1)
          .sort((a, b) => a.time - b.time).filter((k, i, all) => !i || k.time - all[i - 1].time > 1e-6);
        if (base || keys.length) result[name] = { base, keys };
      }
      if (Object.keys(result).length) poses[id] = result;
    }
    if (Object.keys(poses).length) library[rig] = poses;
  }
  return library;
}

export function setTrack(library: PoseLibrary, rig: MotionRig, id: PoseId, name: string, track?: PoseTrack): PoseLibrary {
  const poses = { ...library[rig] }, edit = { ...poses[id] };
  if (track && (track.base || track.keys.length)) edit[name] = track;
  else delete edit[name];
  if (Object.keys(edit).length) poses[id] = edit;
  else delete poses[id];
  const next = { ...library };
  if (Object.keys(poses).length) next[rig] = poses;
  else delete next[rig];
  return next;
}

export function insertKey(keys: OffsetKey[], value: OffsetKey) {
  return [...keys.filter(k => Math.abs(k.time - value.time) > 1e-6), value].sort((a, b) => a.time - b.time);
}

const a = new Quaternion(), b = new Quaternion(), angles = new Euler();
const shift = new Vector3(), end = new Vector3(), scale = new Vector3();
const rad = MathUtils.degToRad;

export function setDegrees(q: Quaternion, [x, y, z]: Triple) {
  return q.setFromEuler(angles.set(rad(x), rad(y), rad(z)));
}

export function degrees(q: Quaternion): Triple {
  angles.setFromQuaternion(q);
  return [angles.x, angles.y, angles.z].map(MathUtils.radToDeg) as Triple;
}

function sample(keys: OffsetKey[], time: number, q: Quaternion, position: Vector3) {
  let i = 0;
  while (i < keys.length && keys[i].time < time) i++;
  const prev = keys[i - 1] ?? START, next = keys[i] ?? prev;
  const t = next.time === prev.time ? 1 : (time - prev.time) / (next.time - prev.time);
  setDegrees(q, prev.rotation).slerp(setDegrees(b, next.rotation), t);
  position.fromArray(prev.shift).lerp(end.fromArray(next.shift), t);
}

export function keyAt(keys: OffsetKey[], time: number): Offset {
  const exact = keys.find(k => Math.abs(k.time - time) < 1e-6);
  if (exact) return { rotation: exact.rotation, shift: exact.shift };
  sample(keys, time, a, shift);
  return { rotation: degrees(a), shift: shift.toArray() };
}

/** The full-clip adjustment and the key curve are independent, so changing
 * the grip once doesn't erase a small trigger movement at a specific frame. */
export function offsetAt(track: PoseTrack | undefined, time: number, q: Quaternion, position: Vector3) {
  const base = track?.base ?? ZERO;
  setDegrees(q, base.rotation);
  position.fromArray(base.shift);
  if (track?.keys.length) {
    sample(track.keys, time, a, shift);
    q.multiply(a);
    position.add(shift);
  }
}

const delta = new Quaternion(), mm = new Vector3();
function adjust(node: Object3D, track: PoseTrack, phase: number) {
  offsetAt(track, phase, delta, mm);
  if (node.parent) node.parent.getWorldScale(scale);
  else scale.setScalar(1);
  node.position.add(mm.multiplyScalar(0.001).applyQuaternion(node.quaternion).divide(scale));
  node.quaternion.multiply(delta);
}

type Saved = { node: Object3D; position: Vector3; rotation: Quaternion };

/** Final, non-destructive pass shared by Play and the scrubber. Restore before
 * any mixer/IK runs, even when its next key is constant or a prop is dropped. */
export class PoseLayer {
  private root?: Object3D;
  private bones = new Map<string, Object3D>();
  private saved: Saved[] = [];
  private count = 0;
  private holder?: Object3D;
  private grip?: GripMotion;
  gripFraction = 1;
  private matrix = new Matrix4();
  private world = new Matrix4();
  phase = 0;

  constructor(public poses: PoseSet = {}) {}

  follow(action?: AnimationAction | null) {
    this.phase = action ? action.time / action.getClip().duration : 0;
  }

  restore() {
    this.gripFraction = 1;
    // Shared grip edits can touch the same wrist as a prior manual edit.
    for (let i = this.count - 1; i >= 0; i--) {
      const { node, position, rotation } = this.saved[i];
      node.position.copy(position);
      node.quaternion.copy(rotation);
    }
    this.count = 0;
    if (this.holder) {
      this.holder.matrix.copy(this.matrix);
      this.holder.matrixWorldNeedsUpdate = true;
      this.holder = undefined;
    }
  }

  private remember = (node: Object3D) => {
    const saved = this.saved[this.count++] ??= { node, position: new Vector3(), rotation: new Quaternion() };
    saved.node = node;
    saved.position.copy(node.position);
    saved.rotation.copy(node.quaternion);
  };

  /** When the item also has its own track, return the socket before that
   * final adjustment so Studio can keep the shared gizmo on the grip. */
  apply(root: Object3D, id: PoseId, phase: number, item?: Object3D, clip?: GeneratedMotion) {
    const edit = this.poses[id];
    if (!edit && !clip) return;
    if (root !== this.root) {
      this.root = root;
      this.grip = undefined;
      this.bones.clear();
      root.traverse(node => {
        if ("isBone" in node) this.bones.set(boneId(node.name), node);
      });
    }
    if (clip) sampleMotion(clip, phase, this.bones, this.remember);
    if (!edit) return;
    // The rifle holder is parented to the wrist. Keep its solved world pose
    // while moving the hand relative to it. Apply item and grip edits last.
    if (item && !item.matrixAutoUpdate) {
      this.holder = item;
      this.matrix.copy(item.matrix);
      item.updateWorldMatrix(true, false);
      this.world.copy(item.matrixWorld);
    }
    for (const name in edit) {
      const bone = this.bones.get(name);
      if (!bone) continue;
      this.remember(bone);
      adjust(bone, edit[name], phase);
    }
    if (!item) return;
    if (this.holder && item.parent) {
      item.parent.updateWorldMatrix(true, false);
      item.matrix.copy(item.parent.matrixWorld).invert().multiply(this.world);
      item.matrixWorldNeedsUpdate = true;
    }
    if (edit[GRIP] && !id.startsWith("free.")) {
      this.grip ??= new GripMotion(this.bones);
      offsetAt(edit[GRIP], phase, delta, mm);
      this.gripFraction = this.grip.move(item, id.startsWith("rifle."), delta, mm, this.remember);
    }
    // An item-only adjustment must never reorient the axes of an existing
    // shared shift or change either hand's target.
    if (edit[ITEM]) {
      item.updateWorldMatrix(true, false);
      this.world.copy(item.matrixWorld);
      if (this.holder) item.matrix.decompose(item.position, item.quaternion, item.scale);
      else this.remember(item);
      adjust(item, edit[ITEM], phase);
      item.updateMatrix();
      return this.world;
    }
  }
}
