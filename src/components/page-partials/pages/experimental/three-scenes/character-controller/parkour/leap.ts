import { MathUtils, Vector3 } from "three";
import { CarriedBody } from "./carried-body";
import type { ObstacleQuery } from "./obstacle";
import type { Motion, Recorded } from "./recorded";

/**
 * From one block to the next over a gap: off the right foot, the left one
 * stretched out for the far edge and the body coming over it. The recording is
 * fitted to the measured gap and the foot is planted where it lands.
 * Down from a height it is the same leap with a real fall in the middle. A long
 * fall is handed over in the air to Landing, which rolls or comes down hard.
 */
export type LeapClip = "leap" | "stretch";
export const LEAP_CLIPS: Record<LeapClip, string> = {
  leap: "/3d-models/animations-pack/Jump/Running Jump.fbx",
  // The arms go up for an edge that is out of reach.
  stretch: "/3d-models/animations-pack/Climb/Idle To Braced Hang.fbx",
};
/** Clip seconds: the arms on the way up, and high over the head. */
const RAISE = [.38, .62] as const;

/** Clip seconds: the left foot is down, and the body is well past it. */
const TOUCH = .6, PAST = .75;
/** On the spot the free leg stays as it is from here, and is set down beside the other. */
const REST = .63;
/** Heights of the far side the leg can still reach, from the soles. */
const HIGHEST = 1, LOWEST = -1.4;
/** A gap: this much lower than both sides, and at least this wide. */
const DEEP = .45, WIDE = .35;
const STEP = .08, FAR = 6.5;
/** The ankle comes down this far behind the edge. */
const INSET = .22;
/** Look a little to the sides too: nobody aims at a block to the degree. */
const ASIDE = [0, .09, -.09, .18, -.18];
const FADE_IN = .1, FADE_OUT = .24, STAND = .46;
/** A jump key pressed in the air leads on to the next block. */
const EARLY = .12;

const { smoothstep, lerp, clamp } = MathUtils;
const v = new Vector3(), w = new Vector3();

/** Down from an edge: how high it goes first, and the lowest floor the leg can take. Below that the landing is a roll. */
const HOP = .4, WISH = .95, SOFT = -2.6, DEEPEST = 30;
/** A long fall leaves the recording this far under the edge. */
const LEAVE = -1.3;
/** Far enough past the edge not to come down on it again. */
const CLEAR = .4;

/** Seconds to the floor, speed forward and up, and gravity. */
type Fall = { time: number; pace: number; rise: number; gravity: number };
type Gap = { yaw: number; edge: number; land: number; level: number; fall?: Fall };
/** `wish`: an edge ahead that is out of reach. */
type Approach = { yaw: number; speed: number; wish?: Vector3 };

/** The floor along the way. Distances are from the body's axis, heights from its soles. */
function sounding({ physics: { world, rapier }, filter, body, at, support }: ObstacleQuery, yaw: number, deepest: number) {
  const feet = at.y - support, dx = Math.sin(yaw), dz = Math.cos(yaw), over = HIGHEST + .15;
  /** Undefined: something stands in the way. */
  const ground = (along: number) => {
    const hit = world.castRayAndGetNormal(new rapier.Ray({ x: at.x + dx * along, y: feet + over, z: at.z + dz * along }, { x: 0, y: -1, z: 0 }), over + deepest, true, undefined, filter, undefined, body);
    if (!hit) return -Infinity;
    const owner = hit.collider.parent();
    if (hit.timeOfImpact < .01 || (owner && !owner.isFixed())) return;
    return hit.normal.y < .75 ? -Infinity : over - hit.timeOfImpact;
  };
  /** The exact place between two samples where `there` begins to hold. */
  const between = (from: number, to: number, there: (height: number) => boolean) => {
    for (let i = 0; i < 4; i++) {
      const mid = (from + to) / 2, height = ground(mid);
      if (height !== undefined && there(height)) to = mid;
      else from = mid;
    }
    return to;
  };
  return { ground, between };
}

/** The far side of a gap straight ahead. */
function findGap(query: ObstacleQuery, yaw: number, reach: number): Gap | undefined {
  const { ground, between } = sounding(query, yaw, .6 - LOWEST);
  let edge = 0, before = 0, bottom = Infinity;
  for (let along = 0; along < FAR; along += STEP) {
    const height = ground(along);
    if (height === undefined) return;
    if (!edge) {
      if (height < before - DEEP) {
        edge = between(along - STEP, along, h => h < before - DEEP);
        bottom = height;
      } else if (along > reach || Math.abs(height) > .4) return;
      before = height;
      continue;
    }
    if (height < LOWEST || height < bottom + DEEP) {
      bottom = Math.min(bottom, height);
      continue;
    }
    const near = between(along - STEP, along, h => h > height - .15);
    if (near - edge < WIDE) return;
    // Room for a foot at least.
    let depth = 0;
    while (depth < 1 && Math.abs((ground(near + depth + .04) ?? 9) - height) < .3) depth += STEP;
    if (depth < .3) return;
    const land = near + Math.min(INSET, depth * .45);
    return { yaw, edge, land, level: ground(land) ?? height };
  }
}

/** Off an edge with nothing to land on but the floor below. `foot`: how far ahead of the body the foot comes down. */
function findDrop(query: ObstacleQuery, yaw: number, speed: number, foot: number, wish?: Vector3): Gap & { off: number; fall: Fall } | undefined {
  const { physics: { world, rapier }, filter, body, at, support } = query;
  const { ground, between } = sounding(query, yaw, DEEPEST), reach = 1.2 + speed * .35;
  let edge = 0, before = 0;
  for (let along = 0; !edge; along += STEP) {
    const height = ground(along);
    if (height === undefined || along > reach + STEP) return;
    if (height < before - DEEP) edge = between(along - STEP, along, h => h < before - DEEP);
    else if (Math.abs(height) > .4) return;
    before = height;
  }
  // A wall or an edge to catch over there: that is what the plain jump is for.
  const ahead = edge + Math.max(1.5, .8 + speed * .7), dir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  if (!wish) for (const height of [.8, 1.5]) {
    if (world.castShape({ x: at.x, y: at.y - support + height, z: at.z }, { x: 0, y: 0, z: 0, w: 1 }, dir, new rapier.Ball(.25), 0, ahead, true, undefined, filter, undefined, body)) return;
  }
  const gravity = Math.abs(world.gravity.y) * body.gravityScale(), rise = Math.sqrt(2 * gravity * (wish ? WISH : HOP));
  // Short of the wall with an edge that is too far or too high.
  const wall = wish ? Math.hypot(wish.x - at.x, wish.z - at.z) - .4 : Infinity;
  if (wall < edge + .45) return;
  let pace = Math.max(speed, wish ? 3.4 : 1.9);
  // The last step to the edge is a step.
  const off = Math.max(0, edge - Math.max(.45, pace * .3));
  let land = edge + .5, time = 0, level = 0;
  for (let i = 0; i < 4; i++) {
    const floor = ground(land);
    if (floor === undefined || floor > -DEEP || floor === -Infinity) return;
    level = floor;
    time = (rise + Math.sqrt(rise * rise - 2 * gravity * level)) / gravity;
    pace = Math.max(pace, (edge + .4 - foot - off) / time);
    pace = Math.min(pace, (wall - off) / time);
    land = off + pace * time + foot;
    if (land > wall) land = wall;
  }
  if (level > SOFT && [-.2, .2].some(by => Math.abs((ground(land + by) ?? 9) - level) > .3)) return;
  // Room all the way down, or as far as the recording goes.
  const point = (t: number) => ({ x: at.x + dir.x * (off + pace * t), y: at.y - support + Math.max(level, rise * t - gravity * t * t / 2) + .95, z: at.z + dir.z * (off + pace * t) });
  for (let t = 0; t < time - .01; t += time / 5) {
    const from = point(t), to = point(t + time / 5);
    if (world.castShape(from, { x: 0, y: 0, z: 0, w: 1 }, { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }, new rapier.Ball(.25), 0, 1, true, undefined, filter, undefined, body)) return;
  }
  return { yaw, edge, land, level, off, fall: { time, pace, rise, gravity } };
}

/** Room for the body on its way over and where it comes down. */
function clear({ physics: { world, rapier }, filter, body, at, support }: ObstacleQuery, { yaw, edge, land, level }: Gap) {
  const feet = at.y - support, dx = Math.sin(yaw), dz = Math.cos(yaw), upright = { x: 0, y: 0, z: 0, w: 1 };
  const point = (along: number, height: number) => ({ x: at.x + dx * along, y: feet + height, z: at.z + dz * along });
  const way = [point(0, .95), point((edge + land) / 2, Math.max(0, level) + 1.2), point(land, level + 1)];
  for (let i = 1; i < way.length; i++) {
    const [from, to] = [way[i - 1], way[i]];
    if (world.castShape(from, upright, { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }, new rapier.Ball(.25), 0, 1, true, undefined, filter, undefined, body)) return false;
  }
  return !world.intersectionWithShape(point(land + .05, level + support + .12), upright, new rapier.Capsule(support - .34, .24), undefined, filter, undefined, body);
}

export class Leap implements Recorded<LeapClip> {
  scale = 0;
  motions?: Record<LeapClip, Motion>;
  active = false;
  readonly layers: Recorded<LeapClip>["layers"] = [];
  time = 0;
  gap?: Gap;
  private readonly body = new CarriedBody();
  /** The soles at the jump key. */
  private readonly origin = new Vector3();
  private support = 0;
  /** Way of the body at the jump key, on taking off, at touchdown and now. */
  private off = 0;
  private down = 0;
  private along = 0;
  private speed = 0;
  private rate = 1;
  /** Share of the recorded height over the ground: a short leap stays low. */
  private arc = 1;
  private since = 0;
  private gone = -1;
  private stands = false;
  private held = true;
  private queued = false;
  /** Seconds since the foot came down from a fall. */
  private landed = 0;
  private depth = 1;
  /** A strike from above takes the body over in the air. */
  yields?: () => boolean;
  private wish?: Vector3;
  private readonly over = new Vector3();
  /** How far the knees still have to straighten after it. */
  private rises = 0;

  begin(query: ObstacleQuery, { yaw, speed, wish }: Approach) {
    if (this.active || !this.motions || !this.scale) return false;
    this.wish = undefined;
    const { scale: s } = this, most = (2.3 + .45 * speed) * s, reach = 1.2 + speed * .35;
    for (const aside of ASIDE) {
      const gap = findGap(query, yaw + aside, reach);
      if (!gap || !clear(query, gap)) continue;
      const down = gap.land - this.ahead(TOUCH);
      // Off at once when the far side is within easy reach. Otherwise run on, to the very edge if need be.
      const off = speed > 1 ? clamp(down - most * .8, 0, Math.max(0, gap.edge - .05)) : 0;
      const way = down - off;
      if (way > most || way < .2) continue;
      this.rate = TOUCH / clamp(.35 + .085 * way + .1 * Math.max(0, gap.level), .42, .8);
      this.arc = clamp(.4 + .26 * way, .5, 1);
      return this.start(query, gap, off, down, speed);
    }
    const foot = this.ahead(TOUCH), drop = findDrop(query, yaw, speed, foot, wish);
    if (!drop) return false;
    this.wish = wish;
    this.rate = 1;
    // The body itself goes up and down here.
    this.arc = 0;
    return this.start(query, drop, drop.off, drop.land - foot, speed);
  }
  private start(query: ObstacleQuery, gap: Gap, off: number, down: number, speed: number) {
    this.gap = gap;
    this.off = off;
    this.down = down;
    this.along = 0;
    this.support = query.support;
    this.origin.set(query.at.x, query.at.y - query.support, query.at.z);
    this.speed = Math.max(speed, 2.6);
    this.time = -off / this.speed * this.rate;
    this.since = this.landed = 0;
    this.gone = -1;
    this.stands = this.queued = false;
    this.held = true;
    this.active = true;
    this.layers.length = 0;
    this.layers.push({ name: "leap", time: 0, weight: 1 });
    this.body.take(query.body);
    return true;
  }

  /** In the air on the way down from a height. */
  get falling() { return this.active && !!this.gap?.fall && this.time >= 0 && this.time < TOUCH; }
  /** Height a fall counts from, for a body at `y`. */
  top(y: number) { return this.falling ? this.origin.y + this.support + (this.wish ? WISH : HOP) : y; }
  /** Clip time in a fall: off the foot and the leg out at once, held there, and down with the floor. */
  private pose({ time }: Fall) {
    const t = this.since, out = Math.min(.3, time * .55), reach = .16;
    if (t < out) return .36 * t / out;
    if (this.gap!.level <= SOFT) return Math.min(.44, .36 + .3 * (t - out));
    if (t < time - reach) return lerp(.36, .42, (t - out) / (time - reach - out));
    return Math.min(TOUCH, lerp(.42, TOUCH, (t - time + reach) / reach));
  }

  /** The left ankle in front of the pelvis. */
  private ahead(t: number) {
    const { leftFoot, hips } = this.motions!.leap;
    return (leftFoot(t, v).z - hips(t, w).z) * this.scale;
  }
  private flown(t: number) {
    const { hips } = this.motions!.leap, from = hips(0, v).z;
    return (hips(t, v).z - from) / (hips(TOUCH, v).z - from);
  }
  /** The floor under the body, from the soles at the start. */
  private floor() {
    const { level, fall } = this.gap!, t = this.time;
    if (fall) return t < 0 ? 0 : t < TOUCH ? Math.max(level, fall.rise * this.since - fall.gravity * this.since ** 2 / 2) : level;
    return level * (level > 0 ? smoothstep(t, .02, .36) : smoothstep(t, .2, TOUCH));
  }
  private at(along: number, side: number, height: number, out: Vector3) {
    const { yaw } = this.gap!, { origin } = this;
    return out.set(origin.x + Math.sin(yaw) * along + Math.cos(yaw) * side, origin.y + height, origin.z + Math.cos(yaw) * along - Math.sin(yaw) * side);
  }

  /** One physics step. `pace`: how fast the player wants to go on. Returns the facing, or undefined once the body is free. */
  step(dt: number, pace: number, jump: boolean) {
    const { gap } = this;
    if (!this.active || !this.motions || !gap) return;
    if (!this.body.followed) {
      this.cancel();
      return;
    }
    if (jump && !this.held && this.time > EARLY) this.queued = true;
    this.held = jump;
    const { fall } = gap;
    if (fall && this.time < TOUCH) {
      if (this.time < 0) {
        this.time = Math.min(0, this.time + dt);
        this.along = this.off + this.time * this.speed;
      } else {
        this.since += dt;
        this.time = Math.max(1e-3, this.pose(fall));
        this.along = this.off + fall.pace * Math.min(this.since, fall.time);
        this.speed = fall.pace;
        if ((gap.level <= SOFT && this.floor() < LEAVE) || (this.along > gap.edge + CLEAR && this.yields?.())) {
          this.letGo(true, fall.rise - fall.gravity * this.since);
          return;
        }
      }
    } else if (this.time < TOUCH) {
      this.time = Math.min(TOUCH, this.time + dt * this.rate);
      const was = this.along;
      this.along = this.time < 0 ? this.off + this.time / this.rate * this.speed : lerp(this.off, this.down, this.flown(this.time));
      if (this.time > 0) {
        this.since += dt;
        this.speed = (this.along - was) / dt;
      }
    } else {
      // On the foot. The recording follows the body over it, so the foot cannot slide.
      this.since += dt;
      // Running on there is no time to sink as deep.
      if (!this.landed) this.depth = pace > 0 ? .45 : 1;
      this.landed += dt;
      if (pace > 0) this.speed = pace + (this.speed - pace) * Math.exp(-9 * dt);
      else this.speed = Math.min(this.speed, Math.max(0, gap.land + .03 * this.speed - this.along) * 10);
      this.along += this.speed * dt;
      const ahead = gap.land - this.along, last = pace > 0 ? PAST : REST;
      while (this.time < last && this.ahead(this.time) > ahead) this.time += 1 / 240;
      if (pace > 0 ? this.time >= PAST : this.speed < .5) {
        this.letGo(pace > 0);
        return;
      }
    }
    this.at(this.along, 0, this.floor() + this.support, v);
    this.body.move(v, dt);
    return gap.yaw;
  }
  private letGo(moving: boolean, y = 0) {
    const { yaw } = this.gap!, speed = moving ? this.speed : 0;
    this.lifted(this.over);
    this.rises = moving && this.time >= TOUCH ? this.give() * this.scale : 0;
    this.stands = !moving;
    this.active = false;
    this.gone = 0;
    this.body.release({ x: Math.sin(yaw) * speed, y, z: Math.cos(yaw) * speed });
  }
  /** The jump key was pressed again on the way: once. */
  takeQueued() {
    const { queued } = this;
    if (!this.active) this.queued = false;
    return queued && !this.active;
  }

  /** In the air, stretching for an edge: the way it is on. */
  get stretching() { return this.wish && this.falling && this.since > .12 ? this.gap!.yaw : undefined; }

  private get fade() { return this.stands ? STAND : FADE_OUT; }
  /** Share of the walking speed while the feet are still being put down. */
  get pace() { return this.stands && this.gone >= 0 ? smoothstep(this.gone, .1, STAND) : 1; }
  weight() {
    if (this.gone >= 0) return 1 - smoothstep(this.gone, 0, this.fade);
    return this.active ? smoothstep(this.since, 0, FADE_IN) : 0;
  }
  /** The pelvis over the soles. */
  private lifted(out: Vector3) {
    const { hips } = this.motions!.leap, t = Math.max(0, this.time), high = hips(t, out).y;
    const flat = lerp(hips(0, out).y, hips(TOUCH, out).y, Math.min(1, t / TOUCH));
    return out.set(0, (t < TOUCH ? flat + (high - flat) * this.arc : high - this.give()) * this.scale, 0);
  }
  /** The knees take up a fall. */
  private give() {
    const { fall, level } = this.gap!, t = this.landed;
    return fall ? this.depth * clamp(-level * .14, .07, .3) * smoothstep(t, 0, .12) * (1 - smoothstep(t, .14, .5)) : 0;
  }
  pelvis(soles: Vector3, out: Vector3) {
    if (this.active) this.lifted(out);
    else {
      out.copy(this.over);
      out.y += this.rises * smoothstep(this.gone, 0, .1);
    }
    return out.add(soles);
  }
  /** The arms go up for the edge he does not reach, until it is past him. */
  private stretch() {
    const { wish, gap, since } = this;
    if (!wish || !gap?.fall || !this.active || this.time < 0) return 0;
    const last = gap.fall.rise * 2 / gap.fall.gravity;
    return smoothstep(since, .02, .16) * (1 - smoothstep(since, last, last + .22));
  }
  /** The recorded arms do it all. */
  hand() { return 0; }
  foot(side: "left" | "right", out: Vector3) {
    if (!this.active || !this.motions) return 0;
    const t = this.time, s = this.scale, { leftFoot, rightFoot, hips } = this.motions.leap;
    if (side === "left") {
      leftFoot(TOUCH + .02, w);
      const aside = (w.x - hips(TOUCH, v).x) * s;
      this.at(this.gap!.land, aside, this.gap!.level + w.y * s, out);
      return smoothstep(t, .36, TOUCH - .02);
    }
    if (this.gap!.fall && t >= TOUCH) {
      // Bent knees do not push the free foot through the floor.
      rightFoot(t, w).sub(hips(t, v));
      this.at(this.along + w.z * s, w.x * s, this.gap!.level + (w.y + v.y) * s, out);
      return 1;
    }
    // The other one pushes off from where it stands.
    rightFoot(0, w);
    const from = hips(0, v), aside = (w.x - from.x) * s;
    this.at(this.off + (w.z - from.z) * s, aside, w.y * s, out);
    return 1 - smoothstep(t, .03, .11);
  }
  foothold(side: "left" | "right") {
    if (!this.stands || this.gone < 0) return;
    return side === "right" ? 1 - smoothstep(this.gone, 0, .24) : 1 - smoothstep(this.gone, .22, STAND - .04);
  }
  show(dt: number) {
    const [layer] = this.layers;
    if (!layer) return;
    const weight = this.stretch();
    this.layers.length = 1;
    if (weight) this.layers.push({ name: "stretch", time: lerp(RAISE[0], RAISE[1], smoothstep(this.since, .02, .24)), weight, legs: "leap", legsAt: Math.max(0, this.time) });
    if (this.active) layer.time = Math.max(0, this.time);
    else if (this.gone >= 0) {
      if (!this.stands) layer.time = Math.min(this.motions?.leap.duration ?? 0, layer.time + dt * .8);
      this.gone += dt;
      if (this.gone > this.fade) this.gone = -1;
    }
  }
  cancel() {
    if (this.active) this.body.release();
    this.active = this.stands = this.queued = false;
    this.gone = -1;
  }
}
