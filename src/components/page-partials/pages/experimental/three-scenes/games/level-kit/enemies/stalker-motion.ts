import { MathUtils, Vector3 } from "three";
import type { Terrain } from "./enemy-navigation";
import { takeSeconds } from "./zombie-takes";

export const STALKER_SCALE = 2.8;
export const SPRINT_STRIDE = 6.4;
export const SPRINT_CYCLE = 0.64;
/** Metres and seconds of one cycle of the recorded walk at the size of the Stalker, and of its idle. */
export const WALK_STRIDE = 2.15, WALK_CYCLE = takeSeconds("walk"), IDLE_CYCLE = takeSeconds("idle");
/** The recorded run, which a body of this size can only hurry so much. */
export const RUN_STRIDE = 3.85, RUN_CYCLE = takeSeconds("run"), RUN_HURRY = 1.08;
export type Leap = "Bound" | "Pounce";

// These are pose landmarks in the source GLB, in frames at 30 Hz.
// Durations in Play are seconds. Keep the contact key exact for claw IK.
const poses = {
  Bound: { load: 12, take: 18, land: 54, end: 78, lift: 0.697 },
  Pounce: { load: 10, take: 16, land: 40, end: 64, lift: 0.335 },
};
export const IMPACT_FRAME = { Claw: 31, Bite: 29, Pounce: poses.Pounce.land + 1 };
export const CLAW_IMPACT = 0.62;
export const CLAW_END = 1.5;
const POUNCE_PREP = 0.21, CONTACT_DELAY = 0.018;
const pounceFlight = (length: number) => Math.max(0.42, length / 13.5);
export const pounceImpact = (length: number, prep = POUNCE_PREP) => prep + pounceFlight(length) + CONTACT_DELAY;
const GRAVITY = 9.81 * 3; // same gravity scale as the player
const mix = MathUtils.lerp;
/** Highest point of a pounce over the floor, metres. */
const POUNCE_RISE = 0.98;

/** Read a recording by landmarks: seconds in Play against its frames at 30 Hz. */
const retimed = (marks: readonly (readonly [number, number])[]) => (t: number) => {
  let i = 1;
  while (i < marks.length - 1 && marks[i][0] <= t) i++;
  const [from, a] = marks[i - 1], [to, b] = marks[i];
  return mix(a, b, MathUtils.clamp((t - from) / (to - from), 0, 1));
};

// Attacks play at the speed they were recorded at. The swipe takes a second to
// wind up, so it starts with the arm already going back.
export const clawFrame = retimed([[0, 12], [0.4, 24], [CLAW_IMPACT, IMPACT_FRAME.Claw], [0.92, 40], [CLAW_END, 58]]);

/** Seize the shoulders, sink the teeth in, tear, then push the prey away. */
export const BITE = { impact: 0.66, end: 2.6, frame: retimed([[0, 9], [0.4, 21], [0.66, IMPACT_FRAME.Bite], [1.75, 62], [2.6, 88]]) };

/** Bend down and scream over a fallen player. */
export const SCREAM = { end: 2.1, frame: retimed([[0, 8], [2.1, 75]]) };

/** One committed trajectory, shared by the clearance sweep and the rig.
 * The original vertical translation is removed once at render time. */
export class StalkerLeap {
  private readonly from = new Vector3();
  private readonly probe = new Vector3();
  private readonly previous = new Vector3();
  private pose = poses.Bound;
  take = 0;
  private air = 0;
  private gravity = GRAVITY;
  private roll = 0;
  private lip = 0;
  private carry = 0;
  land = 0;
  end = 0;

  constructor(private readonly to: Vector3, private readonly prep = POUNCE_PREP) {}

  get impact() {
    return this.pose === poses.Pounce ? this.land + CONTACT_DELAY : Infinity;
  }

  plan(kind: Leap, from: Vector3, terrain: Terrain, ledge: boolean, pace: number) {
    this.from.copy(from);
    this.pose = poses[kind];
    const length = Math.hypot(this.to.x - from.x, this.to.z - from.z);
    const rise = Math.abs(this.to.y - from.y);
    const close = kind === "Pounce";
    this.take = close ? this.prep : ledge ? 0.23 : 0.19;
    // Solve the two halves of a ballistic arc over the higher surface.
    // A longer jump also needs enough airtime to carry the horizontal run.
    const clearance = ledge ? 0.72 : 0.68;
    const flight = Math.sqrt(2 * (rise + clearance) / GRAVITY) + Math.sqrt(2 * clearance / GRAVITY);
    this.air = close ? pounceFlight(length) : Math.max(flight, length / 13);
    // A long pounce stays low instead of soaring over the player.
    this.gravity = close ? Math.min(GRAVITY, 8 * POUNCE_RISE / this.air ** 2) : GRAVITY;
    // Carry the incoming stride through compression. Integrate from the
    // approach velocity to zero as the planted legs take over the push.
    this.carry = Math.min(0.16, 0.5 * this.take * pace / length);
    this.lip = 0;
    if (this.clear(terrain, length)) return true;
    if (close) return false;
    if (ledge) {
      // Flush against a ledge, push off vertically until the feet clear
      // the rim, then kick away from the wall. Reverse for a close drop.
      this.lip = 1 - 2 * Math.sqrt(2 * clearance / GRAVITY) / this.air;
      this.carry = 0;
      if (length > (1 - this.lip) * this.air * 16) return false;
    } else {
      // The low travelling arc may be blocked by a fence.
      this.air = 0.72;
      this.gravity = GRAVITY;
    }
    return this.clear(terrain, length);
  }

  private clear(terrain: Terrain, length: number) {
    this.land = this.take + this.air;
    this.end = this.land + (this.pose === poses.Pounce ? 0.34 : 0.29);
    // Integrate a short push and braking step either side of the flight.
    // Limit their travel to what the planted feet can reach.
    this.roll = this.lip ? 0 : Math.min(0.085, 0.7 * this.air / length);
    this.previous.copy(this.from);
    for (let i = 0; i <= 13; i++) {
      this.sample(this.probe, i === 13 ? this.end : this.take + i * this.air / 12);
      if (!terrain.flightClear(this.previous, this.probe)) return false;
      this.previous.copy(this.probe);
    }
    return true;
  }

  sample(out: Vector3, t: number) {
    const elapsed = MathUtils.clamp(t - this.take, 0, this.air);
    const phase = elapsed / this.air;
    let travel = phase;
    if (this.lip) {
      travel = this.to.y > this.from.y ? Math.max(0, phase - this.lip) / (1 - this.lip)
        : Math.min(1, phase / (1 - this.lip));
    } else if (this.roll) {
      const push = MathUtils.clamp((t - this.take) / this.roll + 1, 0, 1);
      const stop = MathUtils.clamp((this.land - t) / this.roll + 1, 0, 1);
      travel = (elapsed + 0.5 * this.roll * (push * push + 1 - stop * stop)) / (this.air + this.roll);
      const compression = Math.max(0, 1 - t / this.take);
      travel = this.carry * (1 - compression * compression) + (1 - this.carry) * travel;
    }
    out.lerpVectors(this.from, this.to, travel);
    out.y = mix(this.from.y, this.to.y, phase) + 0.5 * this.gravity * elapsed * (this.air - elapsed);
    return 4 * phase * (1 - phase) * this.pose.lift * STALKER_SCALE;
  }

  frame(t: number) {
    const { load, take, land, end } = this.pose;
    const crouch = this.take * 0.62;
    if (t < crouch) return load * t / crouch;
    if (t < this.take) return mix(load, take, (t - crouch) / (this.take - crouch));
    if (t < this.land) return mix(take, land, (t - this.take) / this.air);
    // Absorb the landing through bent knees before recovering. The first
    // 18 ms bring the two-handed attack onto its exact contact pose.
    const settle = this.land + 6 * CONTACT_DELAY;
    if (t < settle) return land + (t - this.land) / CONTACT_DELAY;
    return mix(land + 6, end, (t - settle) / (this.end - settle));
  }
}
