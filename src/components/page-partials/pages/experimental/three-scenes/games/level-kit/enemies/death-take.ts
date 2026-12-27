import { MathUtils, Quaternion, Vector3, type Interpolant, type Mesh, type Object3D } from "three";
import type { EnemyAgent } from "./enemy-actor";
import type { Terrain } from "./enemy-navigation";
import { takeBuild, takeHips, zombieClip, type TakeBuild } from "./zombie-takes";

/** Recorded deaths under fire, in seconds. Up to `stand` the body still holds
 * itself up: that part answers rounds it survives, and `again` is where it may
 * go round once more. A burst that floors a living body goes on from `tip`. From `topple` on it falls, and physics takes over. */
const TAKES = {
  back: { clip: "death", again: 0.12, tip: 0.86, stand: 1.3, topple: 1.46 },
  front: { clip: "dying", again: 0.12, tip: 0.42, stand: 0.7, topple: 0.98 },
} as const;
type Side = keyof typeof TAKES;

/** A round keeps the body reeling this long. */
const HOLD = 0.34;
/** How far into the take a body thrown in mid-leap gets before it lands. */
const FLOATING = 0.5;
const FADE_IN = 0.08, FADE_OUT = 0.3, CROSS = 0.18;
const REEL_RATE = 1.05, DEATH_RATE = 1.2;

type Curve = Interpolant & { evaluate(t: number): ArrayLike<number> };
type Tape = { seconds: number; curves: Map<string, Curve>; hips: Curve };
const tapes = new WeakMap<object, Record<Side, Tape>>();

/** Retarget both recordings once for every body that shares a mesh. */
function tapesOf(model: Object3D, build: TakeBuild) {
  let key: object = model;
  model.traverse(node => { if (key === model && (node as Mesh).isMesh) key = (node as Mesh).geometry; });
  let set = tapes.get(key);
  if (!set) {
    const tape = (side: Side): Tape => {
      const clip = zombieClip(model, TAKES[side].clip, side, build, "none");
      const curves = new Map(clip.tracks.map(track => [track.name, (track as unknown as { createInterpolant(): Curve }).createInterpolant()]));
      return { seconds: clip.duration, curves, hips: curves.get("mixamorigHips.position")! };
    };
    tapes.set(key, set = { back: tape("back"), front: tape("front") });
  }
  return set;
}

/** Rounds and buckshot let the body die in its own time. A heavier blow tears it off its feet. */
export const LIGHT = 40;

/** Damage in quick succession that throws a body off its stance: two or three
 * rounds of a rifle. Then it shrugs off further rounds for a while. Without that
 * pause a creature could never reach a player who keeps firing. */
const BURST = {
  guard: { rounds: 16, pause: 0 },
  robot: { rounds: 21, pause: 0.45 },
  stalker: { rounds: 21, pause: 0.55 },
};
/** This many rounds of a burst put the body on the floor. A gap longer than `window` seconds starts the count again. */
const FLOORED = { rounds: 3, window: 0.65, damage: 5 };
/** A body at a run or in a leap has less to brace itself with. */
const OFF_BALANCE = 1.5;

/** The way a round knocks the body: over backwards, or on its face when it comes from behind. */
export function shotSide(yaw: number, dir: Vector3): Side {
  const along = (dir.x * Math.sin(yaw) + dir.z * Math.cos(yaw)) / (Math.hypot(dir.x, dir.z) || 1);
  return along > 0.35 ? "front" : "back";
}

/** Counts the rounds that land close together. */
export class Volley {
  /** How close the latest rounds are to throwing the body, 0–1. */
  private pressure = 0;
  /** Seconds before rounds can throw it again. */
  private resist = 0;
  private count = 0;
  private since = Infinity;
  private readonly limit: (typeof BURST)[keyof typeof BURST];

  constructor(kind: keyof typeof BURST, private readonly rounds = FLOORED.rounds) { this.limit = BURST[kind]; }

  /** True from the round of a burst that takes the body off its feet. Flames do not count. */
  floors(damage: number) {
    if (damage < FLOORED.damage) return false;
    this.count = this.since > FLOORED.window ? 1 : this.count + 1;
    this.since = 0;
    return this.count >= this.rounds;
  }

  /** The body went down: the next burst counts from the start. */
  clear() { this.count = this.pressure = 0; }

  /** Fire that never lets go keeps a man reeling, but not a creature. */
  get endless() { return !this.limit.pause; }

  /** True for the round that throws the body. `rushing`: it is running or in the air. */
  land(damage: number, rushing = false) {
    if (this.resist > 0) return false;
    this.pressure += damage / this.limit.rounds * (rushing ? OFF_BALANCE : 1);
    if (this.pressure < 1) return false;
    this.pressure = 0;
    this.resist = this.limit.pause;
    return true;
  }

  /** `reeling`: the pause starts when the body has found its feet. */
  relax(dt: number, reeling: boolean) {
    this.since += dt;
    this.pressure = Math.max(0, this.pressure - dt * 0.8);
    if (!reeling) this.resist -= dt;
  }
}

const v = new Vector3(), w = new Vector3(), q = new Quaternion(), p = new Quaternion();

/**
 * Rounds that keep landing drive an enemy through the first part of a recorded
 * death. It recovers when the fire stops. If it dies, the same recording runs
 * on until the body loses its balance.
 */
export class FireStagger {
  private tapes?: Record<Side, Tape>;
  private build?: TakeBuild;
  private side: Side = "back";
  private time = 0;
  private left = 0;
  private weight = 0;
  /** The pose before a jump back to `again`, and how much of it is still there. */
  private past = 0;
  private cross = 0;
  private arms = true;
  private loop = false;
  private hips?: Object3D;
  private readonly seat = new Vector3();
  private readonly saved: { bone: Object3D; own: Quaternion }[] = [];
  private posed = false;
  private readonly next = new Vector3();
  private readonly track = new Map<Object3D, { at: Vector3; turn: Quaternion; move: Vector3; spin: Vector3 }>();
  private step = 0;
  /** What is left of the run the rounds broke, m/s. */
  private readonly slide = new Vector3();
  dying = false;
  /** Alive, but on its way to the floor. */
  falling = false;

  private get going() { return this.dying || this.falling; }
  get active() { return this.going || this.weight > 0 || this.left > 0; }
  /** The body has lost its balance: time for physics. */
  get toppled() { return this.going && this.time >= TAKES[this.side].topple; }
  /** How much of the recording shows. */
  get share() { return MathUtils.smoothstep(this.weight, 0, 1); }
  /** The enemy's own animation slows to a stop underneath. */
  beat(dt: number) { return dt * (1 - this.weight); }

  /** Measure the body while it stands in its own pose. */
  prepare(model: Object3D) {
    if (this.tapes) return;
    this.build = takeBuild(model);
    this.tapes = tapesOf(model, this.build);
    this.hips = model.getObjectByName("mixamorigHips")!;
    for (const name of this.tapes.back.curves.keys()) {
      const bone = name.endsWith(".quaternion") && model.getObjectByName(name.split(".")[0]);
      if (bone) this.saved.push({ bone, own: new Quaternion() });
    }
  }

  /** A round landed. `loop`: keep reeling for as long as the fire lasts. */
  feed(side: Side, arms: boolean, loop: boolean) {
    if (!this.tapes || this.going) return;
    if (!this.active) {
      this.side = side;
      this.time = this.cross = 0;
      this.arms = arms;
    }
    this.loop = loop;
    if (this.time < TAKES[this.side].stand) this.left = HOLD;
  }

  /** The last round. Go on from the frame on screen. */
  die(side: Side, arms: boolean) {
    if (!this.tapes) return false;
    if (!this.active) this.feed(side, arms, false);
    this.time = Math.max(this.time, TAKES[this.side].again);
    this.arms = arms;
    return this.dying = true;
  }

  /** Too many rounds at once: the recording runs on into the fall, and the body lives. */
  fell(side: Side, arms: boolean) {
    if (!this.tapes || this.going) return;
    if (!this.active) this.feed(side, arms, false);
    const { tip } = TAKES[this.side];
    if (this.time < tip) {
      this.past = this.time;
      this.cross = 1;
      this.time = tip;
    }
    this.falling = true;
  }

  private travel(t: number) {
    return takeHips(TAKES[this.side].clip, t, v).multiplyScalar(this.build!.standing);
  }

  /** A runner does not stop dead: the feet carry it on for a moment. */
  carry({ x, z }: Vector3) {
    this.slide.set(x, 0, z).clampLength(0, 9);
  }

  halt() { this.slide.setScalar(0); }

  /** In the air the leap keeps its arc, and only the body gives way: thrown back
   * until the feet are down, where the reel goes on. */
  float(dt: number) {
    this.step = dt;
    this.left = HOLD;
    this.cross = 0;
    this.weight = Math.min(1, this.weight + dt / FADE_IN);
    this.time = Math.max(this.time, Math.min(FLOATING, this.time + dt * REEL_RATE));
  }

  /** Move with the recorded steps. False when something stands in the way. */
  advance(dt: number, brain: Pick<EnemyAgent, "position" | "yaw">, terrain: Pick<Terrain, "advance">) {
    this.step = dt;
    this.cross = Math.max(0, this.cross - dt / CROSS);
    this.left -= dt;
    this.weight = this.going || this.left > 0 ? Math.min(1, this.weight + dt / FADE_IN) : Math.max(0, this.weight - dt / FADE_OUT);
    const { again, stand } = TAKES[this.side];
    const before = this.time;
    this.time += dt * (this.going ? DEATH_RATE : REEL_RATE);
    if (!this.going && this.time >= stand) {
      this.time = stand;
      if (this.loop && this.left > 0) {
        this.past = stand;
        this.cross = 1;
        this.time = again;
        return true;
      }
      this.left = 0;
    }
    const from = w.copy(this.travel(before)), path = this.travel(this.time).sub(from).multiplyScalar(this.weight);
    const s = Math.sin(brain.yaw), c = Math.cos(brain.yaw), { slide } = this;
    const x = path.x * c + path.z * s, z = path.z * c - path.x * s;
    if (slide.lengthSq() > 0.02) {
      if (terrain.advance(brain as EnemyAgent, slide.x * dt, slide.z * dt, this.next)) brain.position.copy(this.next);
      slide.multiplyScalar(Math.exp(-6 * dt));
    }
    if (x * x + z * z < 1e-10) return true;
    if (!terrain.advance(brain as EnemyAgent, x, z, this.next)) return false;
    brain.position.copy(this.next);
    return true;
  }

  /** Over the enemy's own standing pose, with the model at its new place. */
  apply(model: Object3D) {
    const { hips } = this, tape = this.tapes?.[this.side];
    if (!hips || !tape) return;
    const old = this.cross * this.cross * (3 - 2 * this.cross), { share } = this;
    this.seat.copy(hips.position);
    v.fromArray(tape.hips.evaluate(this.time));
    if (old) v.lerp(w.fromArray(tape.hips.evaluate(this.past)), old);
    hips.position.lerp(v, share);
    for (const { bone, own } of this.saved) {
      own.copy(bone.quaternion);
      const curve = tape.curves.get(bone.name + ".quaternion");
      if (!curve || (!this.arms && /Shoulder|Arm|Hand/.test(bone.name))) continue;
      q.fromArray(curve.evaluate(this.time)).normalize();
      if (old) q.slerp(p.fromArray(curve.evaluate(this.past)).normalize(), old);
      bone.quaternion.slerp(q, share);
    }
    this.posed = true;
    if (this.going) this.follow(model);
  }

  /** Remember how every joint moves, so the ragdoll goes on at the same speed. */
  private follow(model: Object3D) {
    model.updateWorldMatrix(true, true);
    for (const { bone } of this.saved) {
      bone.getWorldPosition(v);
      bone.getWorldQuaternion(q);
      const last = this.track.get(bone);
      if (!last) {
        this.track.set(bone, { at: v.clone(), turn: q.clone(), move: new Vector3(), spin: new Vector3() });
        continue;
      }
      if (this.step <= 0) continue;
      last.move.subVectors(v, last.at).divideScalar(this.step);
      p.copy(q).multiply(last.turn.invert());
      if (p.w < 0) p.set(-p.x, -p.y, -p.z, -p.w);
      last.spin.set(p.x, p.y, p.z).multiplyScalar(2 / this.step);
      last.at.copy(v);
      last.turn.copy(q);
    }
  }

  readonly motion = (bone: Object3D) => this.track.get(bone);

  /** Before the enemy poses itself again. */
  restore() {
    if (!this.posed) return;
    this.posed = false;
    for (const { bone, own } of this.saved) bone.quaternion.copy(own);
    this.hips!.position.copy(this.seat);
  }

  reset() {
    this.restore();
    this.left = this.weight = this.cross = 0;
    this.dying = this.falling = false;
    this.halt();
    this.track.clear();
  }
}
