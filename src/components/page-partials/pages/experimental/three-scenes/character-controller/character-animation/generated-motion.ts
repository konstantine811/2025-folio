import { Quaternion, type Object3D } from "three";

export type MotionId = `motion.${string}`;
export type MotionRig = "hub" | "obrii";
export type GeneratedMotion = {
  id: MotionId;
  name: string;
  frames: number;
  /** Local hip translation in the target rig's units, sampled at 30 Hz. */
  hips: number[];
  /** Normalized signed 16-bit XYZW values, one rotation per bone per frame. */
  rotations: Record<string, number[]>;
};
export type MotionLibrary = Partial<Record<MotionRig, GeneratedMotion[]>>;

const joints = new Set(["hips", "spine", "spine1", "spine2", "neck", "head",
  ...["left", "right"].flatMap(side => ["shoulder", "arm", "forearm", "hand", "upleg", "leg", "foot", "toebase"].map(part => side + part)),
]);

export const isMotionId = (id: unknown): id is MotionId =>
  typeof id === "string" && /^motion\.[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id);

export function readMotion(value: GeneratedMotion, rig: MotionRig): GeneratedMotion | undefined {
  if (!value || !isMotionId(value.id) || typeof value.name !== "string") return;
  const { id, name, frames, hips, rotations } = value;
  if (!Number.isInteger(frames) || frames < 2 || frames > 300 || !Array.isArray(hips) || hips.length !== frames * 3
    || hips.some(n => !Number.isFinite(n) || Math.abs(n) > (rig === "obrii" ? 6 : 600))) return;
  if (!rotations || Object.keys(rotations).length !== joints.size) return;
  for (const joint of joints) {
    const track = rotations[joint];
    if (!Array.isArray(track) || track.length !== frames * 4) return;
    for (let k = 0; k < track.length; k += 4) {
      let magnitude = 0;
      for (let j = k; j < k + 4; j++) {
        if (!Number.isInteger(track[j])) return;
        magnitude += track[j] ** 2;
      }
      if (Math.abs(magnitude / (32767 ** 2) - 1) > .002) return;
    }
  }
  return { id, name: name.trim().slice(0, 60) || "Kimodo", frames, hips, rotations };
}

export function readMotions(library?: MotionLibrary): MotionLibrary | undefined {
  const result: MotionLibrary = {};
  for (const rig of ["hub", "obrii"] as const) {
    const clips = library?.[rig];
    if (!Array.isArray(clips)) continue;
    const seen = new Set<string>();
    for (const item of clips) {
      const clip = readMotion(item, rig);
      if (clip && !seen.has(clip.id)) {
        (result[rig] ??= []).push(clip);
        seen.add(clip.id);
      }
    }
  }
  return result.hub || result.obrii ? result : undefined;
}

const end = new Quaternion();

/** Shared by the timeline and Play. The physics controller owns world travel. */
export function sampleMotion(clip: GeneratedMotion, phase: number, nodes: Map<string, Object3D>, remember: (n: Object3D) => void) {
  const time = Math.max(0, Math.min(1, phase)) * (clip.frames - 1);
  const a = Math.floor(time), b = Math.min(a + 1, clip.frames - 1), t = time - a;
  for (const id in clip.rotations) {
    const node = nodes.get(id);
    if (!node) continue;
    remember(node);
    const values = clip.rotations[id];
    node.quaternion.fromArray(values, a * 4).normalize().slerp(end.fromArray(values, b * 4).normalize(), t);
    if (id === "hips") {
      for (let i = 0; i < 3; i++) node.position.setComponent(i, clip.hips[a * 3 + i] * (1 - t) + clip.hips[b * 3 + i] * t);
    }
  }
}
