import { MathUtils, Vector3 } from "three";
import { CarriedBody } from "./carried-body";
import { findLedge, standAbove, type Ledge } from "./ledge";
import type { ObstacleQuery } from "./obstacle";
import type { Motion, Recorded } from "./recorded";

/**
 * Hanging by the hands: jump up to an edge, go along it, leap to the next one,
 * reach for a hold above or below, climb up or let go. The recordings are fixed to the edge by their wrists, so
 * the hands stay on it whatever its height. Physics carries the body along.
 */
export type HangClip = "jump" | "braced" | "free" | "left" | "right" | "hopLeft" | "hopRight" | "toFree" | "toBraced" | "up" | "drop";
const dir = "/3d-models/animations-pack/Climb/";
export const HANG_CLIPS: Record<HangClip, string> = {
  jump: dir + "Idle To Braced Hang.fbx", braced: dir + "Hanging Rifle Idle.fbx", free: dir + "Hanging Idle.fbx",
  // The recording to the left has its hands askew. The one to the right is mirrored instead.
  left: dir + "Braced Hang Shimmy (1).fbx", right: dir + "Braced Hang Shimmy (1).fbx",
  hopLeft: dir + "Braced Hang Hop Left.fbx", hopRight: dir + "Braced Hang Hop Right.fbx",
  toFree: dir + "Braced To Free Hang.fbx", toBraced: dir + "Free Hang To Braced.fbx",
  up: dir + "Braced Hang To Crouch.fbx", drop: dir + "Braced Hang Drop.fbx",
};
export const MIRRORED: HangClip[] = ["left"];

/** Clip seconds at which both hands hold the edge: the wrists there are the wrists on the edge. */
const HELD: Record<HangClip, readonly [number, number]> = {
  jump: [1.2, 1.2], braced: [0, 0], free: [0, 0], left: [0, 0], right: [0, 0], hopLeft: [0, 0], hopRight: [0, 0],
  toFree: [0, .93], toBraced: [0, 1.13], up: [0, 0], drop: [0, 0],
};
const RATE: Record<HangClip, number> = {
  jump: 1.2, braced: 1, free: 1, left: 1.45, right: 1.45, hopLeft: 1.15, hopRight: 1.25, toFree: 1.2, toBraced: 1.2, up: 1.1, drop: 1.15,
};
/** The hands are off the edge: here the leap is fitted to the measured gap. */
const FLIGHT = { hopLeft: [.38, .7], hopRight: [.3, .6] } as const;
/** Wrists in front of the face and under the top, in actor metres. */
const GRIP = { out: .05, down: .125 };
/** Without a wall for the feet the body keeps this far from what it hangs on. */
const CLEAR = .1;
/** Soles of a hanging body under the edge, in actor metres. */
const SOLES = 1.99;
const JUMP = { from: .2, air: .52, leave: .46, hold: .64, end: 1.15 };
/** Pulling up before the hands leave for a higher hold. */
const PULL = .27;
/** Holds above and below, from the one in the hands. */
const ABOVE = { low: .3, high: 1.35, want: .7 }, BELOW = { low: -1.4, high: -.3, want: -.7 };
const ASIDE = [0, .15, .3, .45, .6, .75, .9, 1.05, 1.2, 1.35, 1.5], LEANING = [.45, .6, .3, .75, .9, 1.05, 1.2, 1.35, 1.5, .15, 0];
const DROP_AT = .5, UP_END = 1.1;
/** The recording ends with the soles this far over the top, in actor metres. */
const SUNK = .085;
/** World metres of the pilot, for whom the reaches below are measured, per actor metre. */
const PILOT = .95;
/** Edges within reach above the soles: from the ground, and in the air. */
const REACH = { low: 1.42, high: 2.7, want: 2.2 }, CATCH = { low: 1.1, high: 2.4, want: 1.9 };
/** On rock the hold is rarely straight ahead: look this far to the sides too. */
const NEARBY = [0, .25, -.25, .5, -.5, .75, -.75];
/** Centres of the next hold after a leap, nearest to the recorded one first. */
const LEAPS = [1.4, 1.5, 1.3, 1.6, 1.2, 1.7, 1.1, 1.8, 1, 1.9, 2, .9, 2.1];
/** A key pressed during a move is kept this long, and the way along the edge hurries to it. */
const KEEP = 1.1, HURRY = 1.6;
const FADE_IN = .14, FADE_OUT = .32, SWITCH = .16;
/** Getting up from the crouch on top: one foot is set down after the other, and only then does the pilot walk off. */
const STAND = .56, FIRST = [0, .26] as const, SECOND = [.24, .5] as const;

const { smoothstep, lerp } = MathUtils;
const a = new Vector3(), b = new Vector3(), c = new Vector3(), root = new Vector3();

export type HangInput = { side: number; up: boolean; down: boolean; jump: boolean };
type Point = "hips" | "left" | "right";
const POINTS: Point[] = ["hips", "left", "right"];

export class Hang implements Recorded<HangClip> {
  scale = 0;
  motions?: Record<HangClip, Motion>;
  active = false;
  /** Told when the hands get busy and when they are free again. */
  onChange?: (hanging: boolean) => void;
  readonly layers: Recorded<HangClip>["layers"] = [];
  clip: HangClip = "braced";
  time = 0;
  ledge?: Ledge;
  private next?: Ledge;
  private query?: ObstacleQuery;
  private readonly body = new CarriedBody();
  /** Seconds since the hold began, since the last change of clip and since letting go. */
  private age = 0;
  private since = 0;
  private gone = -1;
  /** Let go on top of the edge, with the feet on it. */
  private stands = false;
  private readonly start = new Vector3();
  /** The pelvis as the reach for the edge began, and how fast its recording goes until the hands are there. */
  private readonly from = new Vector3();
  private reach = RATE.jump;
  private air = false;
  /** The hold to go for after pulling up. */
  private higher?: Ledge;
  private inside = 0;
  /** Ground under the body: the capsule stays above it. */
  private floor = -Infinity;
  /** What a change of clip would jump by, wound down over the next moments. */
  private readonly slack = { hips: new Vector3(), left: new Vector3(), right: new Vector3() };
  /** The pelvis over the soles at the moment of letting go. */
  private readonly over = new Vector3();
  /** How the legs hang: on the wall or free. */
  private legs: "braced" | "free" = "braced";
  private was?: Vector3[];
  private held = { up: true, jump: true };
  private wanted = { up: false, jump: false, side: 0, left: 0 };

  private get size() { return this.scale / PILOT; }

  /** The jump key at a wall, or in the air within reach of an edge. */
  begin(query: ObstacleQuery, { yaw, speed, air }: { yaw: number; speed: number; air: boolean }) {
    if (this.active || !this.motions || !this.scale) return false;
    const feet = query.at.y - query.support, reach = air ? CATCH : REACH, { size } = this;
    let ledge: Ledge | undefined;
    for (const aside of NEARBY) {
      ledge = findLedge(query, { x: query.at.x + Math.cos(yaw) * aside * size, z: query.at.z - Math.sin(yaw) * aside * size, yaw,
        reach: (air ? 1 : 1.1) * size + (air ? 0 : speed * .16),
        low: feet + reach.low * size, high: feet + reach.high * size, want: feet + reach.want * size, size });
      if (ledge) break;
    }
    if (!ledge) return false;
    this.query = { ...query };
    this.ledge = ledge;
    this.active = true;
    this.age = this.since = 0;
    this.gone = -1;
    this.stands = false;
    this.next = this.was = undefined;
    this.legs = "braced";
    this.air = air;
    this.clip = "jump";
    this.time = air ? JUMP.air : JUMP.from;
    this.layers.length = 0;
    this.layers.push({ name: "jump", time: this.time, weight: 1 });
    for (const point of POINTS) this.slack[point].setScalar(0);
    // From where the body is to where the recording has it.
    this.start.set(query.at.x, feet, query.at.z);
    this.from.copy(this.start).y += this.motions.jump.hips(JUMP.from, b).y * this.scale;
    this.higher = undefined;
    this.reach = air ? this.hurry() : RATE.jump;
    // The keys that led here do not lead on.
    this.held = { up: true, jump: true };
    this.wanted.left = 0;
    this.measureFloor();
    this.body.take(query.body);
    this.onChange?.(true);
    return true;
  }

  /** A joint of a clip at the edge, in world metres. */
  private place(point: Point, clip: HangClip, time: number, out: Vector3) {
    const motion = this.motions![clip], [from, to] = HELD[clip], { duration } = motion;
    const wrists = (t: number, v: Vector3) => {
      motion.left(t, v);
      const { y, z } = v;
      motion.right(t, v);
      return [(y + v.y) / 2, (z + v.z) / 2];
    };
    const [y0, z0] = wrists(from, out), [y1, z1] = to > from ? wrists(to, out) : [y0, z0];
    const k = to > from ? smoothstep(time, .1, duration - .1) : 0;
    motion[point](time, out);
    const { point: edge, yaw } = this.ledge!, s = this.scale, sin = Math.sin(yaw), cos = Math.cos(yaw);
    const side = out.x * s, up = (out.y - lerp(y0, y1, k) - GRIP.down) * s;
    let ahead = (out.z - lerp(z0, z1, k) - GRIP.out) * s;
    const clear = point !== "hips" ? 0 : clip === "free" ? 1 : clip === "toFree" ? k : clip === "toBraced" ? 1 - k : 0;
    ahead -= CLEAR * s * clear;
    out.set(edge.x + cos * side + sin * ahead, edge.y + up, edge.z - sin * side + cos * ahead);
    if (this.next && this.clip === clip) this.fit(clip, time, out);
    if (point !== "hips") {
      const { up, ahead } = this.ledge![point], to = this.next?.[point], k = to && this.clip === clip ? this.passed(clip, time) : 0;
      const deep = lerp(ahead, to?.ahead ?? 0, k);
      out.x += sin * deep;
      out.y += lerp(up, to?.up ?? 0, k);
      out.z += cos * deep;
    }
    if (point === "hips" && this.legs === "free" && (clip === "left" || clip === "right")) {
      // Free legs pull the body down and under the hands.
      const { free, braced } = this.motions!;
      const down = (free.hips(0, b).y - free.left(0, b).y - braced.hips(0, b).y + braced.left(0, b).y) * s;
      const under = (free.hips(0, b).z - free.left(0, b).z - braced.hips(0, b).z + braced.left(0, b).z - CLEAR) * s;
      out.x += sin * under;
      out.y += down;
      out.z += cos * under;
    }
    if (clip === "up") {
      const deeper = this.inside - .19 * s;
      // Done before the first foot is down, or it would slide.
      out.x += sin * deeper * smoothstep(time, .45, .9);
      out.z += cos * deeper * smoothstep(time, .45, .9);
      out.y -= SUNK * s * smoothstep(time, .8, 1.06);
    }
    return out;
  }
  /** Way along the edge in the recording. */
  private travel(clip: HangClip) { return this.motions![clip].hips(9, b).x * this.scale; }
  /** Share of the way to the next hold. */
  private passed(clip: HangClip, time: number) {
    const [from, until] = FLIGHT[clip as keyof typeof FLIGHT] ?? [.05, this.motions![clip].duration - .05];
    return smoothstep(time, from, until);
  }
  private fit(clip: HangClip, time: number, out: Vector3) {
    const { point, yaw } = this.ledge!, to = this.next!.point, way = this.travel(clip);
    const k = this.passed(clip, time);
    out.x += (to.x - point.x - Math.cos(yaw) * way) * k;
    out.y += (to.y - point.y) * k;
    out.z += (to.z - point.z + Math.sin(yaw) * way) * k;
  }

  private at(point: Point, out: Vector3) {
    this.place(point, this.clip, this.time, out);
    out.addScaledVector(this.slack[point], 1 - smoothstep(this.since, 0, SWITCH * 1.4));
    if (this.clip === "jump" && point === "hips") {
      const { from, air, leave, hold } = JUMP, t = this.time;
      this.place("hips", "jump", this.air ? air : from, c);
      const flat = 1 - smoothstep(t, this.air ? air : from, hold - .03), high = 1 - smoothstep(t, this.air ? air : leave, hold);
      out.x += (this.from.x - c.x) * flat;
      out.z += (this.from.z - c.z) * flat;
      out.y += (this.from.y - c.y) * high;
    }
    return out;
  }

  /** Soles of the upright body that goes along with the pelvis. */
  private soles(hips: Vector3, out: Vector3) {
    const { ledge, scale: s, time: t } = this;
    let y = Math.max((this.next && this.clip !== "up" ? lerp(ledge!.point.y, this.next.point.y, smoothstep(t, .3, .7)) : ledge!.point.y) - SOLES * s, this.floor);
    if (this.clip === "jump") y = lerp(this.start.y, y, smoothstep(t, this.air ? JUMP.air : JUMP.leave, JUMP.hold));
    if (this.clip === "up" && !this.higher) y = lerp(y, ledge!.point.y, smoothstep(t, .35, 1));
    return out.set(hips.x, y, hips.z);
  }

  /** Clip seconds per second while the body flies from here to the edge. */
  private hurry() {
    const way = this.place("hips", "jump", JUMP.air, c).distanceTo(this.from);
    return (JUMP.hold - JUMP.air) / (.16 + .17 * way);
  }
  /** Let one hold go for another, above or below. */
  private leap(ledge: Ledge) {
    const hips = this.at("hips", new Vector3());
    this.soles(hips, this.start);
    this.from.copy(hips);
    this.play("jump");
    for (const point of POINTS) this.slack[point].setScalar(0);
    this.ledge = ledge;
    this.higher = undefined;
    this.legs = "braced";
    this.air = true;
    this.time = JUMP.air;
    this.reach = this.hurry();
    this.measureFloor();
  }

  private play(clip: HangClip, next?: Ledge) {
    const was = this.was ?? this.points();
    this.was = undefined;
    this.clip = clip;
    this.time = this.since = 0;
    this.next = next;
    POINTS.forEach((point, i) => this.slack[point].subVectors(was[i], this.place(point, clip, 0, a)));
    this.layers.push({ name: clip, time: 0, weight: 0, legs: this.legs === "free" && (clip === "left" || clip === "right") ? "free" : undefined });
    if (this.layers.length > 3) this.layers.splice(1, 1);
  }
  private points() { return POINTS.map(point => this.at(point, new Vector3())); }
  /** A move is over: the next one, or the rest that fits the wall here. */
  private arrive(input: HangInput) {
    const { clip } = this;
    this.was = this.points();
    if (this.next) this.ledge = this.next;
    this.next = undefined;
    this.measureFloor();
    const rest = this.ledge!.braced ? "braced" : "free";
    // Only the way along the edge is taken with free legs. A leap ends on the wall.
    const now = clip === "toFree" ? "free" : clip === "left" || clip === "right" ? this.legs : "braced";
    this.legs = rest;
    if (now !== rest) this.play(rest === "free" ? "toFree" : "toBraced");
    else if (!this.choose(input)) this.play(rest);
  }
  private measureFloor() {
    const { physics: { world, rapier }, filter, body } = this.query!, { point, yaw } = this.ledge!;
    const from = { x: point.x - Math.sin(yaw) * .4, y: point.y - .5, z: point.z - Math.cos(yaw) * .4 };
    const hit = world.castRay(new rapier.Ray(from, { x: 0, y: -1, z: 0 }), 2, true, undefined, filter, undefined, body);
    this.floor = hit ? from.y - hit.timeOfImpact : -Infinity;
  }

  /** The next hold to a side: `way` metres off, give or take the height. */
  private beside(side: number, way: number, rise: number) {
    const { point, yaw } = this.ledge!, query = this.query!;
    const x = point.x + Math.cos(yaw) * side * way, z = point.z - Math.sin(yaw) * side * way;
    const found = findLedge(query, { x: x - Math.sin(yaw) * .5, z: z - Math.cos(yaw) * .5, yaw, reach: 1,
      low: point.y - rise, high: point.y + rise, want: point.y, size: this.size }, [0]);
    if (!found) return;
    // Nothing in between to run into.
    const { physics: { world, rapier }, filter, body } = query;
    const from = { x: point.x - Math.sin(yaw) * .36, y: point.y - .5, z: point.z - Math.cos(yaw) * .36 };
    return world.castRay(new rapier.Ray(from, { x: Math.cos(yaw) * side, y: 0, z: -Math.sin(yaw) * side }), way + .25, true, undefined, filter, undefined, body)
      ? undefined : found;
  }

  /** A hold above or below, preferably to the side the player leans to. */
  private vertical({ low, high, want }: typeof ABOVE, side: number) {
    const { point, yaw } = this.ledge!, s = this.scale, ways = side ? LEANING.map(way => way * side) : ASIDE.flatMap(way => [way, -way]);
    for (const way of ways) {
      const x = point.x + (Math.cos(yaw) * way - Math.sin(yaw) * .5) * s, z = point.z - (Math.sin(yaw) * way + Math.cos(yaw) * .5) * s;
      const found = findLedge(this.query!, { x, z, yaw, reach: 1, low: point.y + low * s, high: point.y + high * s, want: point.y + want * s, size: this.size }, [0]);
      if (found && Math.abs(found.point.y - point.y) > .2) return found;
    }
  }

  /** True when the keys start a move. */
  private choose({ side, down }: HangInput): boolean {
    const start = (clip: HangClip, next?: Ledge) => { this.play(clip, next); return true; };
    const { ledge, scale: s } = this;
    const wanted = this.wanted.left > 0 ? { ...this.wanted } : { up: false, jump: false, side: 0 };
    this.wanted.left = 0;
    if (down) {
      const lower = this.vertical(BELOW, side);
      if (!lower) return start("drop");
      this.leap(lower);
      return true;
    }
    const over = side || wanted.side;
    if (wanted.jump && over) {
      for (const way of LEAPS) {
        const next = this.beside(over, way * s, .5);
        if (next) return start(over > 0 ? "hopLeft" : "hopRight", next);
      }
      return false;
    }
    if (wanted.up || wanted.jump) {
      const inside = standAbove(this.query!, ledge!, this.size);
      if (inside !== undefined) {
        this.inside = inside;
        return start("up");
      }
      const higher = this.vertical(ABOVE, over);
      if (higher) {
        this.higher = higher;
        this.inside = .19 * s;
        return start("up");
      }
    }
    if (side) for (const way of [.59, .4, .25]) {
      const next = this.beside(side, way * s, .22);
      if (next) return start(side > 0 ? "left" : "right", next);
    }
    return false;
  }

  private listen({ side, up, jump }: HangInput, dt: number) {
    const { held, wanted } = this;
    wanted.left -= dt;
    if ((up && !held.up) || (jump && !held.jump)) Object.assign(wanted, { up: up && !held.up, jump: jump && !held.jump, side, left: KEEP });
    held.up = up;
    held.jump = jump;
  }

  /** One physics step. Returns the facing, or undefined once the body is free. */
  step(dt: number, input: HangInput) {
    if (!this.active || !this.motions || !this.ledge) return;
    if (!this.body.followed) {
      this.cancel();
      return;
    }
    const { clip } = this, { duration } = this.motions[clip];
    let step = dt * RATE[clip];
    this.listen(input, dt);
    this.age += dt;
    this.since += dt;
    if (clip === "jump" && this.time < JUMP.hold) step = dt * this.reach;
    this.time += step * (this.wanted.left > 0 && (clip === "left" || clip === "right") ? HURRY : 1);
    if (clip === "up" && this.higher && this.time >= PULL) this.leap(this.higher);
    else if (clip === "braced" || clip === "free") {
      this.time %= duration;
      this.choose(input);
    } else {
      if (clip === "jump" ? this.time >= JUMP.end : clip === "up" ? this.time >= UP_END : clip === "drop" ? this.time >= DROP_AT : this.time >= duration - 1e-3) {
        if (clip === "up" || clip === "drop") {
          this.stands = clip === "up";
          this.letGo(this.stands ? undefined : { x: 0, y: -.5, z: 0 });
          return;
        }
        this.time = Math.min(this.time, duration);
        this.arrive(input);
      }
    }
    this.at("hips", a);
    this.soles(a, root);
    root.y += this.query!.support;
    this.body.move(root, dt);
    return this.ledge.yaw;
  }

  private letGo(velocity: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 }) {
    // From here the picture stays with the body.
    this.at("hips", this.over);
    this.over.sub(this.soles(this.over, root));
    this.body.release(velocity);
    this.active = false;
    this.gone = 0;
    this.onChange?.(false);
  }

  private get fade() { return this.stands ? STAND : FADE_OUT; }
  /** Share of the walking speed: the feet have to be under the body first. */
  get pace() { return this.stands && this.gone >= 0 ? smoothstep(this.gone, .32, STAND) : 1; }
  foothold(side: "left" | "right") {
    if (!this.stands || this.gone < 0) return;
    const [from, until] = side === "right" ? FIRST : SECOND;
    return 1 - smoothstep(this.gone, from, until);
  }
  weight() {
    if (this.gone >= 0) return 1 - smoothstep(this.gone, 0, this.fade);
    return this.active ? smoothstep(this.age, 0, FADE_IN) : 0;
  }
  /** Measured from the drawn body, which moves between the physics steps too. */
  pelvis(soles: Vector3, out: Vector3) {
    if (this.active) out.subVectors(this.at("hips", a), this.soles(a, root));
    else out.copy(this.over);
    return out.add(soles);
  }
  hand(side: "left" | "right", out: Vector3) {
    if (!this.active) return 0;
    this.at(side, out);
    const t = this.time;
    if (this.clip === "jump") return smoothstep(t, JUMP.hold - .1, JUMP.hold);
    if (this.clip === "up") return 1 - smoothstep(t, .72, .95);
    if (this.clip === "drop") return 1 - smoothstep(t, .3, DROP_AT);
    return 1;
  }
  show(dt: number) {
    if (this.gone >= 0) {
      this.gone += dt;
      if (this.gone > this.fade) this.gone = -1;
    }
    const last = this.layers.length - 1;
    this.layers.forEach((layer, i) => {
      if (i < last) layer.time += dt * RATE[layer.name];
      else {
        layer.time = this.active ? this.time : layer.time + dt * RATE[layer.name];
        layer.weight = i ? smoothstep(this.since, 0, SWITCH) : 1;
      }
    });
    if (last > 0 && this.layers[last].weight >= 1) this.layers.splice(0, last);
  }
  cancel() {
    if (this.active) {
      this.body.release();
      this.active = false;
        this.onChange?.(false);
    }
    this.gone = -1;
    this.next = undefined;
  }
}
