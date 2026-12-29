import { MathUtils, Vector3 } from "three";
import { CarriedBody } from "./carried-body";
import type { ObstacleQuery } from "./obstacle";
import type { Motion, Recorded } from "./recorded";

/**
 * From one block to the next over a gap: off the right foot, the left one
 * stretched out for the far edge and the body coming over it. The recording is
 * fitted to the measured gap and the foot is planted where it lands.
 */
export type LeapClip = "leap";
export const LEAP_CLIPS: Record<LeapClip, string> = { leap: "/3d-models/animations-pack/Jump/Running Jump.fbx" };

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

type Gap = { yaw: number; edge: number; land: number; level: number };
type Approach = { yaw: number; speed: number };

/** The far side of a gap straight ahead. Distances are from the body's axis, heights from its soles. */
function findGap({ physics: { world, rapier }, filter, body, at, support }: ObstacleQuery, yaw: number, reach: number): Gap | undefined {
  const feet = at.y - support, dx = Math.sin(yaw), dz = Math.cos(yaw), over = HIGHEST + .15;
  /** Undefined: something stands in the way. */
  const ground = (along: number) => {
    const hit = world.castRayAndGetNormal(new rapier.Ray({ x: at.x + dx * along, y: feet + over, z: at.z + dz * along }, { x: 0, y: -1, z: 0 }), over - LOWEST + .6, true, undefined, filter, undefined, body);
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
  private readonly over = new Vector3();

  begin(query: ObstacleQuery, { yaw, speed }: Approach) {
    if (this.active || !this.motions || !this.scale) return false;
    const { scale: s } = this, most = (2.3 + .45 * speed) * s, reach = 1.2 + speed * .35;
    for (const aside of ASIDE) {
      const gap = findGap(query, yaw + aside, reach);
      if (!gap || !clear(query, gap)) continue;
      const down = gap.land - this.ahead(TOUCH);
      // Off at once when the far side is within easy reach. Otherwise run on, to the very edge if need be.
      const off = speed > 1 ? clamp(down - most * .8, 0, Math.max(0, gap.edge - .05)) : 0;
      const way = down - off;
      if (way > most || way < .2) continue;
      this.gap = gap;
      this.off = off;
      this.down = down;
      this.along = 0;
      this.support = query.support;
      this.origin.set(query.at.x, query.at.y - query.support, query.at.z);
      this.rate = TOUCH / clamp(.35 + .085 * way + .1 * Math.max(0, gap.level), .42, .8);
      this.arc = clamp(.4 + .26 * way, .5, 1);
      this.speed = Math.max(speed, 2.6);
      this.time = -off / this.speed * this.rate;
      this.since = 0;
      this.gone = -1;
      this.stands = this.queued = false;
      this.held = true;
      this.active = true;
      this.layers.length = 0;
      this.layers.push({ name: "leap", time: 0, weight: 1 });
      this.body.take(query.body);
      return true;
    }
    return false;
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
    const { level } = this.gap!, t = this.time;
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
    if (this.time < TOUCH) {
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
  private letGo(moving: boolean) {
    const { yaw } = this.gap!, speed = moving ? this.speed : 0;
    this.lifted(this.over);
    this.stands = !moving;
    this.active = false;
    this.gone = 0;
    this.body.release({ x: Math.sin(yaw) * speed, y: 0, z: Math.cos(yaw) * speed });
  }
  /** The jump key was pressed again on the way: once. */
  takeQueued() {
    const { queued } = this;
    if (!this.active) this.queued = false;
    return queued && !this.active;
  }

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
    return out.set(0, (t < TOUCH ? flat + (high - flat) * this.arc : high) * this.scale, 0);
  }
  pelvis(soles: Vector3, out: Vector3) {
    if (this.active) this.lifted(out);
    else out.copy(this.over);
    return out.add(soles);
  }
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
