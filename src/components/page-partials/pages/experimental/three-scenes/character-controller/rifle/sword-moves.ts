import { MathUtils } from "three";
import baked from "./sword-travel.json";
import { CUT_TIME, SAW_PERIOD } from "./weapons";

const pack = (name: string) => encodeURI("/3d-models/animations-pack/" + name + ".fbx");
export const SWORD_URLS = [
  pack("Great Sword Pack/great sword slash (2)"),
  pack("Great Sword Pack/great sword slash"),
  pack("Great Sword Pack/great sword jump attack"),
  pack("Great_Sword/Great Sword High Spin Attack"),
  pack("Equip/Pro Melee Axe Pack/standing melee run jump attack"),
  pack("Great Sword Pack/great sword casting"),
];
/** Pelvis travel of each recording: metres forward, metres sideways and
 * the height of the lower foot over the floor, per frame at 30 fps. */
const TRAVEL = [baked.combo, baked.slash, baked.jump, baked.spin, baked.leap, baked.kneel];

export type SwordMove = {
  clip: number;
  start: number;
  /** The blade crosses the centre line. Maps to CUT_TIME. */
  hit: number;
  /** Where the next cut of the series picks up, or the end of the recovery. */
  end: number;
  /** Follow-through frame that returns to guard when the series stops here. */
  rest: number;
  seconds: number;
  /** The body is already in the air by itself: leave out the recorded hop. */
  falling?: boolean;
  /** Bends the back this far down at contact, in radians. */
  lean?: number;
};

// "slash (2)" is one recording of three linked cuts with three real steps.
// Adjacent cuts share a frame, so a held series never returns to idle.
const SERIES: SwordMove[] = [
  { clip: 0, start: 17, hit: 25.5, end: 41, rest: 29.5, seconds: .74 },
  { clip: 0, start: 41, hit: 53, end: 67.3, rest: 57, seconds: .72 },
  { clip: 0, start: 67.3, hit: 80, end: 106, rest: 106, seconds: .95 },
];
const COUNTER: SwordMove = { clip: 1, start: 10, hit: 19.7, end: 36, rest: 36, seconds: .62 };
const LEAP: SwordMove = { clip: 2, start: 14, hit: 33.5, end: 58, rest: 58, seconds: 1.12 };
const TURN: SwordMove = { clip: 3, start: 1, hit: 11.7, end: 48, rest: 48, seconds: 1.22 };
// Against a body on the ground: the first cut of the series bent down to it,
// both hands from above onto one knee, and the leap that drives the edge into the floor.
const LOW: SwordMove[] = [
  { clip: 0, start: 17, hit: 27, end: 41, rest: 31, seconds: .8, lean: .5 },
  { clip: 5, start: 49, hit: 72, end: 124, rest: 124, seconds: 1.02 },
];
const FINISHER: SwordMove = { clip: 4, start: 19, hit: 53, end: 96, rest: 96, seconds: 1.84 };

// From a height: the blade stays over the head for the whole fall and comes down with the landing.
export const PLUNGE: SwordMove = { clip: 4, start: 30, hit: 53, end: 96, rest: 96, seconds: 1.5, falling: true };

export const lowMove = (attack: number) => LOW[attack] ?? FINISHER;

export function swordMove(attack: number, riposte: boolean) {
  return riposte ? COUNTER : attack === 3 ? LEAP : attack === 4 ? TURN : SERIES[attack];
}

/** `flow` is 1 while the series continues, 0 when this cut is the last. */
export function swordFrame({ start, hit, end, rest }: SwordMove, time: number, flow: number) {
  if (time <= CUT_TIME) return MathUtils.mapLinear(Math.max(0, time), 0, CUT_TIME, start, hit);
  const t = Math.min(1, (time - CUT_TIME) / (SAW_PERIOD - CUT_TIME));
  const settle = rest === end ? t : 1 - (1 - t) ** 2;
  return hit + MathUtils.lerp((rest - hit) * settle, (end - hit) * t, flow);
}

export function swordTravel(clip: number, frame: number, axis: "z" | "x" | "air" = "z") {
  const values = TRAVEL[clip][axis];
  const i = MathUtils.clamp(Math.floor(frame), 0, values.length - 2);
  return MathUtils.lerp(values[i], values[i + 1], MathUtils.clamp(frame - i, 0, 1));
}
