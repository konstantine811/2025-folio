import { MathUtils, Vector3, type Vector3Like } from "three";
import { WALKABLE_NORMAL_Y } from "../../../character-controller/physics/ray-cast";
import { RADIUS, type Terrain } from "./enemy-navigation";
import { Waypoint } from "./enemy-pathfinding";
import type { PlayerSight } from "./level-combat";
import {
  CLAW_END, CLAW_IMPACT, clawFrame, pounceImpact, SPRINT_CYCLE, SPRINT_STRIDE,
  STALKER_SCALE, StalkerLeap, type Leap,
} from "./stalker-motion";

export type StalkerMotion = "Idle" | "SandWalk" | "Sprint" | "Bound" | "Pounce" | "Claw";
const STANDOFF = 1.33;
const MAX_CLIMB = 3.2, MAX_BOUND = 8.6, MAX_DROP = 6.5;
// Seconds without getting anywhere before a goal counts as unreachable,
// and how long the same spot is then ignored in favour of a patrol.
const STUCK = 5, IGNORE = 12;
// The brain advances each gait by the distance travelled, independently of FPS.
export const STALKER_PROFILE = {
  eye: 2.32, chase: 10, burst: 12.85, pounceRange: MAX_BOUND + STANDOFF, prep: 0.15,
  walkStride: 0.492 * STALKER_SCALE, sprintStride: SPRINT_STRIDE, walkCycle: 2.4, sprintCycle: SPRINT_CYCLE,
  idleCycle: 3.2, clawRange: 1.7, clawImpact: CLAW_IMPACT, clawEnd: CLAW_END, clawFrame,
  // Fastest playback of a gait clip. Above it the feet slide a little
  // instead of the legs looking fast-forwarded. Turn rate is in rad/s.
  maxRate: Infinity, turnRate: 10,
};
export type HunterProfile = typeof STALKER_PROFILE & {
  /** Seconds for a quarter turn on rigs that can step in place. */
  pivotDuration?: number;
  fireRange?: number;
};
/** The same hunter on legs of another length: shorter strides, a little slower and quicker on its feet. */
export function resized(profile: HunterProfile, ratio: number): HunterProfile {
  const pace = Math.sqrt(ratio);
  return { ...profile, walkStride: profile.walkStride * ratio, sprintStride: profile.sprintStride * ratio,
    chase: profile.chase * pace, burst: profile.burst * pace, maxRate: profile.maxRate / pace };
}
export type Pivot = { from: number; angle: number; duration: number; phase: number; yaw: number };
// Smaller corrections can blend straight into the next stride.
const PIVOT = 0.6;
// First fan out from the approach direction. World-aligned probes catch
// narrow blocks, their corners and the near rim of a deep platform.
const LEDGE_SPOTS = [
  ...[0, 52, -52, 90, -90, 128, -128].map(deg => ({ angle: MathUtils.degToRad(deg), radius: 1.38, relative: true })),
  ...[0, 90, 180, 270, 45, 135, 225, 315].map(deg => ({ angle: MathUtils.degToRad(deg), radius: deg % 90 ? 1.16 : 1.38, relative: false })),
  { angle: 0, radius: 3, relative: true },
];
const FOOTPRINT = [[RADIUS, 0], [-RADIUS, 0], [0, RADIUS], [0, -RADIUS]];
const distance = (a: Vector3Like, b: Vector3Like) => Math.hypot(a.x - b.x, a.z - b.z);
const gap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class StalkerBrain {
  readonly home: Vector3;
  readonly lastKnown = new Vector3();
  readonly strikeFrom = new Vector3();
  /** The player cannot be hurt right now (down, or protected after a respawn): close in, but hold the attack. */
  truce = false;
  readonly pushOff = new Vector3();
  motion: StalkerMotion = "Idle";
  time = 0;
  lift = 0;
  /** Factory units run out in three lanes before acquiring a firing position. */
  departure?: Vector3;
  private exitTime = 0;
  visible = false;
  waitingForLanding = false;
  patrolling = false;
  pivot: Pivot | null = null;
  contact: "sight" | "sound" | "hit" | "memory" | "ally" | null = null;
  cue: "step" | "takeoff" | "land" | "windup" | null = null;
  readonly eye = new Vector3();
  private readonly candidate = new Vector3();
  private readonly landing = new Vector3();
  private readonly leap: StalkerLeap;
  private launchYaw = 0;
  private readonly highEye = new Vector3();
  private readonly flank: number;
  private support?: number;
  private elapsed = 0;
  private pace = 0;
  private readonly preyVelocity = new Vector3();
  private readonly homeYaw: number;
  private route: Waypoint[] = [];
  private readonly routeGoal = new Vector3();
  private readonly probeTo = new Vector3();
  private readonly probeLeap: StalkerLeap;
  private readonly anchor = new Vector3();
  private readonly unreachable = new Vector3();
  private readonly patrolCenter = new Vector3();
  private readonly patrolTarget = new Vector3();
  private stuck = 0;
  private jam = 0;
  private cornered = false;
  private keepRoute = 0;
  private ignore = 0;
  private patrolLeg = false;
  private patrolPause = 0;
  private patrolLook = 0;
  private legs = 0;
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

  /** Preserve the solved claw or blade contact only near the actual
   * strike. A hit during wind-up or recovery should still be visible. */
  get reactionWeight() {
    if (this.motion !== "Claw" && this.motion !== "Pounce") return 1;
    const contact = this.motion === "Claw" ? this.profile.clawImpact : this.leap.impact;
    return MathUtils.smoothstep(Math.abs(this.elapsed - contact), 0.01, 0.13);
  }

  get plantedFoot() {
    return this.time < (this.motion === "Sprint" ? this.profile.sprintCycle : this.profile.walkCycle) / 2 ? 0 : 1;
  }

  interruptClaw() {
    this.start("Idle");
    this.hitStop = 0;
    this.pivot = null;
    this.cue = null;
    this.windup = 0.45;
    this.replan = 0;
    this.route.length = 0;
  }

  connected() {
    this.hitStop = this.motion === "Pounce" ? 0.065 : 0.045;
  }

  constructor(readonly position: Vector3, public yaw: number, private readonly phase = 0, readonly label = "Піщаний Сталкер",
    private readonly profile: HunterProfile = STALKER_PROFILE) {
    this.leap = new StalkerLeap(this.landing, profile.prep);
    this.probeLeap = new StalkerLeap(this.probeTo, profile.prep);
    this.anchor.copy(position);
    this.home = position.clone();
    this.homeYaw = yaw;
    this.flank = phase < 0.5 ? -1 : 1;
    this.time = profile.idleCycle * phase;
    this.windup = 0.1 + phase * 0.06;
  }

  /** A spot this hunter recently failed to reach, still being ignored. */
  private ignored(q: Vector3Like) {
    const u = this.unreachable;
    return this.ignore > 0 && Math.hypot(q.x - u.x, q.z - u.z) < 3 && Math.abs(q.y - u.y) < 2;
  }

  alert(point: Vector3Like, hit = false) {
    if (!hit && (this.position.distanceToSquared(point) > 55 ** 2 || this.ignored(point))) return;
    this.lastKnown.copy(point);
    this.support = undefined;
    this.memory = 12;
    this.contact = hit ? "hit" : "sound";
  }

  private sense(player: Vector3Like, terrain: Terrain, upper?: PlayerSight["upperBody"]) {
    const tracking = this.contact === "sight";
    this.eye.copy(this.position).y += this.profile.eye;
    this.candidate.copy(player);
    this.visible = false;
    if (this.eye.distanceToSquared(player) < 36 ** 2) {
      this.visible = terrain.clear(this.eye, this.candidate) || !!upper &&
        (terrain.clear(this.eye, upper.chest) || terrain.clear(this.eye, upper.head));
      // At the foot of a ledge the lip can hide the player from a
      // crouched hunter. Check the view at full height, including headroom.
      if (!this.visible && player.y > this.eye.y) {
        this.highEye.copy(this.eye).y += 0.36;
        this.candidate.y += 0.65;
        this.visible = terrain.clear(this.eye, this.highEye) && terrain.clear(this.highEye, upper?.head ?? this.candidate);
      }
    }
    // Still in view on a spot it could not reach: patrol rather than stare.
    if (this.visible && this.ignored(player)) this.visible = false;
    let report = !this.visible && terrain.packSight(this);
    if (report && this.ignored(report)) report = undefined;
    if (this.visible) {
      if (tracking && this.sinceSight > 0) {
        this.preyVelocity.subVectors(player, this.lastKnown).setY(0).divideScalar(this.sinceSight).clampLength(0, 8);
      } else this.preyVelocity.setScalar(0);
      this.sinceSight = 0;
      // Leave the detour as soon as the player is reachable directly again.
      const p = this.position;
      // Not a route around packmates, though: the straight line ignores them.
      if (this.route.length && this.keepRoute <= 0 && terrain.step(p, player.x - p.x, player.z - p.z, this.candidate)) {
        this.route.length = 0;
      }
      this.lastKnown.copy(player);
      this.memory = 12;
      this.contact = "sight";
    } else if (report) {
      this.lastKnown.copy(report);
      this.memory = 12;
      this.contact = "ally";
    } else if (this.memory <= 0) {
      if (this.contact) this.route.length = 0;
      this.contact = null;
    } else if (this.contact === "sight" || this.contact === "ally" || this.memory < 11) {
      this.contact = "memory";
    }
    // The player's position is at the capsule centre. Only use the actual
    // surface under a sighting, so jumping in the air creates no platform.
    if (this.visible || report || this.contact === "sound" || this.contact === "hit") {
      const q = this.lastKnown;
      const floor = terrain.ground(q.x, q.z, q.y + 0.1, 2.1);
      this.support = floor && floor.ny >= WALKABLE_NORMAL_Y && floor.y < q.y - 0.25 ? floor.y : undefined;
    }
  }

  private beginPivot(offset: number) {
    const { pivotDuration } = this.profile;
    if (!pivotDuration || this.motion !== "Idle" || Math.abs(offset) <= PIVOT) return false;
    // Keep each pair of steps within reach. Recheck the target with both
    // feet planted before committing to the second half of a turnaround.
    const angle = Math.abs(offset) > MathUtils.degToRad(100) ? offset / 2 : offset;
    const duration = pivotDuration * (0.5 + Math.abs(angle) / Math.PI);
    this.pivot = { from: this.yaw, angle, duration, phase: 0, yaw: 0 };
    return true;
  }

  private turn(yaw: number, dt: number) {
    const offset = gap(yaw - this.yaw);
    if (this.pivot || this.beginPivot(offset)) return;
    const turn = (this.memory > 0 ? this.profile.turnRate - 0.4 * this.pace : 4.6) * dt;
    this.yaw += MathUtils.clamp(offset, -turn, turn);
  }

  private start(motion: StalkerMotion) {
    if (this.motion === motion) return;
    this.motion = motion;
    this.time = 0;
    this.elapsed = 0;
    if (motion !== "Sprint") this.pace = 0;
    if (motion === "Claw" || motion === "Pounce") this.cue = "windup";
  }

  private wait(dt: number) {
    this.start("Idle");
    this.time = (this.time + dt) % this.profile.idleCycle;
    return false;
  }

  private tryLeap(kind: Leap, length: number, terrain: Terrain, yaw = this.yaw) {
    this.retryLeap = kind === "Bound" ? 0.18 : 0.1;
    const p = this.position;
    const x = p.x + length * Math.sin(yaw), z = p.z + length * Math.cos(yaw);
    const floor = terrain.ground(x, z, p.y + 0.55, 1.35);
    if (!floor || floor.ny < WALKABLE_NORMAL_Y) return false;
    this.landing.set(x, floor.y, z);
    return terrain.leapClear(this, this.landing) && this.commitLeap(kind, terrain, yaw, false);
  }

  private commitLeap(kind: Leap, terrain: Terrain, yaw: number, changingLevel: boolean, keepRoute = false) {
    const pace = this.pace * Math.max(0, Math.cos(yaw - this.yaw));
    if (!this.leap.plan(kind, this.position, terrain, changingLevel, pace)) return false;
    this.launchYaw = yaw;
    if (!keepRoute) this.route.length = 0;
    this.start(kind);
    return true;
  }

  private sampleLeap(dt: number, before = 0) {
    this.turn(this.launchYaw, dt);
    if (before < this.leap.take && this.elapsed >= this.leap.take) {
      // A long frame can place the rig well into flight. Keep the actual
      // launch point for the spray, independently of the displayed pose.
      this.leap.sample(this.pushOff, this.leap.take);
      this.cue = "takeoff";
    }
    this.time = this.leap.frame(this.elapsed) / 30;
    this.lift = this.leap.sample(this.position, this.elapsed);
    return false;
  }

  /** Pick an approach on the rim facing this hunter. Spread to either
   * side when the near spot is off the platform or already reserved. */
  private platformLeap(goal: Vector3, floorY: number, direction: number, terrain: Terrain) {
    const p = this.position;
    this.retryLeap = 0.24;
    this.waitingForLanding = false;
    let beyondPlayer = false, direct = false, occupied = false;
    for (const spot of LEDGE_SPOTS) {
      const yaw = spot.relative ? direction + this.flank * spot.angle : spot.angle;
      const x = goal.x - spot.radius * Math.sin(yaw), z = goal.z - spot.radius * Math.cos(yaw);
      const dx = x - p.x, dz = z - p.z;
      const lengthSq = dx * dx + dz * dz;
      if (lengthSq < 0.2 || lengthSq > MAX_BOUND ** 2) continue;
      const floor = terrain.ground(x, z, floorY + 0.28, 0.56);
      if (!floor || floor.ny < WALKABLE_NORMAL_Y || Math.abs(floor.y - p.y) > MAX_CLIMB + 1e-5) continue;
      // Require footing under the capsule, including on narrow blocks.
      if (!FOOTPRINT.every(([ox, oz]) => (terrain.ground(x + ox, z + oz, floor.y + 0.2, 0.4)?.ny ?? 0) >= WALKABLE_NORMAL_Y)) continue;
      // Never cut through the player to get to an otherwise free spot.
      const t = MathUtils.clamp(((goal.x - p.x) * dx + (goal.z - p.z) * dz) / lengthSq, 0, 1);
      if (this.memory > 0 && Math.hypot(p.x + t * dx - goal.x, p.z + t * dz - goal.z) < 0.95) {
        beyondPlayer = true;
        continue;
      }
      this.landing.set(x, floor.y, z);
      direct = true;
      if (!terrain.leapClear(this, this.landing)) occupied = true;
      else if (this.commitLeap("Bound", terrain, Math.atan2(dx, dz), true)) return true;
    }
    this.waitingForLanding = occupied && (distance(p, goal) < 4.5 || floorY < p.y);
    // If the player is standing on the near edge, seek a side approach
    // instead of running into the wall under their feet.
    if (beyondPlayer && !direct && floorY > p.y && !this.route.length) {
      for (const sign of [this.flank, -this.flank]) {
        const side = direction + sign * Math.PI / 2;
        if (terrain.step(p, 2 * Math.sin(side), 2 * Math.cos(side), this.candidate)) {
          this.route.push(new Waypoint(this.candidate));
          break;
        }
      }
    }
    return false;
  }

  /** Search the shared navigation grid. A hunt or the way home may leap
   * between floors; a patrol leg only walks. */
  private plan(goal: Vector3, terrain: Terrain) {
    if (this.replan > 0) return;
    this.replan = 1;
    this.routeGoal.copy(goal);
    const { route, reached, incomplete } = terrain.path(this.position, goal, this.patrolling ? { self: this } : {
      self: this, climb: MAX_CLIMB, drop: MAX_DROP, budget: 700,
      canLeap: (from, to) => {
        this.probeTo.copy(to);
        return this.probeLeap.plan("Bound", from, terrain, true, 0);
      },
    });
    // Out of probes this frame: carry on shortly from the cached grid.
    if (incomplete) this.replan = 0.15;
    // Nowhere closer to go: stand and wait instead of shuffling in place.
    this.cornered = !reached && !incomplete && (!route.length || distance(route[0], this.position) < 1);
    this.route = this.cornered ? [] : route;
  }

  /** At the take-off point of a planned route, face the next floor and jump. */
  private routeLeap(landing: Waypoint, terrain: Terrain, dt: number) {
    const p = this.position;
    const yaw = Math.atan2(landing.x - p.x, landing.z - p.z);
    this.turn(yaw, dt);
    if (Math.abs(gap(yaw - this.yaw)) > 0.3 || this.retryLeap > 0) return this.wait(dt);
    this.retryLeap = 0.2;
    this.landing.copy(landing);
    // Someone is landing there or standing in the way: wait for the lane.
    if (!terrain.leapClear(this, this.landing)) return this.wait(dt);
    this.route.pop();
    if (this.commitLeap("Bound", terrain, yaw, true, true)) {
      this.elapsed = dt;
      return this.sampleLeap(dt);
    }
    // The arc from here is blocked after all. Forget the link and plan again.
    terrain.forgetLeap(p, landing);
    this.route.length = 0;
    this.replan = 0;
    return this.wait(dt);
  }

  /** Give up on a goal that hasn't come closer for a while and patrol. */
  private giveUp(goal: Vector3, dt: number) {
    if (this.memory > 0) {
      this.unreachable.copy(goal);
      this.ignore = IGNORE;
    } else if (!this.patrolling) this.home.copy(this.position);
    if (!this.patrolling) this.patrolCenter.copy(this.position);
    this.memory = 0;
    this.contact = null;
    this.visible = false;
    this.support = undefined;
    this.route.length = 0;
    this.waitingForLanding = false;
    this.patrolling = true;
    this.patrolLeg = false;
    this.patrolPause = 0.6;
    this.patrolLook = this.yaw;
    this.anchor.copy(this.position);
    this.stuck = 0;
    return this.wait(dt);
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

  private huntLeap(range: number, fleeing: boolean, terrain: Terrain, dt: number) {
    if (range > this.profile.pounceRange) return false;
    // Solve the lead before committing. A longer lunge stays in the air
    // longer, so start from maximum reach and refine the contact time.
    const aim = this.candidate;
    let d = this.profile.pounceRange;
    for (let i = 0; i < 4; i++) {
      const impact = pounceImpact(d - STANDOFF, this.profile.prep);
      // The launch consumes the current tick, just like a running step.
      const intercept = dt > 0 ? (Math.ceil(impact / dt) - 1) * dt : impact;
      aim.copy(this.lastKnown).addScaledVector(this.preyVelocity, intercept + this.sinceSight);
      d = distance(this.position, aim);
      if (d > this.profile.pounceRange) return false;
      if (this.preyVelocity.lengthSq() < 0.01) break;
    }
    const yaw = Math.atan2(aim.x - this.position.x, aim.z - this.position.z);
    if (d > 1.8 && Math.abs(gap(yaw - this.yaw)) < 0.6 &&
        this.tryLeap("Pounce", d - STANDOFF, terrain, yaw)) return true;
    // A fence or a packmate can block the low attack. Vault to the
    // approach instead, leaving room to finish on foot.
    return !fleeing && range >= 6 && this.tryLeap("Bound", range - 2.9, terrain);
  }

  /** Packmates fill the way. After a short wait, plan around them. */
  private jammed(goal: Vector3, terrain: Terrain, dt: number) {
    if ((this.jam += dt) > 0.6 && this.replan <= 0) {
      this.plan(goal, terrain);
      this.keepRoute = 1.5;
      this.jam = 0;
    }
    return this.wait(dt);
  }

  /** A single chance to connect. The posed claws and collider still have
   * to reach the player. Keep the heading fixed so the player can dodge. */
  update(dt: number, player: Vector3Like, terrain: Terrain, upper?: PlayerSight["upperBody"]) {
    this.cue = null;
    this.replan -= dt;
    this.retryLeap -= dt;
    this.memory -= dt;
    this.ignore -= dt;
    this.keepRoute -= dt;
    this.sinceSight += dt;
    if (this.departure && (distance(this.position, this.departure) < 0.65 ||
        distance(this.position, player) < 3 || (this.exitTime += dt) > 7)) {
      this.departure = undefined;
      this.route.length = 0;
      this.replan = this.scan = 0;
      this.alert(player, true);
    }
    if (this.departure) {
      this.visible = false;
      this.alert(this.departure, true);
    } else if ((this.scan -= dt) <= 0) {
      this.sense(player, terrain, upper);
      this.scan = this.visible && distance(this.position, player) < 8 ? 0.05 : 0.1;
    }
    const motion = this.motion;
    if (motion === "Claw" || motion === "Bound" || motion === "Pounce") {
      const pause = Math.min(dt, this.hitStop);
      this.hitStop -= pause;
      const before = this.elapsed;
      const impact = motion === "Claw" ? this.profile.clawImpact : this.leap.impact;
      this.elapsed += dt - pause;
      // Always render the actual contact pose, even at 10 fps.
      const strike = before < impact && this.elapsed >= impact - 1e-8;
      if (strike) this.elapsed = impact;
      if (motion === "Claw") this.time = this.profile.clawFrame(this.elapsed) / 30;
      else {
        this.sampleLeap(dt, before);
        if (before < this.leap.land && this.elapsed >= this.leap.land) this.cue = "land";
      }
      if (strike) return this.inReach(player, terrain);
      if (this.elapsed >= (motion === "Claw" ? this.profile.clawEnd : this.leap.end)) this.start("Idle");
      return false;
    }

    const p = this.position;
    if (this.pivot) {
      const step = this.pivot;
      step.phase = Math.min(1, step.phase + dt / step.duration);
      step.yaw = step.angle * MathUtils.smoothstep(step.phase, 0.05, 0.95);
      this.yaw = step.from + step.yaw;
      if (step.phase >= 1) this.pivot = null;
    }
    if (this.memory > 0) this.patrolling = false;
    if (this.patrolling) {
      // Walk a leg, then look around for a moment before the next one.
      if (!this.patrolLeg) {
        if (this.profile.pivotDuration) this.turn(this.patrolLook, dt);
        else this.yaw += 0.5 * this.flank * dt;
        if ((this.patrolPause -= dt) > 0 || this.pivot) return this.wait(dt);
        const route = terrain.wander(p, this.patrolCenter, (this.phase + 0.618 * this.legs++) % 1, this.patrolTarget, { self: this });
        if (!route) {
          this.patrolPause = 1;
          return this.wait(dt);
        }
        this.route = route;
        this.routeGoal.copy(this.patrolTarget);
        this.patrolLeg = true;
      } else if (distance(p, this.patrolTarget) < 0.45) {
        this.patrolLeg = false;
        this.route.length = 0;
        this.patrolPause = 1.2 + 1.6 * this.phase;
        this.patrolLook = this.yaw + (this.legs % 2 ? 1.2 : -1.2);
        return this.wait(dt);
      }
    }
    const goal = this.memory > 0 ? this.lastKnown : this.patrolling ? this.patrolTarget : this.home;
    const range = distance(p, goal);
    const floorY = this.memory > 0 ? this.support : goal.y;
    const differentFloor = floorY !== undefined && Math.abs(floorY - p.y) > 0.55;
    // Count the time spent without getting anywhere: walled off, out of
    // leaping range, or a queue that never clears.
    const canShoot = this.visible && !!this.profile.fireRange && range <= this.profile.fireRange;
    const closing = canShoot || this.visible && !differentFloor && range < this.profile.clawRange + 0.8;
    const resting = !this.memory && !this.patrolling && range < 0.45;
    if (closing || resting || p.distanceToSquared(this.anchor) > 1.44) {
      this.anchor.copy(p);
      this.stuck = 0;
    } else if ((this.stuck += dt) > STUCK) return this.giveUp(goal, dt);
    // Stepping back and forth around a neighbour: look for another way.
    else if (this.stuck > 1.2 && this.motion !== "Idle" && this.replan <= 0) {
      this.plan(goal, terrain);
      this.keepRoute = 1.5;
    }
    const ledge = differentFloor && Math.abs(floorY - p.y) <= MAX_CLIMB + 1e-5 && range < MAX_BOUND + 3;
    if (!this.visible) this.windup = 0.12;
    else this.windup -= dt;
    // Keep sensing and counting down while stepping. Running, jumping or
    // attacking as soon as the hips face the goal cuts off the trailing foot.
    if (this.pivot) return this.wait(dt);
    while (this.route.length && distance(p, this.route[this.route.length - 1]) < 0.14) this.route.pop();
    if (range < 0.45 && !this.visible && !ledge) {
      this.route.length = 0;
      this.turn(this.memory > 0 ? this.yaw + (this.profile.pivotDuration ? 1.2 * this.flank : dt) : this.homeYaw, dt);
      this.memory = Math.min(this.memory, 2.5);
      return this.wait(dt);
    }

    const direction = Math.atan2(goal.x - p.x, goal.z - p.z);
    if (canShoot) {
      this.route.length = 0;
      this.turn(direction, dt);
      return this.wait(dt);
    }
    if (!ledge) this.waitingForLanding = false;
    if (ledge && !this.route.length && this.beginPivot(gap(direction - this.yaw))) return this.wait(dt);
    if (ledge && this.retryLeap <= 0 && this.platformLeap(goal, floorY, direction, terrain)) {
      this.elapsed = dt;
      return this.sampleLeap(dt);
    }
    if (this.waitingForLanding) {
      // The next landing check will release this hunter as soon as the
      // lane clears. Avoid pushing into the crowd or pathfinding up a wall.
      this.turn(direction, dt);
      return this.wait(dt);
    }
    // Follow a moved goal once the current route has been walked for a while.
    if (this.route.length && distance(this.routeGoal, goal) > 3) this.plan(goal, terrain);
    const waypoint = this.route[this.route.length - 1];
    if (waypoint?.leap) return this.routeLeap(waypoint, terrain, dt);
    const target = waypoint ?? goal;
    const angle = Math.atan2(target.x - p.x, target.z - p.z);
    this.turn(angle, dt);
    if (Math.abs(gap(angle - this.yaw)) > PIVOT) return this.wait(dt);
    const aligned = Math.abs(gap(direction - this.yaw)) < 0.1;
    const fleeing = this.visible && this.preyVelocity.x * Math.sin(direction) + this.preyVelocity.z * Math.cos(direction) > 3;
    if (this.visible && aligned && range < 1.15 && !this.route.length) {
      // At point-blank range, give the swing room if the floor allows it.
      const back = Math.min(STANDOFF - range, 5 * dt);
      if (terrain.advance(this, -back * Math.sin(direction), -back * Math.cos(direction), this.candidate) &&
          distance(this.candidate, goal) > range + 1e-5) {
        p.copy(this.candidate);
        return this.wait(dt);
      }
    }
    if (this.visible && aligned && this.windup <= 0 && !this.route.length && !this.truce) {
      this.yaw = direction;
      if (!ledge && this.retryLeap <= 0 && this.huntLeap(range, fleeing, terrain, dt)) {
        this.elapsed = dt;
        return this.sampleLeap(dt);
      }
      if (range <= this.profile.clawRange && this.inReach(player, terrain)) {
        this.start("Claw");
        return false;
      }
    }
    if (this.visible && range < 1.45 && !this.route.length && (this.windup > 0 || !aligned)) return this.wait(dt);

    if (this.cornered && distance(this.routeGoal, goal) > 3) this.cornered = false;
    if (this.cornered) {
      if (this.replan > 0) {
        this.turn(direction, dt);
        return this.wait(dt);
      }
      this.cornered = false;
    }
    const hunting = this.memory > 0;
    // Leave space for contact even if a slow frame covers a whole metre.
    const remaining = this.visible && target === goal ? range - STANDOFF : distance(p, target);
    if (remaining <= 0) return this.wait(dt);
    const steer = differentFloor && range < 4.5 ? 0 : terrain.steeringOffset(this, angle, remaining);
    if (steer === null) return this.jammed(goal, terrain, dt);
    // Build speed over the first push and shorten the approach when
    // braking. The gait follows distance actually covered below.
    const limit = (fleeing ? this.profile.burst : this.profile.chase) * (1 - 0.4 * Math.abs(Math.sin(steer)));
    const speed = hunting ? Math.min(limit, this.pace + 38 * dt, Math.sqrt(90 * remaining)) : this.profile.walkStride / this.profile.walkCycle;
    const stride = Math.min(remaining, speed * dt);
    // A long frame must not skip a ledge or slide a full metre around a
    // neighbour. Use the same swept step for every part of a sprint.
    const steps = Math.ceil(stride / 0.2);
    const x = p.x, z = p.z;
    for (let i = 0; i < steps; i++) {
      const heading = Math.atan2(target.x - p.x, target.z - p.z) + steer;
      const part = stride / steps;
      if (!terrain.advance(this, part * Math.sin(heading), part * Math.cos(heading), this.candidate)) {
        this.plan(goal, terrain);
        break;
      }
      const step = distance(p, this.candidate);
      if (step < 1e-6) break;
      p.copy(this.candidate);
    }
    const moved = Math.hypot(p.x - x, p.z - z);
    if (moved < 1e-5) return this.jammed(goal, terrain, dt);
    this.jam = 0;
    this.start(hunting ? "Sprint" : "SandWalk");
    if (hunting) this.pace = moved / dt;
    const cycle = hunting ? this.profile.sprintCycle : this.profile.walkCycle;
    const next = this.time + Math.min(moved * cycle / (hunting ? this.profile.sprintStride : this.profile.walkStride),
      dt * this.profile.maxRate);
    if (Math.floor(2 * next / cycle) !== Math.floor(2 * this.time / cycle)) this.cue = "step";
    this.time = next % cycle;
    return false;
  }
}
