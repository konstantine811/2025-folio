import { MathUtils, Vector3 } from "three";
import type { Terrain } from "./enemy-navigation";

export const STALKER_SCALE = 2.8;
export const SPRINT_STRIDE = 6.4;
export const SPRINT_CYCLE = 0.64;
export type Leap = "Bound" | "Pounce";

// These are pose landmarks in the source GLB, in frames at 30 Hz.
// Durations in Play are seconds. Keep the contact key exact for claw IK.
const poses = {
  Bound: { load: 12, take: 18, land: 54, end: 78, lift: 0.697 },
  Pounce: { load: 10, take: 16, land: 40, end: 64, lift: 0.335 },
};
export const IMPACT_FRAME = { Claw: 22, Pounce: poses.Pounce.land + 1 };
export const CLAW_IMPACT = 0.31;
export const CLAW_END = 0.84;
const POUNCE_PREP = 0.15, CONTACT_DELAY = 0.018;
const pounceFlight = (length: number) => Math.max(0.332, length / 15.5);
export const pounceImpact = (length: number, prep = POUNCE_PREP) => prep + pounceFlight(length) + CONTACT_DELAY;
const GRAVITY = 9.81 * 3; // same gravity scale as the player
const mix = MathUtils.lerp;

// Let the shoulder load, whip the claws through contact, then let the
// weight roll back onto the heels. Hit stop pauses this same clock.
export function clawFrame(t: number) {
  if (t < 0.21) return 14 * t / 0.21;
  if (t < CLAW_IMPACT) return mix(14, IMPACT_FRAME.Claw, (t - 0.21) / (CLAW_IMPACT - 0.21));
  if (t < 0.43) return mix(IMPACT_FRAME.Claw, 29, (t - CLAW_IMPACT) / (0.43 - CLAW_IMPACT));
  return mix(29, 56, (t - 0.43) / (CLAW_END - 0.43));
}

/** One committed trajectory, shared by the clearance sweep and the rig.
 * The original vertical translation is removed once at render time. */
export class StalkerLeap {
  private readonly from = new Vector3();
  private readonly probe = new Vector3();
  private readonly previous = new Vector3();
  private pose = poses.Bound;
  take = 0;
  private air = 0;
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
    out.y = mix(this.from.y, this.to.y, phase) + 0.5 * GRAVITY * elapsed * (this.air - elapsed);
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
