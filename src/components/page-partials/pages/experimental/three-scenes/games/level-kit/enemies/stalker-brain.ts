import { MathUtils, Vector3, type Vector3Like } from "three";
import { WALKABLE_NORMAL_Y } from "../../../character-controller/physics/ray-cast";
import { detour, type Terrain } from "./enemy-navigation";
import type { PlayerSight } from "./level-combat";

export type StalkerMotion = "Idle" | "SandWalk" | "Bound" | "Pounce" | "Claw";
export const STALKER_SCALE = 2.8;
type Leap = "Bound" | "Pounce";
// Timings in source frames at 30 Hz. Play the in-place actions and
// reproduce their travel once, on the kinematic body.
const leaps = {
  Bound: { take: 18, land: 54, end: 78, speed: 1.55, height: 0.697, span: 1.87 },
  Pounce: { take: 16, land: 40, end: 64, speed: 1.15, height: 0.335, span: 0.94 },
};
// The swipe meets the player on the inward pass. The two-handed strike
// comes down with the landing, well after the apex of the jump.
export const IMPACT_FRAME = { Claw: 22, Pounce: leaps.Pounce.land };
const STANDOFF = 1.33;
const STRIDE = 0.492 * STALKER_SCALE;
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
  private readonly homeYaw: number;
  private route: Vector3[] = [];
  private memory = 0;
  private replan = 0;
  private scan = 0;
  private windup: number;
  private retryLeap = 0;
  private hitStop = 0;

  connected() {
    this.hitStop = this.motion === "Pounce" ? 0.065 : 0.045;
  }

  constructor(readonly position: Vector3, public yaw: number, phase = 0, readonly label = "Піщаний Сталкер") {
    this.home = position.clone();
    this.homeYaw = yaw;
    this.time = 3.2 * phase;
    this.windup = 0.46 + phase * 0.35;
  }

  alert(point: Vector3Like, hit = false) {
    if (!hit && this.position.distanceToSquared(point) > 55 ** 2) return;
    this.lastKnown.copy(point);
    this.memory = 12;
    this.contact = hit ? "hit" : "sound";
  }

  private sense(player: Vector3Like, terrain: Terrain, upper?: PlayerSight["upperBody"]) {
    this.eye.copy(this.position).y += 2.32;
    this.candidate.copy(player);
    this.visible = this.eye.distanceToSquared(player) < 36 ** 2 &&
      (terrain.clear(this.eye, this.candidate) || !!upper && (terrain.clear(this.eye, upper.chest) || terrain.clear(this.eye, upper.head)));
    if (this.visible) {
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
    this.yaw += MathUtils.clamp(gap(yaw - this.yaw), -4.6 * dt, 4.6 * dt);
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

  private tryLeap(kind: Leap, length: number, terrain: Terrain) {
    this.retryLeap = 0.55;
    const p = this.position;
    const x = p.x + length * Math.sin(this.yaw), z = p.z + length * Math.cos(this.yaw);
    const floor = terrain.ground(x, z, p.y + 0.55, 1.35);
    if (!floor || floor.ny < WALKABLE_NORMAL_Y) return false;
    this.launch.copy(p);
    this.landing.set(x, floor.y, z);
    // A low fence may fit under the arc. A wall, a ceiling or an unsafe
    // landing cancels the leap before the animation commits.
    const { take, land, end } = leaps[kind];
    this.eye.copy(p);
    for (let i = 0; i <= 9; i++) {
      this.arc(this.candidate, kind, i === 9 ? end : take + i * (land - take) / 8);
      if (!terrain.flightClear(this.eye, this.candidate)) return false;
      this.eye.copy(this.candidate);
    }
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
    if ((this.scan -= dt) <= 0) {
      this.sense(player, terrain, upper);
      this.scan = 0.1;
    }
    const motion = this.motion;
    if (motion === "Claw" || motion === "Bound" || motion === "Pounce") {
      const pause = Math.min(dt, this.hitStop);
      this.hitStop -= pause;
      const before = this.time;
      const impact = motion === "Bound" ? Infinity : IMPACT_FRAME[motion] / 30;
      this.time += (dt - pause) * (motion === "Claw" ? 1 : leaps[motion].speed);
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
    if (!this.visible) this.windup = 0.35;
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
      const back = Math.min(STANDOFF - range, 1.8 * dt);
      if (terrain.step(p, -back * Math.sin(direction), -back * Math.cos(direction), this.candidate)) {
        p.copy(this.candidate);
        return this.wait(dt);
      }
    }
    if (this.visible && aligned && this.windup <= 0 && !this.route.length) {
      this.yaw = direction;
      if (range <= 1.8 && this.inReach(player, terrain)) {
        this.start("Claw");
        return false;
      }
      if (this.retryLeap <= 0) {
        if (range >= 5.7 && this.tryLeap("Bound", Math.min(5.95, range - 2.6), terrain)) return false;
        // Leave room for the long fingers and the landing skid.
        if (range > 1.8 && range <= 4 && this.tryLeap("Pounce", range - STANDOFF, terrain)) return false;
      }
    }
    if (this.visible && range < 1.45 && !this.route.length && (this.windup > 0 || !aligned)) return this.wait(dt);

    const speed = this.visible || this.memory > 0 ? 1.25 : STRIDE / 2.4;
    const stride = Math.min(distance(p, target), speed * dt);
    if (terrain.step(p, stride * Math.sin(angle), stride * Math.cos(angle), this.candidate)) {
      p.copy(this.candidate);
      this.start("SandWalk");
      const next = this.time + stride * 2.4 / STRIDE;
      if (Math.floor(next / 1.2) !== Math.floor(this.time / 1.2)) this.cue = "step";
      this.time = next % 2.4;
    } else {
      this.start("Idle");
      if (this.replan <= 0) {
        this.replan = 1;
        this.route = detour(p, goal, terrain);
      }
    }
    return false;
  }
}
