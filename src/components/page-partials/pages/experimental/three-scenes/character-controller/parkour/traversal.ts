import { MathUtils, Vector3, type Interpolant, type KeyframeTrack, type Object3D, type AnimationClip } from "three";
import { CarriedBody } from "./carried-body";
import { clearWay, findObstacle, type Obstacle, type ObstacleQuery } from "./obstacle";

/**
 * Getting over what stands in the way, on the jump key: a low bar is hurdled
 * at a sprint, a waist-high wall is vaulted with a hand on it, a deep block is
 * climbed. Each has its own Mixamo recording. Physics carries the body along
 * the recorded path of the pelvis, fitted to the measured obstacle.
 */
export type MoveName = "hurdle" | "vault" | "climb";

type Window = readonly [from: number, held: number, until: number, gone: number];
type Rest = { at: Window; inset?: number; far?: number };
type Move = {
  url: string;
  /** The obstacle the actor had: its near face and its height, in clip metres. */
  face: number; height: number;
  /** Latest frame to come in at, when already close to the obstacle. */
  latest: number;
  /** The run-up is fitted to the real distance by this time. */
  settled: number;
  /** The body rises to a different height, and comes back down. */
  rise: readonly [number, number]; sink?: readonly [number, number];
  /** Crossing a different depth. */
  cross: readonly [number, number];
  /** Locomotion takes over here. */
  exit: number;
  /** The soles change floors. */
  floor: readonly [number, number];
  /** When a palm rests on the top, and how far behind the face, in clip metres.
   *  `far`: the hand reaches ahead instead, as far as it does in the clip. */
  left?: Rest; right?: readonly Rest[];
};

const dir = "/3d-models/animations-pack/Jump/";
/** Times in clip seconds, read off the feet, palms and pelvis of the recordings. */
export const MOVES: Record<MoveName, Move> = {
  // The run-up leg leaves the ground in the first frame.
  hurdle: { url: dir + "Running Jump.fbx", face: 1.5, height: .5, latest: 0, settled: .3,
    rise: [0, .2], sink: [.42, .6], cross: [.1, .5], exit: .63, floor: [.3, .6] },
  // Past 1.6 s the actor turns to take cover behind the box; that is left out.
  vault: { url: dir + "Vault Over Box.fbx", face: 1.68, height: .97, latest: .33, settled: .55,
    rise: [.34, .6], sink: [1.2, 1.44], cross: [.52, 1.4], exit: 1.46, floor: [1.05, 1.42],
    left: { at: [.26, .44, .56, .95], inset: .08 },
    right: [{ at: [.26, .4, .46, .58], inset: .12 }, { at: [1.05, 1.2, 1.24, 1.42], far: 2.4 }] },
  climb: { url: dir + "Running Jump_Climb.fbx", face: 2, height: 1, latest: .42, settled: .5,
    rise: [.48, .7], cross: [0, 1], exit: 1.2, floor: [.5, 1],
    left: { at: [.42, .56, .64, .86], inset: .19 } },
};
/** The least depth worth the full swing of the legs. */
const VAULT_LEAST = .9;
/** The capsule must stand clear of the far face. */
const BEHIND = .35;
/** Further out for every metre the wall is higher than the actor's. */
const LEAN = 1.1;
/** Pressed further away than this, keep running up to the first frame. */
const EARLY = .15;
/** Seconds into and out of the recording. */
const FADE_IN = .12, FADE_OUT = .3;
/** Wrist above the surface under a flat palm. */
export const PALM = .07;

const { smoothstep, clamp } = MathUtils;
const at = new Vector3();
const interpolant = (track: KeyframeTrack) => (track as unknown as { createInterpolant(): Interpolant }).createInterpolant();
const trapezoid = (t: number, [a, b, c, d]: Window) => smoothstep(t, a, b) * (1 - smoothstep(t, c, d));

/** One recording and the path of its pelvis. */
export type Take = { clip: AnimationClip; hips: (t: number) => ArrayLike<number> };
export function readTake(source: Object3D & { animations: AnimationClip[] }): Take {
  const clip = source.animations[0];
  const path = interpolant(clip.tracks.find(t => /hips\.position$/i.test(t.name))!);
  return { clip, hips: t => path.evaluate(clamp(t, 0, clip.duration)) as unknown as ArrayLike<number> };
}

type Plan = {
  name: MoveName; move: Move; take: Take; obstacle: Obstacle;
  origin: Vector3; from: number; runUp: number; gap: number; stretch: number; extra: number; end: number; rate: number;
};
/** `speed`: how fast the body moves now. */
type Approach = { yaw: number; speed: number; sprint: boolean };

export class Traversal {
  /** Clip centimetres to world metres on this character. Zero until its recordings are in. */
  scale = 0;
  /** Body centre above the soles. */
  support = 0;
  takes?: Record<MoveName, Take>;
  plan?: Plan;
  /** Physics is carrying the body. The pose outlives it by the fade. */
  active = false;
  /** Clip time of the physics, and of the picture. */
  time = 0;
  shown = 0;
  private start = 0;
  private readonly body = new CarriedBody();

  /** The jump key: true when a recorded move takes over from the plain jump. */
  begin(query: ObstacleQuery, approach: Approach) {
    if (this.active || !this.takes || !this.scale) return false;
    const reach = 1.05 + approach.speed * .26;
    const obstacle = findObstacle(query, approach.yaw, reach);
    const plan = obstacle && this.choose(query, obstacle, approach);
    if (!plan) return false;
    this.plan = plan;
    this.time = this.shown = plan.from - plan.runUp / Math.max(1, approach.speed) * plan.rate;
    this.start = this.time;
    this.active = true;
    this.support = query.support;
    this.body.take(query.body);
    return true;
  }

  private choose(query: ObstacleQuery, o: Obstacle, { sprint, speed }: Approach): Plan | undefined {
    const { height: h, depth, face } = o;
    const names: MoveName[] = [];
    if (sprint && h <= .66 && depth <= .9 && face >= .7) names.push("hurdle");
    if (h >= .55 && h <= 1.4 && depth <= (sprint ? 2.2 : 1.5)) names.push("vault");
    if (h >= .45 && depth >= .6) names.push("climb");
    for (const name of names) {
      const plan = this.fit(name, query, o, sprint, speed);
      if (plan) return plan;
    }
  }

  private fit(name: MoveName, query: ObstacleQuery, o: Obstacle, sprint: boolean, speed: number): Plan | undefined {
    const s = this.scale, move = MOVES[name], take = this.takes![name];
    const z = (t: number) => take.hips(t)[2] * s;
    // The hurdle is centred on the bar, the others start at the face.
    const face = move.face * 100 * s - (name === "hurdle" ? o.depth / 2 : 0);
    let from = 0;
    for (let t = 0; t <= move.latest; t += 1 / 60)
      if (Math.abs(face - z(t) - o.face) < Math.abs(face - z(from) - o.face)) from = t;
    const miss = face - z(from) - o.face;
    const runUp = speed > 1 ? Math.max(0, -miss - EARLY) : 0, gap = miss + runUp;
    // The vault lands just behind the far face, however deep the wall is.
    const past = o.face - face + z(move.exit);
    const extra = o.height - move.height * 100 * s;
    // The actor lands leaning back over the box, so a higher one needs more room.
    const lean = Math.max(0, extra) * LEAN + (o.depth > .6 ? .12 : 0);
    const stretch = name === "vault" ? o.face + Math.max(o.depth, VAULT_LEAST) + BEHIND + lean - past : 0;
    const end = past + stretch;
    // Land on ground, not over a drop and not on a second wall.
    const landing = name === "climb" ? o.ground(end) : Math.min(o.ground(end) ?? -9, o.ground(end + .25) ?? -9);
    if (landing === undefined) return;
    if (name === "climb" ? Math.abs(landing - o.height) > .25 : landing < -1 || landing > o.height - .3) return;
    if (name !== "climb" && end < o.face + o.depth + BEHIND - .01) return;
    if (!clearWay(query, o, end, landing)) return;
    // Getting up higher than the actor did takes longer.
    const pace = (sprint ? 1.2 : 1.08) * (1 - .4 * Math.max(0, extra));
    return { name, move, take, obstacle: o, origin: new Vector3().copy(query.at), from, runUp, gap, stretch,
      extra, end: landing, rate: name === "hurdle" ? 1 : pace };
  }

  /** Way covered since the jump key at a clip time. */
  private along(p: Plan, t: number) {
    const s = this.scale, { move, take } = p;
    if (t < p.from) return p.runUp * (t - this.start) / (p.from - this.start);
    // Keep the shins off the edge while the body is still rising past it.
    const wait = p.name === "hurdle" ? 0 : .5 * Math.max(0, p.extra) * trapezoid(t, [.42, .54, .62, .85]);
    return p.runUp - wait + (take.hips(t)[2] - take.hips(p.from)[2]) * s
      - p.gap * smoothstep(t, p.from, Math.max(move.settled, p.from + .2)) + p.stretch * smoothstep(t, ...move.cross);
  }
  /** Height of the soles' floor under the body, above the start. */
  private rise(p: Plan, t: number) { return p.end * smoothstep(t, ...p.move.floor); }

  /** Pelvis height to add to the recording, above the body's own rise. */
  lift(t: number) {
    const p = this.plan!, { move } = p;
    // The climb already ends a box higher.
    if (!move.sink) return p.extra * smoothstep(t, ...move.rise) - this.rise(p, t);
    const sink = smoothstep(t, ...move.sink);
    return p.extra * smoothstep(t, ...move.rise) * (1 - sink) + p.end * sink - this.rise(p, t);
  }

  /** Weight of the recording over locomotion. */
  weight(t = this.shown) {
    const p = this.plan;
    if (!p) return 0;
    return smoothstep(t, p.from, p.from + FADE_IN * p.rate) * (1 - smoothstep(t, p.move.exit, p.move.exit + FADE_OUT * p.rate));
  }

  /** Where a palm rests in the world and how firmly. Undefined while it is free. */
  palm(side: "left" | "right", out: Vector3) {
    const p = this.plan;
    if (!p) return 0;
    const t = this.shown, { obstacle: o, move, origin } = p, s = this.scale * 100;
    const rests = side === "left" ? (move.left ? [move.left] : []) : move.right ?? [];
    const rest = rests.find(r => t > r.at[0] && t < r.at[3]);
    if (!rest) return 0;
    const depth = Math.min(o.depth, 3);
    // A thin wall has room for one hand, and a low one is out of reach of a straight back.
    if (rest.far ? depth < .6 : o.height < (side === "left" && move.sink ? .55 : .8)) return 0;
    let inset = (rest.inset ?? 0) * s;
    if (rest.far) {
      const mid = (rest.at[1] + rest.at[2]) / 2;
      inset = this.along(p, mid) + rest.far * s - p.take.hips(mid)[2] * this.scale + PALM - o.face;
    }
    inset = clamp(inset, Math.min(.08, depth / 2), Math.max(depth / 2, depth - .1));
    const across = (p.name === "climb" ? .34 : side === "left" ? .24 : rest.far ? .12 : -.13) * s;
    const along = o.face + inset - PALM;
    const sin = Math.sin(o.yaw), cos = Math.cos(o.yaw);
    out.set(origin.x + sin * along + cos * across, 0, origin.z + cos * along - sin * across);
    return trapezoid(t, rest.at);
  }

  /** One physics step. Returns the facing, or undefined once locomotion may take over. */
  step(dt: number, cruise: number) {
    const p = this.plan;
    if (!this.active || !p) return;
    // Moved by something else, such as a checkpoint.
    if (!this.body.followed) {
      this.cancel();
      return;
    }
    if (this.time >= p.move.exit) {
      const v = Math.max(cruise, .6);
      this.active = false;
      this.body.release({ x: Math.sin(p.obstacle.yaw) * v, y: 0, z: Math.cos(p.obstacle.yaw) * v });
      return;
    }
    this.time = Math.min(this.time + dt * p.rate, p.move.exit);
    const along = this.along(p, this.time), { yaw } = p.obstacle;
    at.set(p.origin.x + Math.sin(yaw) * along, p.origin.y + this.rise(p, this.time), p.origin.z + Math.cos(yaw) * along);
    this.body.move(at, dt);
    return yaw;
  }

  /** The picture runs on its own clock, never ahead of the physics. */
  show(dt: number) {
    const p = this.plan;
    if (!p) return;
    this.shown += dt * p.rate;
    if (this.active) this.shown = clamp(this.shown, this.time - .05, this.time);
    else if (this.shown > p.move.exit + FADE_OUT * p.rate) this.plan = undefined;
  }

  cancel() {
    if (this.active) this.body.release();
    this.active = false;
    this.plan = undefined;
  }
}
