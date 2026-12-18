import { MathUtils, Vector3, type Vector3Like } from "three";
import { RIFLE } from "../../../character-controller/rifle/rifle-config";
import { detour, type Terrain } from "./enemy-navigation";
import { EnemyTactics, type EnemyMode } from "./enemy-tactics";

const SIGHT = 32, HEARING = 55, MEMORY = 8;
const WALK = 2.1, RUN = 4.7;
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
  private readonly goal = new Vector3();
  private readonly candidate = new Vector3();
  private readonly look = new Vector3();
  private readonly patrol: Vector3;
  private route: Vector3[] = [];
  private replan = 0;
  private memory = 0;
  private elapsed = 0;
  private strafe = 0;
  private side: number;
  private cooldown = 0;
  private remaining = 0;
  private rounds = RIFLE.magazine;
  private homeYaw: number;
  yaw: number;
  mode: EnemyMode = "guard";
  contact: "sight" | "sound" | "ally" | "hit" | "memory" | null = null;
  reload = -1;
  flinch = 0;
  visible = false;
  aiming = false;

  constructor(start: Vector3, yaw: number, private readonly phase: number, readonly label = "Enemy") {
    this.tactics = new EnemyTactics(phase);
    this.home = start.clone();
    this.position = start.clone();
    this.homeYaw = this.yaw = yaw;
    this.side = phase < 0.5 ? -1 : 1;
    this.patrol = start.clone().addScaledVector(new Vector3(Math.sin(yaw), 0, Math.cos(yaw)), 3 + 2 * phase);
  }

  private change(mode: EnemyMode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.elapsed = this.replan = 0;
    this.route.length = 0;
    if (mode === "engage" || mode === "retreat" || mode === "flank") this.cooldown = Math.max(this.cooldown, 0.35);
    else this.remaining = 0;
  }

  alert(at: Vector3Like, hit = false) {
    this.lastKnown.copy(at);
    this.memory = MEMORY;
    this.contact = this.visible ? "sight" : hit ? "hit" : "sound";
    if (hit) {
      this.tactics.interrupt("hit");
      this.flinch = 1;
      this.cooldown = Math.max(this.cooldown, 0.42);
    }
    if (!this.visible && this.mode !== "cover") this.change("investigate");
  }

  blocked() {
    this.tactics.interrupt("blocked");
    this.cooldown = 0.18;
  }

  private perceive(player: Vector3Like, noise: boolean, terrain: Terrain, crowd: Iterable<EnemyBrain>) {
    const d = distance(this.position, player);
    const heading = Math.atan2(player.x - this.position.x, player.z - this.position.z);
    const inView = d < 2.8 || Math.abs(offset(heading - this.yaw)) < (this.memory > 0 ? 1.6 : 1.1);
    this.eye.copy(this.position).y += 1.91;
    this.look.copy(player).y += 0.18;
    const seen = d < SIGHT && inView && terrain.clear(this.eye, this.look);
    if (seen) {
      if (!this.visible) {
        this.cooldown = Math.max(this.cooldown, 0.65 + this.phase * 0.35);
        // Only a first-hand sighting can alert nearby idle teammates.
        // Copy one snapshot, never a live track or a chain of relays.
        for (const ally of crowd) {
          if (ally === this || ally.memory || ally.position.distanceToSquared(this.position) > 14 * 14) continue;
          ally.alert(this.look);
          ally.contact = "ally";
        }
      }
      this.lastKnown.copy(this.look);
      this.contact = "sight";
      this.memory = MEMORY;
    } else if (this.visible) {
      this.contact = "memory";
      if (this.mode !== "cover") this.change("investigate");
    }
    this.visible = seen;
    if (!seen && noise && d < HEARING) this.alert(player);
  }

  /** Move to an observed point, following a short bypass when a wall or
   * ledge interrupts the straight path. Recheck against moving geometry. */
  private walkTo(target: Vector3, speed: number, terrain: Terrain) {
    const p = this.position;
    while (this.route.length && distance(p, this.route[this.route.length - 1]) < 0.17) this.route.pop();
    const point = this.route[this.route.length - 1] ?? target;
    this.velocity.subVectors(point, p).setY(0).setLength(speed);
    const probe = Math.min(0.72, distance(p, point)) / speed;
    if (terrain.step(p, this.velocity.x * probe, this.velocity.z * probe, this.candidate)) return;
    this.velocity.setScalar(0);
    if (this.replan > 0) return;
    this.route = detour(p, target, terrain);
    this.replan = 0.75 + this.phase * 0.4;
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

  update(dt: number, player: Vector3Like, noise: boolean, terrain: Terrain, crowd: Iterable<EnemyBrain>) {
    this.elapsed += dt;
    this.memory = Math.max(0, this.memory - dt);
    this.replan -= dt;
    this.cooldown -= dt;
    this.flinch *= Math.exp(-10 * dt);
    if (this.reload >= 0) {
      this.reload += dt / RIFLE.reloadSeconds;
      if (this.reload >= 1) {
        this.reload = -1;
        this.rounds = RIFLE.magazine;
        this.cooldown = 0.5;
      }
    }
    if (!this.memory) this.contact = null;
    this.perceive(player, noise, terrain, crowd);
    const action = this.tactics.update(dt, this, terrain, crowd);
    if (action) this.change(action);
    const p = this.position;
    this.velocity.setScalar(0);
    let heading = this.yaw;
    switch (this.mode) {
      case "guard":
        heading = this.homeYaw + 0.5 * Math.sin(this.elapsed * 1.7);
        if (this.elapsed > 1.2 + this.phase * 2) this.change("patrol");
        break;
      case "patrol":
        if (distance(p, this.patrol) < 0.35 || this.elapsed > 4) this.change("return");
        else this.walkTo(this.patrol, WALK, terrain);
        break;
      case "return":
        if (distance(p, this.home) < 0.35) this.change("guard");
        else this.walkTo(this.home, WALK, terrain);
        break;
      case "advance":
        this.walkTo(this.lastKnown, this.reload < 0 ? RUN : WALK, terrain);
        break;
      case "investigate":
        if (!this.memory || distance(p, this.lastKnown) < 0.75) this.change("search");
        else this.walkTo(this.lastKnown, distance(p, this.lastKnown) > 6 ? RUN : WALK, terrain);
        break;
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
      case "retreat":
      case "engage":
        this.engage(dt, terrain);
        break;
    }
    const fighting = this.mode === "engage" || this.mode === "flank" || this.mode === "retreat";
    if (fighting || this.mode === "cover") heading = Math.atan2(this.lastKnown.x - p.x, this.lastKnown.z - p.z);
    else if (this.velocity.lengthSq()) heading = Math.atan2(this.velocity.x, this.velocity.z);
    const turn = offset(heading - this.yaw);
    this.yaw += MathUtils.clamp(turn, -5 * dt, 5 * dt);
    if (!fighting && this.mode !== "cover") this.velocity.multiplyScalar(Math.max(0, Math.cos(turn)));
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
    this.velocity.clampLength(0, RUN);
    if (this.velocity.lengthSq() && !terrain.step(p, this.velocity.x * dt, this.velocity.z * dt, this.candidate)) {
      this.velocity.setScalar(0);
    }
    if (this.velocity.lengthSq()) p.copy(this.candidate);
    this.aiming = this.visible && (fighting || this.mode === "cover") && Math.abs(turn) < 0.6 && this.reload < 0;
    return this.aiming && fighting && Math.abs(turn) < 0.12 && this.cooldown <= 0 && distance(p, this.lastKnown) > 2;
  }

  fired() {
    if (!this.remaining) this.remaining = 3;
    this.cooldown = --this.remaining ? 1 / RIFLE.fireRate : 1.5 + this.phase * 0.9;
    if (--this.rounds === 0) this.reload = 0;
  }
}
