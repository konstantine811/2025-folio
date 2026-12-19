import { MathUtils, Vector3, type Vector3Like } from "three";
import { WALKABLE_NORMAL_Y } from "../../../character-controller/physics/ray-cast";
import { detour, RADIUS, type Terrain } from "./enemy-navigation";
import type { PlayerSight } from "./level-combat";
import {
  CLAW_END, CLAW_IMPACT, clawFrame, pounceImpact, SPRINT_CYCLE, SPRINT_STRIDE,
  STALKER_SCALE, StalkerLeap, type Leap,
} from "./stalker-motion";

export type StalkerMotion = "Idle" | "SandWalk" | "Sprint" | "Bound" | "Pounce" | "Claw";
const STANDOFF = 1.33;
const WALK_STRIDE = 0.492 * STALKER_SCALE;
const CHASE_SPEED = 10, BURST_SPEED = 12.85;
const MAX_CLIMB = 3.2, MAX_BOUND = 8.6;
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
  readonly pushOff = new Vector3();
  motion: StalkerMotion = "Idle";
  time = 0;
  lift = 0;
  visible = false;
  waitingForLanding = false;
  contact: "sight" | "sound" | "hit" | "memory" | "ally" | null = null;
  cue: "step" | "takeoff" | "land" | "windup" | null = null;
  private readonly eye = new Vector3();
  private readonly candidate = new Vector3();
  private readonly landing = new Vector3();
  private readonly leap = new StalkerLeap(this.landing);
  private launchYaw = 0;
  private readonly highEye = new Vector3();
  private readonly flank: number;
  private support?: number;
  private elapsed = 0;
  private pace = 0;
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

  get plantedFoot() {
    return this.time < (this.motion === "Sprint" ? SPRINT_CYCLE : 2.4) / 2 ? 0 : 1;
  }

  connected() {
    this.hitStop = this.motion === "Pounce" ? 0.065 : 0.045;
  }

  constructor(readonly position: Vector3, public yaw: number, phase = 0, readonly label = "Піщаний Сталкер") {
    this.home = position.clone();
    this.homeYaw = yaw;
    this.flank = phase < 0.5 ? -1 : 1;
    this.time = 3.2 * phase;
    this.windup = 0.1 + phase * 0.06;
  }

  alert(point: Vector3Like, hit = false) {
    if (!hit && this.position.distanceToSquared(point) > 55 ** 2) return;
    this.lastKnown.copy(point);
    this.support = undefined;
    this.memory = 12;
    this.contact = hit ? "hit" : "sound";
  }

  private sense(player: Vector3Like, terrain: Terrain, upper?: PlayerSight["upperBody"]) {
    const tracking = this.contact === "sight";
    this.eye.copy(this.position).y += 2.32;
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
    const report = !this.visible && terrain.packSight(this);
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

  private turn(yaw: number, dt: number) {
    const turn = (this.memory > 0 ? 10 - 0.4 * this.pace : 4.6) * dt;
    this.yaw += MathUtils.clamp(gap(yaw - this.yaw), -turn, turn);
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
    this.time = (this.time + dt) % 3.2;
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

  private commitLeap(kind: Leap, terrain: Terrain, yaw: number, changingLevel: boolean) {
    const pace = this.pace * Math.max(0, Math.cos(yaw - this.yaw));
    if (!this.leap.plan(kind, this.position, terrain, changingLevel, pace)) return false;
    this.launchYaw = yaw;
    this.route.length = 0;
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
          this.route.push(this.candidate.clone());
          break;
        }
      }
    }
    return false;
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
    if (range > MAX_BOUND + STANDOFF) return false;
    // Solve the lead before committing. A longer lunge stays in the air
    // longer, so start from maximum reach and refine the contact time.
    const aim = this.candidate;
    let d = MAX_BOUND + STANDOFF;
    for (let i = 0; i < 4; i++) {
      const impact = pounceImpact(d - STANDOFF);
      // The launch consumes the current tick, just like a running step.
      const intercept = dt > 0 ? (Math.ceil(impact / dt) - 1) * dt : impact;
      aim.copy(this.lastKnown).addScaledVector(this.preyVelocity, intercept + this.sinceSight);
      d = distance(this.position, aim);
      if (d > MAX_BOUND + STANDOFF) return false;
      if (this.preyVelocity.lengthSq() < 0.01) break;
    }
    const yaw = Math.atan2(aim.x - this.position.x, aim.z - this.position.z);
    if (d > 1.8 && Math.abs(gap(yaw - this.yaw)) < 0.6 &&
        this.tryLeap("Pounce", d - STANDOFF, terrain, yaw)) return true;
    // A fence or a packmate can block the low attack. Vault to the
    // approach instead, leaving room to finish on foot.
    return !fleeing && range >= 6 && this.tryLeap("Bound", range - 2.9, terrain);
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
      const before = this.elapsed;
      const impact = motion === "Claw" ? CLAW_IMPACT : this.leap.impact;
      this.elapsed += dt - pause;
      // Always render the actual contact pose, even at 10 fps.
      const strike = before < impact && this.elapsed >= impact - 1e-8;
      if (strike) this.elapsed = impact;
      if (motion === "Claw") this.time = clawFrame(this.elapsed) / 30;
      else {
        this.sampleLeap(dt, before);
        if (before < this.leap.land && this.elapsed >= this.leap.land) this.cue = "land";
      }
      if (strike) return this.inReach(player, terrain);
      if (this.elapsed >= (motion === "Claw" ? CLAW_END : this.leap.end)) this.start("Idle");
      return false;
    }

    const p = this.position;
    const goal = this.memory > 0 ? this.lastKnown : this.home;
    const range = distance(p, goal);
    const floorY = this.memory > 0 ? this.support : this.home.y;
    const differentFloor = floorY !== undefined && Math.abs(floorY - p.y) > 0.55;
    const ledge = differentFloor && Math.abs(floorY - p.y) <= MAX_CLIMB + 1e-5 && range < MAX_BOUND + 3;
    if (!this.visible) this.windup = 0.12;
    else this.windup -= dt;
    while (this.route.length && distance(p, this.route[this.route.length - 1]) < 0.14) this.route.pop();
    if (range < 0.45 && !this.visible && !ledge) {
      this.route.length = 0;
      this.turn(this.memory > 0 ? this.yaw + dt : this.homeYaw, dt);
      this.memory = Math.min(this.memory, 2.5);
      return this.wait(dt);
    }

    const direction = Math.atan2(goal.x - p.x, goal.z - p.z);
    if (!ledge) this.waitingForLanding = false;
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
    const target = this.route[this.route.length - 1] ?? goal;
    const angle = Math.atan2(target.x - p.x, target.z - p.z);
    this.turn(angle, dt);
    if (Math.abs(gap(angle - this.yaw)) > 0.6) return this.wait(dt);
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
    if (this.visible && aligned && this.windup <= 0 && !this.route.length) {
      this.yaw = direction;
      if (!ledge && this.retryLeap <= 0 && this.huntLeap(range, fleeing, terrain, dt)) {
        this.elapsed = dt;
        return this.sampleLeap(dt);
      }
      if (range <= 1.7 && this.inReach(player, terrain)) {
        this.start("Claw");
        return false;
      }
    }
    if (this.visible && range < 1.45 && !this.route.length && (this.windup > 0 || !aligned)) return this.wait(dt);

    const hunting = this.memory > 0;
    // Leave space for contact even if a slow frame covers a whole metre.
    const remaining = this.visible && target === goal ? range - STANDOFF : distance(p, target);
    if (remaining <= 0) return this.wait(dt);
    const steer = differentFloor && range < 4.5 ? 0 : terrain.steeringOffset(this, angle, remaining);
    if (steer === null) return this.wait(dt);
    // Build speed over the first push and shorten the approach when
    // braking. The gait follows distance actually covered below.
    const limit = (fleeing ? BURST_SPEED : CHASE_SPEED) * (1 - 0.4 * Math.abs(Math.sin(steer)));
    const speed = hunting ? Math.min(limit, this.pace + 38 * dt, Math.sqrt(90 * remaining)) : WALK_STRIDE / 2.4;
    const stride = Math.min(remaining, speed * dt);
    // A long frame must not skip a ledge or slide a full metre around a
    // neighbour. Use the same swept step for every part of a sprint.
    const steps = Math.ceil(stride / 0.2);
    const x = p.x, z = p.z;
    for (let i = 0; i < steps; i++) {
      const heading = Math.atan2(target.x - p.x, target.z - p.z) + steer;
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
    if (hunting) this.pace = moved / dt;
    const cycle = hunting ? SPRINT_CYCLE : 2.4;
    const next = this.time + moved * cycle / (hunting ? SPRINT_STRIDE : WALK_STRIDE);
    if (Math.floor(2 * next / cycle) !== Math.floor(2 * this.time / cycle)) this.cue = "step";
    this.time = next % cycle;
    return false;
  }
}
