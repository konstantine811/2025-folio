import { Vector3 } from "three";
import { takeHips } from "../enemies/zombie-takes";

/** Recorded deaths of the infected, in seconds: over backwards from rounds in
 * the chest, on the face from rounds in the back. Up to `stand` the body still
 * holds itself up, at `land` it hits the floor. */
export const FALLS = {
  back: { take: "death", stand: 1.3, land: 1.84 },
  front: { take: "dying", stand: .7, land: 2.24 },
} as const;
export type FallSide = keyof typeof FALLS;

/** Height of the hips of the shared body. Zero until its poses are baked. */
export const falls = { standing:0 };
const spot = new Vector3();

/** Metres the hips have travelled forwards by `t`, for a body of size 1. */
export const fallPath = (side: FallSide, t: number) => falls.standing && takeHips(FALLS[side].take,t,spot).z*falls.standing;
