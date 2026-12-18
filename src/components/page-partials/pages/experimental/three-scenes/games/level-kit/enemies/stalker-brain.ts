import { MathUtils, Vector3, type Vector3Like } from "three";
import { WALKABLE_NORMAL_Y } from "../../../character-controller/physics/ray-cast";
import { detour, type Terrain } from "./enemy-navigation";
import type { PlayerSight } from "./level-combat";

export type StalkerMotion = "Idle" | "SandWalk" | "Sprint" | "Bound" | "Pounce" | "Claw";
export const STALKER_SCALE = 2.8;
type Leap = "Bound" | "Pounce";
// Timings in source frames at 30 Hz. Play the in-place actions and
// reproduce their travel once, on the kinematic body.
const leaps = {
  Bound: { take: 18, land: 54, end: 78, speed: 4.25, height: 0.697, span: 1.87 },
  Pounce: { take: 16, land: 40, end: 64, speed: 3.6, height: 0.335, span: 0.94 },
};
// The swipe meets the player on the inward pass. The two-handed strike
// comes down with the landing, well after the apex of the jump.
export const IMPACT_FRAME = { Claw: 22, Pounce: leaps.Pounce.land + 1 };
const STANDOFF = 1.33;
const WALK_STRIDE = 0.492 * STALKER_SCALE;
export const SPRINT_STRIDE = 4.8;
const CHASE_SPEED = 10;
const POUNCE_TIME = IMPACT_FRAME.Pounce / (30 * leaps.Pounce.speed);
const distance = (a: Vector3Like, b: Vector3Like) => Math.hypot(a.x - b.x, a.z - b.z);
const gap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class StalkerBrain {
  readonly home: Vector3;
  readonly lastKnown = new Vector3();
  readonly strikeFrom = new Vector3();
  motion: StalkerMotion = "Idle";
  time = 0;
  lift = 0;
  visible = false;
  contact: "sight" | "sound" | "hit" | "memory" | null = null;
  cue: "step" | "land" | "windup" | null = null;
  private readonly eye = new Vector3();
  private readonly candidate = new Vector3();
  private readonly launch = new Vector3();
  private readonly landing = new Vector3();
  private readonly preyVelocity = new Vector3();
  private readonly homeYaw: number;
  private route: Vector3[] = [];
  private memory = 0;
  private replan = 0;
  private scan = 0;
  private sinceSight = 0;
  private windup: number;
  private retryLeap = 0;
  private hitStop = 0;

  get jumpTarget() {
    return this.motion === "Bound" || this.motion === "Pounce" ? this.landing : this.position;
  }

  connected() {
    this.hitStop = this.motion === "Pounce" ? 0.065 : 0.045;
  }

  constructor(readonly position: Vector3, public yaw: number, phase = 0, readonly label = "Піщаний Сталкер") {
    this.home = position.clone();
    this.homeYaw = yaw;
    this.time = 3.2 * phase;
    this.windup = 0.1 + phase * 0.06;
  }

  alert(point: Vector3Like, hit = false) {
    if (!hit && this.position.distanceToSquared(point) > 55 ** 2) return;
    this.lastKnown.copy(point);
    this.memory = 12;
    this.contact = hit ? "hit" : "sound";
  }

  private sense(player: Vector3Like, terrain: Terrain, upper?: PlayerSight["upperBody"]) {
    const tracking = this.contact === "sight";
    this.eye.copy(this.position).y += 2.32;
    this.candidate.copy(player);
    this.visible = this.eye.distanceToSquared(player) < 36 ** 2 &&
      (terrain.clear(this.eye, this.candidate) || !!upper && (terrain.clear(this.eye, upper.chest) || terrain.clear(this.eye, upper.head)));
    if (this.visible) {
      if (tracking && this.sinceSight > 0) {
        this.preyVelocity.subVectors(player, this.lastKnown).setY(0).divideScalar(this.sinceSight).clampLength(0, 8);
      } else this.preyVelocity.setScalar(0);
      this.sinceSight = 0;
      // Leave the detour as soon as the player is reachable directly again.
      const p = this.position;
      if (this.route.length && terrain.step(p, player.x - p.x, player.z - p.z, this.candidate)) this.route.length = 0;
      this.lastKnown.copy(player);
      this.memory = 12;
      this.contact = "sight";
    } else if (this.memory <= 0) {
      if (this.contact) this.route.length = 0;
      this.contact = null;
    } else if (this.contact === "sight" || this.memory < 11) {
      this.contact = "memory";
    }
  }

  private turn(yaw: number, dt: number) {
    const turn = (this.memory > 0 ? 11 : 4.6) * dt;
    this.yaw += MathUtils.clamp(gap(yaw - this.yaw), -turn, turn);
  }

  private start(motion: StalkerMotion) {
    if (this.motion === motion) return;
    this.motion = motion;
    this.time = 0;
    if (motion === "Claw" || motion === "Pounce") this.cue = "windup";
  }

  private wait(dt: number) {
    this.start("Idle");
    this.time = (this.time + dt) % 3.2;
    return false;
  }

  private arc(out: Vector3, kind: Leap, frame: number) {
    const { take, land, height, span } = leaps[kind];
    const phase = MathUtils.clamp((frame - take) / (land - take), 0, 1);
    // The first and last 0.128 model units are the push and the landing skid.
    const lead = 0.128, roll = 2 * lead * (land - take) / span;
    const push = Math.max(0, 1 - Math.max(0, take - frame) / roll);
    const skid = Math.max(0, 1 - Math.max(0, frame - land) / roll);
    const travel = (lead * push ** 2 + phase * span + lead * (1 - skid ** 2)) / (span + 2 * lead);
    const lift = 4 * phase * (1 - phase) * height * STALKER_SCALE;
    out.lerpVectors(this.launch, this.landing, travel).y += lift;
    return lift;
  }

  private tryLeap(kind: Leap, length: number, terrain: Terrain, yaw = this.yaw) {
    this.retryLeap = kind === "Bound" ? 0.18 : 0.1;
    const p = this.position;
    const x = p.x + length * Math.sin(yaw), z = p.z + length * Math.cos(yaw);
    const floor = terrain.ground(x, z, p.y + 0.55, 1.35);
    if (!floor || floor.ny < WALKABLE_NORMAL_Y) return false;
    this.launch.copy(p);
    this.landing.set(x, floor.y, z);
    if (!terrain.leapClear(this, this.landing)) return false;
    // A low fence may fit under the arc. A wall, a ceiling or an unsafe
    // landing cancels the leap before the animation commits.
    const { take, land, end } = leaps[kind];
    this.eye.copy(p);
    for (let i = 0; i <= 9; i++) {
      this.arc(this.candidate, kind, i === 9 ? end : take + i * (land - take) / 8);
      if (!terrain.flightClear(this.eye, this.candidate)) return false;
      this.eye.copy(this.candidate);
    }
    this.yaw = yaw;
    this.start(kind);
    return true;
  }

  private inReach(player: Vector3Like, terrain: Terrain) {
    const p = this.position;
    const range = distance(p, player);
    this.strikeFrom.copy(p).y += this.motion === "Pounce" ? 1.22 : 1.54;
    this.candidate.copy(player);
    const forward = (player.x - p.x) * Math.sin(this.yaw) + (player.z - p.z) * Math.cos(this.yaw);
    return range <= 2.02 && forward >= range * 0.62 &&
      Math.abs(player.y - this.strikeFrom.y) < 1.17 && terrain.clear(this.strikeFrom, this.candidate);
  }

  /** A single chance to connect. The posed claws and collider still have
   * to reach the player. Keep the heading fixed so the player can dodge. */
  update(dt: number, player: Vector3Like, terrain: Terrain, upper?: PlayerSight["upperBody"]) {
    this.cue = null;
    this.replan -= dt;
    this.retryLeap -= dt;
    this.memory -= dt;
    this.sinceSight += dt;
    if ((this.scan -= dt) <= 0) {
      this.sense(player, terrain, upper);
      this.scan = this.visible && distance(this.position, player) < 8 ? 0.05 : 0.1;
    }
    const motion = this.motion;
    if (motion === "Claw" || motion === "Bound" || motion === "Pounce") {
      const pause = Math.min(dt, this.hitStop);
      this.hitStop -= pause;
      const before = this.time;
      const impact = motion === "Bound" ? Infinity : IMPACT_FRAME[motion] / 30;
      this.time += (dt - pause) * (motion === "Claw" ? 2.45 : leaps[motion].speed);
      // Always render the actual contact pose, even at 10 fps.
      const strike = before < impact && this.time >= impact;
      if (strike) this.time = impact;
      const frame = this.time * 30;
      if (motion !== "Claw") {
        this.lift = this.arc(this.position, motion, frame);
        if (before * 30 < leaps[motion].land && frame >= leaps[motion].land) this.cue = "land";
      }
      if (strike) return this.inReach(player, terrain);
      if (frame >= (motion === "Claw" ? 56 : leaps[motion].end)) this.start("Idle");
      return false;
    }

    const p = this.position;
    const goal = this.memory > 0 ? this.lastKnown : this.home;
    const range = distance(p, goal);
    if (!this.visible) this.windup = 0.12;
    else this.windup -= dt;
    while (this.route.length && distance(p, this.route[this.route.length - 1]) < 0.14) this.route.pop();
    if (range < 0.45 && !this.visible) {
      this.route.length = 0;
      this.turn(this.memory > 0 ? this.yaw + dt : this.homeYaw, dt);
      this.memory = Math.min(this.memory, 2.5);
      return this.wait(dt);
    }

    const target = this.route[this.route.length - 1] ?? goal;
    const direction = Math.atan2(goal.x - p.x, goal.z - p.z);
    const angle = Math.atan2(target.x - p.x, target.z - p.z);
    this.turn(angle, dt);
    if (Math.abs(gap(angle - this.yaw)) > 0.6) return this.wait(dt);
    const aligned = Math.abs(gap(direction - this.yaw)) < 0.1;
    if (this.visible && aligned && range < STANDOFF - 0.01 && !this.route.length) {
      // At point-blank range, give the swing room if the floor allows it.
      const back = Math.min(STANDOFF - range, 5 * dt);
      if (terrain.advance(this, -back * Math.sin(direction), -back * Math.cos(direction), this.candidate)) {
        p.copy(this.candidate);
        return this.wait(dt);
      }
    }
    if (this.visible && aligned && this.windup <= 0 && !this.route.length) {
      this.yaw = direction;
      if (this.retryLeap <= 0) {
        // Leave a short run-up to the attack, but avoid compressing the
        // leap so far that the descent catches a low fence.
        const bound = Math.min(8.6, range - 2.2, Math.max(4.5, range - 3.15));
        if (range >= 6 && this.tryLeap("Bound", bound, terrain)) return false;
        if (range <= 4.8) {
          // Lead a fleeing target once, before take-off. Account for the
          // last bit of skid after the claws meet the player.
          const aim = this.candidate.copy(goal).addScaledVector(this.preyVelocity, POUNCE_TIME + this.sinceSight);
          const d = distance(p, aim);
          const yaw = Math.atan2(aim.x - p.x, aim.z - p.z);
          if (d > 1.8 && d <= 5.4 && Math.abs(gap(yaw - direction)) < 0.6 &&
              this.tryLeap("Pounce", (d - STANDOFF) * 1.06, terrain, yaw)) return false;
        }
      }
      if (range <= 1.7 && this.inReach(player, terrain)) {
        this.start("Claw");
        return false;
      }
    }
    if (this.visible && range < 1.45 && !this.route.length && (this.windup > 0 || !aligned)) return this.wait(dt);

    const hunting = this.memory > 0;
    const speed = hunting ? CHASE_SPEED : WALK_STRIDE / 2.4;
    // Leave space for contact even if a slow frame covers a whole metre.
    const remaining = this.visible && target === goal ? range - STANDOFF : distance(p, target);
    if (remaining <= 0) return this.wait(dt);
    const stride = Math.min(remaining, speed * dt);
    // A long frame must not skip a ledge or slide a full metre around a
    // neighbour. Use the same swept step for every part of a sprint.
    const steps = Math.ceil(stride / 0.2);
    const x = p.x, z = p.z;
    for (let i = 0; i < steps; i++) {
      const heading = Math.atan2(target.x - p.x, target.z - p.z);
      const part = stride / steps;
      if (!terrain.advance(this, part * Math.sin(heading), part * Math.cos(heading), this.candidate)) {
        if (this.replan <= 0) {
          this.replan = 1;
          this.route = detour(p, goal, terrain);
        }
        break;
      }
      const step = distance(p, this.candidate);
      if (step < 1e-6) break;
      p.copy(this.candidate);
    }
    const moved = Math.hypot(p.x - x, p.z - z);
    if (moved < 1e-5) return this.wait(dt);
    this.start(hunting ? "Sprint" : "SandWalk");
    const next = this.time + moved * 2.4 / (hunting ? SPRINT_STRIDE : WALK_STRIDE);
    if (Math.floor(next / 1.2) !== Math.floor(this.time / 1.2)) this.cue = "step";
    this.time = next % 2.4;
    return false;
  }
}
