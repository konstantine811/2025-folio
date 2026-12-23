import { Box3, MathUtils, Vector3, type Vector3Like } from "three";
import { RIFLE } from "../../../character-controller/rifle/rifle-config";
import { RADIUS, type Terrain } from "./enemy-navigation";
import { EnemyTactics, type EnemyMode } from "./enemy-tactics";
import type { EnemyExperience } from "./enemy-learning";
import type { PlayerSight } from "./level-combat";

const SIGHT = 32, HEARING = 55, MEMORY = 8;
// Seconds a walk may go without getting anywhere before it is abandoned.
const STUCK = 5;
const WALK = 2.1, RUN = 4.7, SPRINT = 7.6;
const offset = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
const distance = (a: Vector3Like, b: Vector3Like) => Math.hypot(a.x - b.x, a.z - b.z);

/** One mind per spawn. The actual player position may only enter memory
 * through perception. Navigation and search use the saved point. */
export class EnemyBrain {
  readonly tactics: EnemyTactics;
  readonly position: Vector3;
  readonly velocity = new Vector3();
  readonly eye = new Vector3();
  readonly lastKnown = new Vector3();
  readonly home: Vector3;
  readonly intercept = new Vector3();
  predicting = false;
  private checkExit = false;
  private readonly goal = new Vector3();
  private readonly routeGoal = new Vector3();
  private readonly candidate = new Vector3();
  private readonly look = new Vector3();
  private readonly patrol: Vector3;
  private circuit?: Vector3[];
  private post?: Box3;
  private waypoint = 0;
  private route: Vector3[] = [];
  private replan = 0;
  private readonly anchor: Vector3;
  private stuck = 0;
  private legs = 0;
  private memory = 0;
  private elapsed = 0;
  private strafe = 0;
  private sprintTimer = 0;
  private side: number;
  private cooldown = 0;
  private remaining = 0;
  private rounds = RIFLE.magazine;
  private homeYaw: number;
  yaw: number;
  mode: EnemyMode = "guard";
  contact: "sight" | "sound" | "ally" | "hit" | "memory" | null = null;
  reload = -1;
  visible = false;
  aiming = false;

  constructor(start: Vector3, yaw: number, private readonly phase: number, readonly label = "Enemy",
    experience?: EnemyExperience) {
    this.tactics = new EnemyTactics(phase, experience);
    this.home = start.clone();
    this.position = start.clone();
    this.homeYaw = this.yaw = yaw;
    this.anchor = start.clone();
    this.side = phase < 0.5 ? -1 : 1;
    this.patrol = start.clone().addScaledVector(new Vector3(Math.sin(yaw), 0, Math.cos(yaw)), 3 + 2 * phase);
  }

  /** A scripted beat can supply a longer circuit. Perception, combat and
   * recovery from a blocked path still take priority over the patrol. */
  startPatrol(points: Vector3[]) {
    if (!points.length) return;
    this.circuit = points;
    this.post = new Box3().setFromPoints(points).expandByPoint(this.home).expandByScalar(5);
    this.waypoint = 0;
    this.patrol.copy(points[0]);
    if (this.mode === "guard") this.change("patrol");
  }

  private change(mode: EnemyMode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.predicting = this.checkExit = false;
    this.elapsed = this.replan = 0;
    this.route.length = 0;
    if (mode === "engage" || mode === "retreat" || mode === "flank") this.cooldown = Math.max(this.cooldown, 0.35);
    else this.remaining = 0;
  }

  alert(at: Vector3Like, hit = false) {
    this.lastKnown.copy(at);
    this.predicting = this.checkExit = false;
    this.memory = MEMORY;
    this.contact = this.visible ? "sight" : hit ? "hit" : "sound";
    if (hit) {
      this.tactics.interrupt("hit");
      this.cooldown = Math.max(this.cooldown, 0.42);
    }
    if (!this.visible && this.mode !== "cover") this.change("investigate");
  }

  blocked() {
    this.tactics.interrupt("blocked");
    this.cooldown = 0.18;
  }

  /** Audio leaves one snapshot. A visible shot also has a finite path
   * ending at the first impact. Don't dodge a line extended through a wall. */
  playerShot(from: Vector3, end: Vector3) {
    const p = this.position;
    if (!this.visible) {
      if (distance(p, from) < HEARING) this.alert(from);
      return;
    }
    const dx = end.x - from.x, dz = end.z - from.z;
    const lengthSq = dx * dx + dz * dz;
    if (lengthSq < 0.01) return;
    const t = ((p.x - from.x) * dx + (p.z - from.z) * dz) / lengthSq;
    if (t < 0 || (t > 1 && distance(p, end) > RADIUS + 0.06)) return;
    const height = from.y + Math.min(t, 1) * (end.y - from.y) - p.y;
    if (height < -0.1 || height > 2.65) return;
    const lateral = (dx * (p.z - from.z) - dz * (p.x - from.x)) / Math.sqrt(lengthSq);
    if (Math.abs(lateral) < 1.35) this.tactics.incoming(Math.abs(lateral) > 0.14 ? Math.sign(lateral) : 0);
  }

  private findVisiblePoint(player: Vector3Like, terrain: Terrain, upper: PlayerSight["upperBody"]) {
    // If the previous shot was obstructed at muzzle height, try to
    // raise the rifle. The actual muzzle path is still checked at fire time.
    const high = this.tactics.shotBlocked;
    if (high && upper && terrain.clear(this.eye, upper.head)) return upper.head;
    this.look.copy(player).y += 0.18;
    if (terrain.clear(this.eye, this.look)) return this.look;
    if (upper && terrain.clear(this.eye, upper.chest)) return upper.chest;
    if (!high && upper && terrain.clear(this.eye, upper.head)) return upper.head;
  }

  private perceive(player: Vector3Like, terrain: Terrain, crowd: Iterable<EnemyBrain>,
    upper: PlayerSight["upperBody"]) {
    const d = distance(this.position, player);
    const heading = Math.atan2(player.x - this.position.x, player.z - this.position.z);
    const inView = d < 2.8 || Math.abs(offset(heading - this.yaw)) < (this.memory > 0 ? 1.6 : 1.1);
    this.eye.copy(this.position).y += 1.91;
    const target = d < SIGHT && inView && this.findVisiblePoint(player, terrain, upper);
    if (target) {
      if (!this.visible) {
        this.cooldown = Math.max(this.cooldown, 0.65 + this.phase * 0.35);
        // Only a first-hand sighting can alert nearby idle teammates.
        // Copy one snapshot, never a live track or a chain of relays.
        for (const ally of crowd) {
          if (ally === this || ally.memory || ally.position.distanceToSquared(this.position) > 14 * 14) continue;
          ally.alert(target);
          ally.contact = "ally";
        }
      }
      this.lastKnown.copy(target);
      this.contact = "sight";
      this.memory = MEMORY;
    } else if (this.visible) {
      this.tactics.lostSight(this, d < SIGHT && inView);
      this.contact = "memory";
      if (this.mode !== "cover") {
        this.change("investigate");
        this.checkExit = this.tactics.habits.predict(this.lastKnown, 0.95, this.intercept);
      }
    }
    this.visible = !!target;
  }

  /** Move to an observed point, following a short bypass when a wall or
   * ledge interrupts the straight path. Recheck against moving geometry. */
  private walkTo(target: Vector3, speed: number, terrain: Terrain) {
    const p = this.position;
    if (this.route.length && this.replan <= 0 && distance(this.routeGoal, target) > 2.5) this.route.length = 0;
    while (this.route.length && distance(p, this.route[this.route.length - 1]) < 0.17) this.route.pop();
    const point = this.route[this.route.length - 1] ?? target;
    this.velocity.subVectors(point, p).setY(0).setLength(speed);
    const probe = Math.min(0.72, distance(p, point)) / speed;
    if (terrain.step(p, this.velocity.x * probe, this.velocity.z * probe, this.candidate)) return;
    this.velocity.setScalar(0);
    if (this.replan > 0) return;
    const { route, incomplete } = terrain.path(p, target, { self: this, budget: 400 });
    this.route = route;
    this.routeGoal.copy(target);
    this.replan = incomplete ? 0.15 : 0.75 + this.phase * 0.4;
  }

  /** A walk that got nowhere. In a fight, hold ground and choose another
   * tactic for a while. Otherwise drop the errand and patrol from here. */
  private giveUp(terrain: Terrain) {
    this.stuck = 0;
    this.anchor.copy(this.position);
    this.route.length = 0;
    if (this.mode === "advance" || this.mode === "flank" || this.mode === "cover") return this.tactics.stuck();
    if (this.mode === "return") this.home.copy(this.position);
    this.memory = 0;
    this.contact = null;
    const route = terrain.wander(this.position, this.position, (this.phase + 0.618 * this.legs++) % 1, this.patrol, { self: this });
    if (!route) this.patrol.copy(this.position);
    this.change("patrol");
    this.elapsed = 0;
    this.route = route ?? [];
    this.routeGoal.copy(this.patrol);
  }

  private engage(dt: number, terrain: Terrain) {
    const p = this.position, d = distance(p, this.lastKnown);
    const toward = this.goal.subVectors(this.lastKnown, p).setY(0).normalize();
    this.strafe -= dt;
    if (this.strafe <= 0) {
      this.side *= -1;
      this.strafe = 2 + this.phase * 1.2;
    }
    // Brief stationary intervals between side steps. Back away when rushed.
    const forward = this.mode === "retreat" ? -1 : d > 11 ? 1 : 0;
    const side = this.strafe < 0.75 || this.remaining ? 0 : this.side;
    this.velocity.set(toward.x * forward + toward.z * side, 0, toward.z * forward - toward.x * side)
      .setLength(this.reload >= 0 ? 1.25 : 1.8);
    if (!this.velocity.lengthSq()) return;
    const canStep = terrain.step(p, this.velocity.x * 0.32, this.velocity.z * 0.32, this.candidate);
    // Do not strafe back behind the corner we just rounded. Flipping
    // between pursuit and aiming every frame would restart reaction time.
    this.candidate.y += 1.91;
    if (!canStep || (this.mode === "engage" && !terrain.clear(this.candidate, this.lastKnown))) {
      this.velocity.setScalar(0);
      if (side) this.strafe = Math.min(this.strafe, 0.35);
    }
  }

  update(dt: number, player: Vector3Like, terrain: Terrain, crowd: Iterable<EnemyBrain>,
    upper?: PlayerSight["upperBody"]) {
    this.elapsed += dt;
    this.memory = Math.max(0, this.memory - dt);
    this.replan -= dt;
    this.sprintTimer -= dt;
    this.cooldown -= dt;
    if (this.reload >= 0) {
      this.reload += dt / RIFLE.reloadSeconds;
      if (this.reload >= 1) {
        this.reload = -1;
        this.rounds = RIFLE.magazine;
        this.cooldown = 0.5;
      }
    }
    if (!this.memory) this.contact = null;
    this.perceive(player, terrain, crowd, upper);
    const action = this.tactics.update(dt, this, terrain, crowd);
    // Posted guards can shoot beyond their beat, but won't chase a player
    // through the station and onto the tracks once contact is lost.
    if (this.post && !this.post.containsPoint(this.lastKnown)) this.change(this.visible ? "engage" : "patrol");
    else if (action) this.change(action);
    const p = this.position;
    this.velocity.setScalar(0);
    let heading = this.yaw;
    let maxSpeed = RUN;
    switch (this.mode) {
      case "guard":
        heading = this.homeYaw + 0.5 * Math.sin(this.elapsed * 1.7);
        if (this.elapsed > 1.2 + this.phase * 2) this.change("patrol");
        break;
      case "patrol":
        if (this.circuit && distance(p, this.patrol) < .35) {
          this.waypoint = (this.waypoint + 1) % this.circuit.length;
          this.patrol.copy(this.circuit[this.waypoint]);
          this.route.length = 0;
        } else if (!this.circuit && (distance(p, this.patrol) < 0.35 || this.elapsed > 4)) this.change("return");
        else this.walkTo(this.patrol, WALK, terrain);
        break;
      case "return":
        if (distance(p, this.home) < 0.35) this.change("guard");
        else this.walkTo(this.home, WALK, terrain);
        break;
      case "advance":
        this.predicting = this.tactics.habits.predict(this.lastKnown, 0.65, this.intercept);
        // A short sprint can close the gap on a running player. Slow down
        // for corners and leave a recovery interval between sprints.
        if (this.tactics.habits.pullingAway && !this.route.length && distance(p, this.lastKnown) > 9) {
          if (this.sprintTimer <= 0) this.sprintTimer = 3.8;
          if (this.sprintTimer > 1.4) maxSpeed = SPRINT;
        }
        this.walkTo(this.predicting ? this.intercept : this.lastKnown, maxSpeed, terrain);
        break;
      case "investigate": {
        // Visit the last sighting, then check one likely exit before scanning.
        if (this.checkExit && distance(p, this.lastKnown) < 1) this.predicting = true;
        const point = this.predicting ? this.intercept : this.lastKnown;
        const d = distance(p, point);
        if (!this.memory || d < 0.75) this.change("search");
        else this.walkTo(point, d > 6 || this.checkExit ? RUN : WALK, terrain);
        break;
      }
      case "search":
        heading = this.yaw + Math.cos(this.elapsed * 2.1) * dt * 2;
        if (this.elapsed > 2.8) this.change("return");
        break;
      case "flank":
      case "cover":
        if (distance(p, this.tactics.destination) > 0.25) {
          this.walkTo(this.tactics.destination, this.mode === "cover" ? 2.9 : 2.5, terrain);
        }
        break;
      case "evade":
        // A short sidestep uses the ordinary swept movement check below.
        // Don't start a path search if something moves into the way.
        this.velocity.subVectors(this.tactics.destination, p).setY(0).divideScalar(Math.max(dt, 0.001)).clampLength(0, RUN);
        break;
      case "retreat":
      case "engage":
        this.engage(dt, terrain);
        break;
    }
    const errand = this.mode === "patrol" || this.mode === "return" || this.mode === "advance" ||
      this.mode === "investigate" || ((this.mode === "flank" || this.mode === "cover") &&
        distance(p, this.tactics.destination) > 0.25);
    if (!errand || p.distanceToSquared(this.anchor) > 1) {
      this.anchor.copy(p);
      this.stuck = 0;
    } else if ((this.stuck += dt) > STUCK) this.giveUp(terrain);
    const fighting = this.mode === "engage" || this.mode === "flank" || this.mode === "retreat";
    const facing = fighting || this.mode === "cover" || this.mode === "evade";
    if (facing) heading = Math.atan2(this.lastKnown.x - p.x, this.lastKnown.z - p.z);
    else if (this.velocity.lengthSq()) heading = Math.atan2(this.velocity.x, this.velocity.z);
    const turn = offset(heading - this.yaw);
    this.yaw += MathUtils.clamp(turn, -5 * dt, 5 * dt);
    if (!facing) this.velocity.multiplyScalar(Math.max(0, Math.cos(turn)));
    // Separation participates in collision checks too: neighbours must
    // never push a guard through a wall or off a platform.
    for (const { position: other } of crowd) {
      if (other === p || Math.abs(p.y - other.y) > 1.5) continue;
      const gap = distance(p, other);
      if (gap >= 1.35) continue;
      const away = this.goal.subVectors(p, other).setY(0);
      if (!gap) away.set(this.side, 0, 0);
      this.velocity.addScaledVector(away.normalize(), (1.35 - gap) * 3.5);
    }
    this.velocity.clampLength(0, maxSpeed);
    if (dt > 0 && this.velocity.lengthSq()) {
      if (terrain.advance(this, this.velocity.x * dt, this.velocity.z * dt, this.candidate) &&
          (!this.post || this.post.containsPoint(this.candidate))) {
        this.velocity.subVectors(this.candidate, p).setY(0).divideScalar(dt);
        p.copy(this.candidate);
      } else this.velocity.setScalar(0);
    }
    this.aiming = this.visible && facing && Math.abs(turn) < 0.6 && this.reload < 0;
    return this.aiming && fighting && Math.abs(turn) < 0.12 && this.cooldown <= 0 && distance(p, this.lastKnown) > 2;
  }

  fired() {
    if (!this.remaining) {
      this.tactics.fired(this);
      this.remaining = 3;
    }
    this.cooldown = --this.remaining ? 1 / RIFLE.fireRate : 1.5 + this.phase * 0.9;
    if (--this.rounds === 0) this.reload = 0;
  }
}
