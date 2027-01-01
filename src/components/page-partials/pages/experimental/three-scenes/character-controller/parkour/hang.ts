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
export type HangClip = "jump" | "braced" | "free" | "left" | "right" | "hopLeft" | "hopRight" | "toFree" | "toBraced" | "up" | "drop" | "fly";
const dir = "/3d-models/animations-pack/Climb/";
export const HANG_CLIPS: Record<HangClip, string> = {
  jump: dir + "Idle To Braced Hang.fbx", braced: dir + "Hanging Rifle Idle.fbx", free: dir + "Hanging Idle.fbx",
  // The recording to the left has its hands askew. The one to the right is mirrored instead.
  left: dir + "Braced Hang Shimmy (1).fbx", right: dir + "Braced Hang Shimmy (1).fbx",
  hopLeft: dir + "Braced Hang Hop Left.fbx", hopRight: dir + "Braced Hang Hop Right.fbx",
  toFree: dir + "Braced To Free Hang.fbx", toBraced: dir + "Free Hang To Braced.fbx",
  up: dir + "Braced Hang To Crouch.fbx", drop: dir + "Braced Hang Drop.fbx",
  // The legs on the way over a gap. The arms go up as in the jump on the spot.
  fly: "/3d-models/animations-pack/Jump/Running Jump.fbx",
};
export const MIRRORED: HangClip[] = ["left"];

/** Clip seconds at which both hands hold the edge: the wrists there are the wrists on the edge. */
const HELD: Record<HangClip, readonly [number, number]> = {
  jump: [1.2, 1.2], braced: [0, 0], free: [0, 0], left: [0, 0], right: [0, 0], hopLeft: [0, 0], hopRight: [0, 0],
  toFree: [0, .93], toBraced: [0, 1.13], up: [0, 0], drop: [0, 0], fly: [0, 0],
};
const RATE: Record<HangClip, number> = {
  jump: 1.2, braced: 1, free: 1, left: 1.45, right: 1.45, hopLeft: 1.15, hopRight: 1.25, toFree: 1.2, toBraced: 1.2, up: 1, drop: 1.15, fly: 1,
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
/** Let go on purpose, to catch a hold farther down. */
const FAR_BELOW = { low: -2.7, high: -.3, want: -1.5 };
const ASIDE = [0, .15, .3, .45, .6, .75, .9, 1.05, 1.2, 1.35, 1.5], LEANING = [.45, .6, .3, .75, .9, 1.05, 1.2, 1.35, 1.5, .15, 0];
const DROP_AT = .5, UP_END = 1.1;
/** The recording ends with the soles this far over the top, in actor metres. */
const SUNK = .085;
/** World metres of the pilot, for whom the reaches below are measured, per actor metre. */
const PILOT = .95;
/** Edges within reach above the soles: from the ground, as high as a plain jump brings the hands, and in the air. */
const REACH = { low: 1.42, high: 3.75, want: 2.2 }, CATCH = { low: 1.1, high: 2.4, want: 1.9 };
/** Edges over a gap. It is an honest jump, as low and straight as will do: at most `jump` metres up (`run` more for every m/s), forward no faster than the run or `pace`, and down with gravity.
 * Whatever edge is within the hands' reach on that way is caught, `ideal` over the soles or at arm's length `most`. The rest is missed.
 * `gather`: seconds the recording starts with on the run. An edge no farther than `sight` past that is stretched for all the same. */
const OVER = { low: 1.02, jump: .72, run: .05, least: .2, pace: 4.4, ideal: 1.95, most: 2.2, deep: .45, gather: .38, stride: [.05, .46], sight: .9, above: .5 };
/** On rock the hold is rarely straight ahead: look this far to the sides too. */
const NEARBY = [0, .25, -.25, .5, -.5, .75, -.75];
/** Centres of the next hold after a leap, nearest to the recorded one first. */
const LEAPS = [1.4, 1.5, 1.3, 1.6, 1.2, 1.7, 1.1, 1.8, 1, 1.9, 2, .9, 2.1];
/** Hand over hand to another hold: seconds, cycles of the legs, and when each hand is on its way (shares of the move).
 * At least one hand is on the edge all the time. `reach`: how far the next hold may be, in actor metres.
 * The body goes up before the second hand lets go and down after that, or the arms would be too short.
 * The feet stand on the wall meanwhile: the legs stretch (`legs`: from, straight, still straight, bent again; `straight`: that pose in the
 * recording of the jump) and push the body up, then they are drawn after it. Down, they feel for the wall first. `sway`: the body gives a little at the end. */
const STEP = { seconds: .85, cycles: 1, first: [.02, .34], second: [.46, .8], hips: [.14, .94], lift: .06, off: .07, reach: .9,
  up: { hips: [.08, .64], legs: [.08, .56, .62, .96] }, down: { hips: [.3, .92], legs: [.04, .34, .4, .94] }, straight: .56, sway: .06 } as const;
/** The same round a corner. `past`: the next hold from the corner. The body rolls round the corner as close as it hangs on the wall.
 * The leading hand takes the other face `over` past the corner, the other one waits `near` it. */
const CORNER = { seconds: 2.4, cycles: 2, past: .44, over: .26, near: .14, lift: .05, hips: [.03, .97],
  reach: [.03, .24], close: [.24, .4], on: [.5, .66], follow: [.7, .93], inner: { first: [.06, .42], second: [.52, .9] } } as const;
/** From hold to hold through the air: seconds, and more for every metre. */
const FLY = { least: .22, more: .22 };
/** A key pressed during a move is kept this long, and the way along the edge hurries to it. */
const KEEP = 1.1, HURRY = 1.6;
/** The pelvis over the floor at the least, in actor metres. */
const SEAT = .68;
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
  /** The leap goes over a gap: seconds in the air, speed upwards and gravity. */
  private flight = 0;
  private rise = 0;
  private pull = 0;
  /** Hand over hand to the next hold: past an outer corner, an inner one, or up and down the same wall. */
  private over?: "outer" | "inner" | "wall";
  /** Share of that move. */
  private share = 0;
  /** The legs stretched on the wall, over the other clips. */
  private stretch?: Recorded<HangClip>["layers"][number];
  /** The hand that went last goes second. */
  private turn = 1;
  private get gathered() { return this.air ? JUMP.air : this.flight && this.moving ? OVER.gather : JUMP.from; }
  private moving = false;
  /** The hold to go for after pulling up. */
  private higher?: Ledge;
  private inside = 0;
  /** Ground under the body: the capsule stays above it. */
  private floor = -Infinity;
  /** What a change of clip would jump by, wound down over the next moments. */
  private readonly slack = { hips: new Vector3(), left: new Vector3(), right: new Vector3() };
  /** The pelvis over the soles at the moment of letting go. */
  private readonly rest = new Vector3();
  /** How the legs hang: on the wall or free. */
  private legs: "braced" | "free" = "braced";
  private was?: Vector3[];
  private held = { up: true, jump: true, down: true };
  private wanted = { up: false, jump: false, side: 0, left: 0 };
  /** The key down was pressed anew: held, it leads from hold to hold and does not let go of the last one. */
  private released = 0;

  private get size() { return this.scale / PILOT; }

  /** The jump key at a wall, or in the air within reach of an edge. `gap`: only an edge on the far side of one. */
  begin(query: ObstacleQuery, { yaw, speed, air, gap = false }: { yaw: number; speed: number; air: boolean; gap?: boolean }) {
    if (this.active || !this.motions || !this.scale) return false;
    const feet = query.at.y - query.support, reach = air ? CATCH : REACH, { size } = this;
    let ledge: Ledge | undefined;
    if (!gap) for (const aside of NEARBY) {
      ledge = findLedge(query, { x: query.at.x + Math.cos(yaw) * aside * size, z: query.at.z - Math.sin(yaw) * aside * size, yaw,
        reach: (air ? 1 : 1.1) * size + (air ? 0 : speed * .16),
        low: feet + reach.low * size, high: feet + reach.high * size, want: feet + reach.want * size, size });
      if (ledge) break;
    }
    const over = gap ? this.beyond(query, yaw, speed) : undefined;
    ledge ??= over;
    if (!ledge || (!air && !this.open(query, ledge.point.y))) return false;
    this.query = { ...query };
    this.ledge = ledge;
    this.active = true;
    this.age = this.since = 0;
    this.gone = -1;
    this.stands = false;
    this.next = this.was = undefined;
    this.over = undefined;
    this.released = 0;
    this.legs = "braced";
    this.air = air;
    this.clip = "jump";
    this.flight = 0;
    if (over) {
      const throws = this.thrown(query, ledge, speed)!;
      this.flight = throws.time;
      this.rise = throws.rise;
      this.pull = throws.gravity;
      this.moving = speed > 1.5;
    }
    this.time = this.gathered;
    this.layers.length = 0;
    this.layers.push({ name: "jump", time: this.time, weight: 1 });
    if (over) this.layers.push({ name: "jump", time: this.time, weight: 0, legs: "fly", legsAt: 0 }, { name: "jump", time: this.time, weight: 0 });
    for (const point of POINTS) this.slack[point].setScalar(0);
    // From where the body is to where the recording has it.
    this.start.set(query.at.x, feet, query.at.z);
    this.from.copy(this.start).y += this.motions.jump.hips(air ? JUMP.from : this.gathered, b).y * this.scale;
    this.higher = undefined;
    this.reach = air ? this.hurry() : over ? (JUMP.hold - JUMP.leave) / this.flight : this.spring();
    // The keys that led here do not lead on.
    this.held = { up: true, jump: true, down: true };
    this.wanted.left = 0;
    this.measureFloor();
    this.body.take(query.body);
    this.onChange?.(true);
    return true;
  }

  /** Share of the way through the air. */
  private get flown() { return MathUtils.clamp((this.time - JUMP.leave) / (JUMP.hold - JUMP.leave), 0, 1); }

  /** The jump that brings the hands to an edge over there, if there is one. */
  private thrown({ physics: { world }, body, at, support }: ObstacleQuery, { point }: Ledge, speed: number) {
    const { size } = this, gravity = Math.abs(world.gravity.y) * body.gravityScale(), over = point.y - (at.y - support);
    const way = Math.max(0, Math.hypot(point.x - at.x, point.z - at.z) - .35 * size), soonest = Math.max(.2, way / Math.max(OVER.pace * size, speed));
    for (const hands of [OVER.ideal, (OVER.ideal + OVER.most) / 2, OVER.most]) {
      const height = over - hands * size, least = Math.sqrt(2 * gravity * Math.max(OVER.least * size, height));
      const rise = Math.max(least, height / soonest + gravity * soonest / 2);
      if (rise * rise > 2 * gravity * (OVER.jump + OVER.run * speed) * size) continue;
      // Soles that high for the last time: at the wall, or a moment later after a lower jump.
      return { time: (rise + Math.sqrt(Math.max(0, rise * rise - 2 * gravity * height))) / gravity, rise, gravity };
    }
  }
  /** In the air, with an edge at the finger tips. */
  catches(query: ObstacleQuery, yaw: number) {
    const { size } = this, feet = query.at.y - query.support;
    return !this.active && !!this.motions && !!findLedge(query, { x: query.at.x, z: query.at.z, yaw, reach: .75 * size,
      low: feet + CATCH.low * size, high: feet + OVER.most * size, want: feet + CATCH.want * size, size });
  }
  /** An edge over there that a jump from here nearly reaches. */
  sight(query: ObstacleQuery, { yaw, speed }: { yaw: number; speed: number }) {
    if (this.active || !this.motions || !this.scale) return;
    return this.edgeAhead(query, yaw, speed, 0, OVER.sight, OVER.above);
  }
  private edgeAhead(query: ObstacleQuery, yaw: number, speed: number, aside: number, farther = 0, higher = 0) {
    const { size } = this, { at } = query, feet = at.y - query.support, gravity = Math.abs(query.physics.world.gravity.y) * query.body.gravityScale();
    const jump = OVER.jump + OVER.run * speed, seconds = Math.sqrt(8 * jump * size / gravity) + .1, reach = Math.max(OVER.pace * size, speed) * seconds + (.5 + farther) * size;
    return findLedge(query, { x: at.x + Math.cos(yaw) * aside * size, z: at.z - Math.sin(yaw) * aside * size, yaw, reach,
      low: feet + OVER.low * size, high: feet + (jump + OVER.most + higher) * size, want: feet + OVER.ideal * size, size });
  }

  /** An edge on the far side of a gap, too high to step on and too far to reach from here. */
  private beyond(query: ObstacleQuery, yaw: number, speed: number) {
    const { physics: { world, rapier }, filter, body, at, support } = query, { size } = this, feet = at.y - support;
    for (const aside of NEARBY.slice(0, 3)) {
      const ledge = this.edgeAhead(query, yaw, speed, aside);
      if (!ledge || !this.thrown(query, ledge, speed)) continue;
      const dx = ledge.point.x - at.x, dz = ledge.point.z - at.z, way = Math.hypot(dx, dz), dir = { x: dx / way, y: 0, z: dz / way };
      const ray = (along: number, height: number, to: typeof dir, far: number) => world.castRay(
        new rapier.Ray({ x: at.x + dir.x * along, y: feet + height, z: at.z + dir.z * along }, to), far, true, undefined, filter, undefined, body);
      // Nothing to run into, and no floor to simply walk up on.
      if ([.3, 1, 1.6].some(height => ray(0, height * size, dir, way - .4))) continue;
      const gap = [.35, .5, .65, .8].filter(share => !ray(way * share, .3, { x: 0, y: -1, z: 0 }, .3 + OVER.deep));
      if (gap.length > 1) return ledge;
    }
  }

  /** Nothing over the head on the way up. */
  private open({ physics: { world, rapier }, filter, body, at }: ObstacleQuery, top: number) {
    return !world.castRay(new rapier.Ray({ x: at.x, y: at.y, z: at.z }, { x: 0, y: 1, z: 0 }), Math.max(0, top - at.y), true, undefined, filter, undefined, body);
  }

  /** A joint of a clip at the edge, in world metres. */
  private place(point: Point, clip: HangClip, time: number, out: Vector3): Vector3 {
    if (this.over && this.next && this.clip === clip) return this.handOver(point, clip, time, out);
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
  /** Up or down the wall: the way the body and the legs go. */
  private get climbs() {
    if (this.over !== "wall" || !this.next) return;
    const by = (this.next.point.y - this.ledge!.point.y) / this.size;
    return by > .15 ? STEP.up : by < -.15 ? STEP.down : undefined;
  }
  /** From this hold to the next one, hand over hand. */
  private handOver(point: Point, clip: HangClip, time: number, out: Vector3) {
    const { ledge, next, over, share, size, climbs } = this;
    this.over = undefined;
    this.next = undefined;
    this.place(point, clip, 0, out);
    this.ledge = next;
    const to = this.place(point, clip, 0, new Vector3());
    this.ledge = ledge;
    this.next = next;
    this.over = over;
    const first = (point === "left") === (clip === "left"), part = ([from, until]: readonly [number, number]) => smoothstep(share, from, until);
    if (over === "outer") {
      this.round(point, first, part, out, to);
    } else {
      const { first: one, second: two } = over === "inner" ? CORNER.inner : STEP, k = part(point === "hips" ? climbs?.hips ?? STEP.hips : first ? one : two), off = Math.sin(Math.PI * k) * size;
      out.lerp(to, k);
      const x = -Math.sin(ledge!.yaw) - Math.sin(next!.yaw), z = -Math.cos(ledge!.yaw) - Math.cos(next!.yaw), far = Math.hypot(x, z) || 1;
      const by = off * (point === "hips" ? .03 : STEP.off);
      out.x += x / far * by;
      out.z += z / far * by;
      if (point !== "hips") out.y += off * STEP.lift;
      else if (climbs) out.y += Math.sin(Math.PI * smoothstep(share, .5, 1)) * STEP.sway * size * (climbs === STEP.up ? 1 : -1);
    }
    if (point === "hips") out.y += (this.motions![clip].hips(time, b).y - this.motions![clip].hips(0, c).y) * this.scale;
    return out;
  }
  /** `out` on this face and `to` on the other one, seen from the corner between them. */
  private cornerAt(out: Vector3, to: Vector3) {
    const one = this.ledge!, two = this.next!, sin = Math.sin(two.yaw - one.yaw), side = sin < 0 ? 1 : -1;
    // Along the first face to where it meets the second.
    const dx = two.point.x - one.point.x, dz = two.point.z - one.point.z;
    const far = (dx * Math.sin(two.yaw) + dz * Math.cos(two.yaw)) / (Math.cos(one.yaw) * Math.sin(two.yaw) - Math.sin(one.yaw) * Math.cos(two.yaw));
    const x = one.point.x + Math.cos(one.yaw) * far, z = one.point.z - Math.sin(one.yaw) * far;
    const seen = (p: Vector3, yaw: number) => ({ along: ((p.x - x) * Math.cos(yaw) - (p.z - z) * Math.sin(yaw)) * side, out: -(p.x - x) * Math.sin(yaw) - (p.z - z) * Math.cos(yaw) });
    return { x, z, side, from: seen(out, one.yaw), to: seen(to, two.yaw) };
  }
  private round(point: Point, first: boolean, part: (span: readonly [number, number]) => number, out: Vector3, to: Vector3) {
    const { ledge: one, next: two, size } = this, { x, z, side, from, to: end } = this.cornerAt(out, to), y0 = out.y;
    const on = (yaw: number, along: number, off: number, v: Vector3) => v.set(x + Math.cos(yaw) * along * side - Math.sin(yaw) * off, 0, z - Math.sin(yaw) * along * side - Math.cos(yaw) * off);
    if (point === "hips") {
      const { arc, turned, gone } = this.rolled(from, end, part(CORNER.hips)), off = lerp(from.out, end.out, turned);
      if (gone < 0) on(one!.yaw, gone, off, out);
      else if (turned < 1) on(one!.yaw + this.bend * turned, 0, off, out);
      else on(two!.yaw, gone - arc, off, out);
      out.y = lerp(y0, to.y, turned);
      return;
    }
    const close = on(one!.yaw, -CORNER.near * size, from.out, new Vector3()), over = on(two!.yaw, CORNER.over * size, end.out, new Vector3());
    // The way round the corner goes outside of it.
    const swing = (v: Vector3, w: Vector3, k: number) => {
      const off = .3 * size, cx = x - (Math.sin(one!.yaw) + Math.sin(two!.yaw)) * off, cz = z - (Math.cos(one!.yaw) + Math.cos(two!.yaw)) * off, q = 1 - k;
      out.x = q * q * v.x + 2 * q * k * cx + k * k * w.x;
      out.z = q * q * v.z + 2 * q * k * cz + k * k * w.z;
    };
    const start = a.copy(out), lift = (k: number) => Math.sin(Math.PI * k) * CORNER.lift * size;
    if (first) {
      const k = part(CORNER.reach), on = part(CORNER.on);
      if (k < 1) swing(start, over, k);
      else { out.x = lerp(over.x, to.x, on); out.z = lerp(over.z, to.z, on); }
      out.y = lerp(y0, to.y, k) + lift(k) + lift(on);
    } else {
      const k = part(CORNER.close), on = part(CORNER.follow);
      if (from.along > -CORNER.near * size) close.copy(start);
      if (on) swing(close, to, on);
      else { out.x = lerp(start.x, close.x, k); out.z = lerp(start.z, close.z, k); }
      out.y = lerp(y0, to.y, on) + lift(k) + lift(on);
    }
  }
  /** The angle between the two faces. */
  private get bend() {
    const by = this.next!.yaw - this.ledge!.yaw;
    return Math.atan2(Math.sin(by), Math.cos(by));
  }
  /** How far the pelvis is round the corner: `gone` metres from where it starts to turn. */
  private rolled(from: { along: number; out: number }, end: { along: number; out: number }, k: number) {
    const arc = Math.abs(this.bend) * (from.out + end.out) / 2, before = Math.max(0, -from.along);
    const gone = lerp(-before, arc + Math.max(0, end.along), k);
    return { arc, gone, turned: MathUtils.clamp(gone / arc, 0, 1) };
  }
  /** Facing the wall, or on the way round a corner. */
  private get heading() {
    const { ledge, next, over, clip, share } = this;
    if (!over || !next) return ledge!.yaw;
    if (over !== "outer") return ledge!.yaw + this.bend * smoothstep(share, .12, .9);
    this.over = this.next = undefined;
    const from = this.place("hips", clip, 0, new Vector3());
    this.ledge = next;
    const to = this.place("hips", clip, 0, new Vector3());
    this.ledge = ledge;
    this.next = next;
    this.over = over;
    const way = this.cornerAt(from, to);
    return ledge!.yaw + this.bend * this.rolled(way.from, way.to, smoothstep(share, ...CORNER.hips)).turned;
  }
  /** The hold round the corner at this end of the edge. */
  private around(side: number) {
    const { point, yaw } = this.ledge!, query = this.query!, { size } = this, { physics: { world, rapier }, filter, body } = query;
    const ahead = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) }, aside = { x: Math.cos(yaw) * side, y: 0, z: -Math.sin(yaw) * side };
    const spot = (along: number, into: number, down = 0) => ({ x: point.x + aside.x * along + ahead.x * into, y: point.y - down, z: point.z + aside.z * along + ahead.z * into });
    const ray = (from: { x: number; y: number; z: number }, to: typeof ahead, far: number) =>
      world.castRay(new rapier.Ray(from, to), far, true, undefined, filter, undefined, body)?.timeOfImpact;
    const look = (from: { x: number; z: number }, turn: number) => findLedge(query, { x: from.x, z: from.z, yaw: yaw + turn * Math.PI / 2, reach: 1.1 * size,
      low: point.y - .3, high: point.y + .3, want: point.y, size: this.size });
    const wall = ray(spot(0, -.36 * size, .3), aside, .9 * size);
    if (wall !== undefined) {
      const next = look(spot(Math.max(0, wall - .6 * size), -CORNER.past * size), side);
      return next && { next, over: "inner" as const };
    }
    let end = 0;
    while (end < .8 * size && ray(spot(end, -.3, .08), ahead, .5) !== undefined) end += .04;
    if (end >= .8 * size) return;
    const next = look(spot(end + .45 * size, CORNER.past * size), -side);
    return next && { next, over: "outer" as const };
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
      if (this.flight) {
        const { gathered, flight } = this;
        this.place("hips", "jump", gathered, c);
        const off = this.moving ? gathered : leave, up = this.flown;
        const flat = 1 - MathUtils.clamp((t - off) / (hold - off), 0, 1);
        out.x += (this.from.x - c.x) * flat;
        out.z += (this.from.z - c.z) * flat;
        if (t < leave) out.y += this.from.y - c.y;
        else {
          // Up and down like any thrown body, and the hands take the last of it.
          const base = this.from.y - c.y, air = up * flight, fly = (at: number) => this.rise * at - this.pull * at * at / 2;
          const to = this.place("hips", "jump", hold, b).y, off = this.place("hips", "jump", leave, c).y + base;
          out.y = off + fly(air) + (to - off - fly(flight)) * smoothstep(up, .6, 1);
        }
        return out;
      }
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
    let y = Math.max((this.next && this.clip !== "up" ? lerp(ledge!.point.y, this.next.point.y, this.over ? smoothstep(this.share, ...(this.climbs?.hips ?? STEP.hips as readonly [number, number])) : smoothstep(t, .3, .7)) : ledge!.point.y) - SOLES * s, this.floor);
    if (this.clip === "jump") y = lerp(this.start.y, y, smoothstep(t, this.air ? JUMP.air : JUMP.leave, JUMP.hold));
    if (this.clip === "up" && !this.higher) y = lerp(y, ledge!.point.y, smoothstep(t, .35, 1));
    return out.set(hips.x, y, hips.z);
  }

  /** Clip seconds per second while the body flies from here to the edge. */
  private hurry() {
    const way = this.place("hips", "jump", JUMP.air, c).distanceTo(this.from);
    return (JUMP.hold - JUMP.air) / (.16 + .17 * way);
  }
  /** The same from the ground. The higher the edge, the longer the body flies. */
  private spring() {
    const rise = this.place("hips", "jump", JUMP.hold, c).y - this.from.y;
    return Math.min(RATE.jump, (JUMP.hold - JUMP.leave) / (.02 + .17 * Math.max(0, rise)));
  }
  /** Near enough to keep one hand on the edge while the other one goes there. */
  private close({ point }: Ledge) {
    const { point: from } = this.ledge!, { scale } = this;
    return point.distanceTo(from) < STEP.reach * scale;
  }
  /** Hand over hand to a hold above or below. One too far for that is leapt to. */
  private climb(ledge: Ledge) {
    if (!this.close(ledge)) return this.leap(ledge);
    const { point, yaw } = this.ledge!, aside = (ledge.point.x - point.x) * Math.cos(yaw) - (ledge.point.z - point.z) * Math.sin(yaw);
    this.turn = Math.abs(aside) > .12 ? Math.sign(aside) : -this.turn;
    this.play(this.turn > 0 ? "left" : "right", ledge, "wall");
    return true;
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
    this.flight = 0;
    this.air = true;
    this.time = JUMP.air;
    this.reach = (JUMP.hold - JUMP.air) / (FLY.least + FLY.more * this.place("hips", "jump", JUMP.air, c).distanceTo(this.from));
    this.measureFloor();
    return true;
  }

  private play(clip: HangClip, next?: Ledge, over?: Hang["over"]) {
    const was = this.was ?? this.points();
    this.was = undefined;
    this.clip = clip;
    this.flight = 0;
    this.time = this.since = 0;
    this.next = next;
    this.over = over;
    this.share = 0;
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
    this.next = this.over = undefined;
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
      const far = wanted.jump, lower = this.vertical(far ? FAR_BELOW : BELOW, side) ?? (far ? this.vertical(BELOW, side) : undefined);
      const anew = this.released > 0 || far;
      this.released = 0;
      if (lower) return far ? this.leap(lower) : this.climb(lower);
      return anew && start("drop");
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
      if (higher && !wanted.jump && this.close(higher)) return this.climb(higher);
      if (higher) {
        this.higher = higher;
        this.inside = .19 * s;
        return start("up");
      }
    }
    if (side) {
      for (const way of [.59, .4, .25]) {
        const next = this.beside(side, way * s, .22);
        if (next) return start(side > 0 ? "left" : "right", next);
      }
      const turn = this.around(side);
      if (turn) {
        this.play(side > 0 ? "left" : "right", turn.next, turn.over);
        return true;
      }
    }
    return false;
  }

  private listen({ side, up, jump, down }: HangInput, dt: number) {
    const { held, wanted } = this;
    wanted.left -= dt;
    if ((up && !held.up) || (jump && !held.jump)) Object.assign(wanted, { up: up && !held.up, jump: jump && !held.jump, side, left: KEEP });
    held.up = up;
    held.jump = jump;
    this.released = down && !held.down ? KEEP : this.released - dt;
    held.down = down;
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
    if (clip === "jump" && this.time < JUMP.hold && (this.air || this.time >= JUMP.leave)) step = dt * this.reach;
    if (this.over) {
      const { seconds, cycles } = this.over === "wall" ? STEP : CORNER;
      this.share = Math.min(1, this.share + dt / seconds);
      this.time = this.share < 1 ? this.share * cycles % 1 * duration : duration;
    } else this.time += step * (this.wanted.left > 0 && (clip === "left" || clip === "right") ? HURRY : 1);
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
    return this.heading;
  }

  private letGo(velocity: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 }) {
    // From here the picture stays with the body.
    this.at("hips", this.rest);
    this.rest.sub(this.soles(this.rest, root));
    this.body.release(velocity);
    this.active = false;
    this.gone = 0;
    this.onChange?.(false);
  }

  private get fade() { return this.stands ? STAND : FADE_OUT; }
  /** Share of the walking speed: the feet have to be under the body first. */
  get pace() { return this.stands && this.gone >= 0 ? smoothstep(this.gone, .32, STAND) : 1; }
  /** Under a low edge the legs are drawn up. */
  ground() {
    if (this.floor === -Infinity || this.stands || (!this.active && this.gone < 0)) return;
    return { floor: this.floor, hold: this.active && this.clip === "jump" ? smoothstep(this.time, this.air ? JUMP.air : JUMP.leave, JUMP.hold) : 1 };
  }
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
    else out.copy(this.rest);
    out.add(soles);
    // Close to the floor the arms bend too, or there is no room for the knees.
    const ground = this.active ? this.ground() : undefined, low = ground ? ground.floor + SEAT * this.scale - out.y : 0;
    if (low > 0) out.y += low * ground!.hold;
    return out;
  }
  hand(side: "left" | "right", out: Vector3) {
    if (!this.active) return 0;
    this.at(side, out);
    const t = this.time;
    // Until then the arms are the recorded ones, in the air too. Drawn to the edge from afar they twist.
    if (this.clip === "jump") return smoothstep(t, JUMP.hold - .1, JUMP.hold);
    if (this.clip === "up") return 1 - smoothstep(t, .72, .95);
    if (this.clip === "drop") return 1 - smoothstep(t, .3, DROP_AT);
    return 1;
  }
  show(dt: number) {
    if (this.stretch) {
      this.layers.splice(this.layers.indexOf(this.stretch), 1);
      this.stretch = undefined;
    }
    this.blend(dt);
    const { climbs, share } = this;
    if (!this.active || !climbs) return;
    const [from, straight, still, bent] = climbs.legs;
    this.stretch = { name: "jump", time: STEP.straight, weight: smoothstep(share, from, straight) * (1 - smoothstep(share, still, bent)) };
    this.layers.push(this.stretch);
  }
  /** The clips under way. */
  private blend(dt: number) {
    if (this.gone >= 0) {
      this.gone += dt;
      if (this.gone > this.fade) this.gone = -1;
    }
    const last = this.layers.length - 1;
    if (this.active && this.flight && last === 2) {
      const [off, fly, on] = this.layers, k = this.flown;
      off.time = fly.time = on.time = this.time;
      fly.legsAt = lerp(OVER.stride[0], OVER.stride[1], k);
      fly.weight = smoothstep(k, 0, .14);
      on.weight = smoothstep(k, .62, 1);
      if (k === 1) this.layers.splice(0, 2);
      return;
    }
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
    this.next = this.over = undefined;
  }
}
