import { MathUtils, Quaternion, Vector3, type Group, type Interpolant, type Object3D } from "three";
import { adaptMixamoClip } from "./adapt-mixamo-clip";

const pack = (file: string) => encodeURI(`/3d-models/animations-pack/${file}.fbx`);
/** The walk with empty hands by direction, a quarter turn apart, counter-clockwise from
 * forward. Every loop puts the left foot down a quarter of the way in and the right one half
 * a loop later, so neighbours blend. `travel`: metres per loop on an actor whose hips are 1.03 m up. */
const STRIDES = [
  { url: pack("Locomotion Pack/walking"), travel: 1.72 },
  { url: pack("Locomotion Pack/left strafe walking"), travel: 1.79 },
  { url: pack("Equip/Pro Melee Axe Pack/unarmed walk back"), travel: 1.18 },
  { url: pack("Locomotion Pack/right strafe walking"), travel: 1.79 },
];
export const STRIDE_URLS = STRIDES.map(s => s.url);
const FORWARD = 0, LEFT = 1, BACK = 2, RIGHT = 3;
/** What plays: a recording, or a step to the side backwards. The sideways walks turn the hips
 * where they go, so with the walk back they would pull the legs apart: on the way back the body
 * goes left with its hips to the right, and the other way round. */
const GAITS = [
  ...STRIDES.map((_, take) => ({ take, back: false })), { take: LEFT, back: true }, { take: RIGHT, back: true },
];
const LEFT_BACK = 5, RIGHT_BACK = 4;
/** Radians from straight ahead where the hips change over, on the way back and on the way ahead. */
const REAR = 1.92, FRONT = 1.4;
const ACTOR_HIPS = 1.03;

const { smoothstep } = MathUtils;
const q = new Quaternion(), sum = new Quaternion(), v = new Vector3(), at = new Vector3();

/** Walking sideways, diagonally and backwards while the body faces the camera. Straight
 * ahead the character's own walk plays; this one covers it as the direction turns away. */
export function buildStridePose(root: Object3D, sources: Group[]) {
  let hips: Object3D | undefined;
  root.traverse(o => { if (!hips && /hips$/i.test(o.name)) hips = o; });
  if (!hips) return;
  const pelvis: Object3D = hips;
  let asset: Object3D = pelvis;
  while (asset.parent && asset.parent !== root) asset = asset.parent;
  const height = pelvis.position.length();
  const takes = sources.map((source, i) => {
    let rest = 0;
    source.traverse(o => { if (!rest && /hips$/i.test(o.name)) rest = o.position.length(); });
    const clip = adaptMixamoClip({ source: source as Group, target: asset, name: "STRIDE_" + i, skipMissingBones: true, translationScale: height / rest });
    return { duration: clip.duration, tracks: new Map(clip.tracks.map(t => [t.name, (t as unknown as { createInterpolant(): Interpolant }).createInterpolant()])) };
  });
  const feet = ["left", "right"].map(side => {
    let foot: Object3D | undefined;
    root.traverse(o => { if (!foot && new RegExp(side + "foot$", "i").test(o.name)) foot = o; });
    return foot;
  });
  const weights = GAITS.map(() => 0);
  let rear = false;
  const state = { weight: 0, phase: 0 };
  const blend = (track: string, out: (values: number[], share: number, first: boolean) => void) => {
    let total = 0;
    GAITS.forEach((gait, i) => {
      const take = takes[gait.take], s = weights[i] > .001 && take.tracks.get(track);
      if (!s) return;
      total += weights[i];
      // Turned round so that the same foot carries the weight at the same time.
      out(s.evaluate((gait.back ? (2.05 - state.phase) % 1 : state.phase) * take.duration) as unknown as number[], weights[i] / total, total === weights[i]);
    });
    return total > 0;
  };

  return {
    state,
    /** `move`: velocity in the body's own frame, +Z ahead and +X to the left. */
    update(dt: number, move: Vector3, active: boolean) {
      const pace = Math.hypot(move.x, move.z), angle = Math.atan2(move.x, move.z);
      const wanted = active && pace > .15 ? smoothstep(Math.abs(angle), .2, .6) : 0;
      if (wanted && state.weight < .01 && feet[0] && feet[1]) {
        // Start on the leg that is in front now.
        const ahead = root.worldToLocal(feet[0].getWorldPosition(v)).z - root.worldToLocal(feet[1].getWorldPosition(at)).z;
        state.phase = ahead > 0 ? .3 : .8;
      }
      state.weight += (wanted - state.weight) * (1 - Math.exp(-11 * dt));
      if (state.weight < .002) return state.weight = 0;
      if (pace > .15) {
        const turn = Math.abs(angle), side = angle > 0;
        rear = turn > (rear ? FRONT : REAR);
        const t = MathUtils.clamp(rear ? turn / (Math.PI / 2) - 1 : 1 - turn / (Math.PI / 2), 0, 1);
        const along = rear ? BACK : FORWARD, across = rear ? (side ? LEFT_BACK : RIGHT_BACK) : side ? LEFT : RIGHT;
        const ease = 1 - Math.exp(-14 * dt);
        weights.forEach((w, i) => { weights[i] = w + ((i === along ? t : i === across ? 1 - t : 0) - w) * ease; });
      }
      const travel = weights.reduce((s, w, i) => s + w * STRIDES[GAITS[i].take].travel, 0) / Math.max(.01, weights.reduce((s, w) => s + w, 0));
      const unit = height * pelvis.parent!.getWorldScale(v).y / ACTOR_HIPS;
      state.phase = (state.phase + dt * pace / (travel * unit)) % 1;
      return state.weight;
    },
    bone(bone: Object3D, share = 1) {
      if (blend(bone.name + ".quaternion", (values, w, first) => {
        q.fromArray(values);
        if (first) sum.copy(q);
        else sum.slerp(q, w);
      })) bone.quaternion.slerp(sum, state.weight * share);
    },
    pelvis(share = 1) {
      if (blend(pelvis.name + ".position", (values, w, first) => {
        v.fromArray(values);
        if (first) at.copy(v);
        else at.lerp(v, w);
      })) pelvis.position.lerp(at, state.weight * share);
    },
  };
}
export type StridePose = NonNullable<ReturnType<typeof buildStridePose>>;
