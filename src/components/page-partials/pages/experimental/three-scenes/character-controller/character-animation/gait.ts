import { MathUtils, Vector3 } from "three";
import type { Motion, Recorded } from "../parkour/recorded";

/**
 * Setting off, stopping and turning back, from recordings. The body goes as far as
 * the recorded pelvis does, so a standing foot stays where it is. Which recording
 * plays and from which moment is decided by the feet: the frame nearest to the
 * pose and the speed they have now. Between these moves the looped walk and run play.
 */
const pack = (file: string) => `/3d-models/animations-pack/Locomotion Pack/${file}.fbx`;
type Take = {
  url: string;
  /** Seconds of the recording: where it may be entered, and where locomotion takes over. */
  from: [number, number]; exit: number; rate: number;
  mirrored?: boolean;
};
const STOP: Take = { url: pack("Stop Walking (1)"), from: [.5, 1.15], exit: 1.95, rate: 1.45 };
const RUN_STOP: Take = { url: pack("Running To Stop"), from: [.25, .8], exit: 1.4, rate: 1.3 };
const TURN: Take = { url: pack("Running Turn 180"), from: [.03, .16], exit: .64, rate: 1 };
const WALK_TURN: Take = { url: pack("Walking Turn 180"), from: [.03, .2], exit: .97, rate: 1.15 };
/** Left and right: the mirrored take leads with the other foot, or turns the other way. */
const TAKES = {
  start: { url: pack("Start Walking"), from: [.7, .7], exit: 1.32, rate: 1.4 },
  stop: STOP, stopLeft: { ...STOP, mirrored: true },
  runStop: RUN_STOP, runStopLeft: { ...RUN_STOP, mirrored: true },
  turn: TURN, turnLeft: { ...TURN, mirrored: true },
  walkTurn: WALK_TURN, walkTurnLeft: { ...WALK_TURN, mirrored: true },
  // Both hands on a weapon, the left side ahead.
  armedStart: { url: pack("Shooter Pack/start walking"), from: [.3, .3], exit: 1.2, rate: 1.7 },
  armedStop: { url: pack("Shooter Pack/stop walking"), from: [.35, 1.35], exit: 2, rate: 1.5 },
} satisfies Record<string, Take>;
export type GaitClip = keyof typeof TAKES;
export const GAIT_TAKES = {
  urls: Object.fromEntries(Object.entries(TAKES).map(([name, t]) => [name, t.url])) as Record<GaitClip, string>,
  mirrored: Object.entries(TAKES).filter(([, t]) => "mirrored" in t).map(([name]) => name),
  /** The body turns round in these. The controller gets the turn, the pose keeps facing ahead. */
  turning: ["turn", "turnLeft", "walkTurn", "walkTurnLeft"],
};

/** Metres per second: slower than this counts as standing, and faster than this as running. */
const STANDING = .45, WALKING = .85, RUNNING = 2.6;
/** Radians between the way the body goes and the way it should: a turn back. */
const BACK = 2.27;
/** The first step goes ahead. Further round the body turns as it always did. */
const ASIDE = .9;
/** Metres per second squared once the first step is done, on a walk and on a run. */
const PICK_UP = 5, SPRINT = 10;
const FADE_IN = .1, HAND_OVER = .2, STAND = .42;
/** A run sets off with the same step, faster. */
const HURRY = 1.5;

const { smoothstep, lerp, clamp } = MathUtils;
const v = new Vector3(), w = new Vector3();
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** The ankles as seen from the pelvis in the body's own frame, and their speed. Actor metres. */
export class Feet {
  readonly left = new Vector3();
  readonly right = new Vector3();
  readonly leftSpeed = new Vector3();
  readonly rightSpeed = new Vector3();
  private known = false;

  see(left: Vector3, right: Vector3, dt: number) {
    if (this.known && dt > 0) {
      this.leftSpeed.subVectors(left, this.left).divideScalar(dt);
      this.rightSpeed.subVectors(right, this.right).divideScalar(dt);
    }
    this.left.copy(left);
    this.right.copy(right);
    this.known = true;
  }
  forget() { this.known = false; }
}

const STEP = 1 / 30;
/** Of two moments that look alike the later one ends sooner. */
const SHORT = .06;
/** How much later a foot may be and still look the same: weighs its speed against its place. */
const LOOK = .1;
/** The moment of a recording whose feet are nearest to these. */
export function closest(motion: Motion, from: number, to: number, feet: Feet, rate = 1, extra?: (time: number) => number) {
  let best = { time: from, cost: Infinity };
  for (let time = from; time <= to + 1e-6; time += STEP / 2) {
    const next = Math.min(motion.duration, time + STEP), before = next - STEP;
    let cost = extra?.(time) ?? 0;
    for (const side of ["left", "right"] as const) {
      const track = side === "left" ? motion.leftFoot : motion.rightFoot;
      track(time, v).sub(motion.hips(time, w));
      cost += v.distanceToSquared(feet[side]);
      track(next, v).sub(motion.hips(next, w)).sub(track(before, w)).add(motion.hips(before, w)).multiplyScalar(rate / STEP);
      cost += v.distanceToSquared(side === "left" ? feet.leftSpeed : feet.rightSpeed) * LOOK * LOOK;
    }
    if (cost < best.cost) best = { time, cost };
  }
  return best;
}

export type GaitInput = {
  /** Where the body faces, and how it moves over the ground. */
  facing: number; velocity: { x: number; z: number };
  /** The way the player wants to go, and at what pace. */
  wanted: number | null; cruise: number; run: boolean;
  /** That way is where the body will face: not a step to the side or back. */
  ahead: boolean;
  /** On level ground, with nothing else going on. */
  free: boolean;
  /** Metres of floor ahead without a wall. */
  clear: (yaw: number, metres: number) => boolean;
};

export class Gait implements Recorded<GaitClip> {
  scale = 0;
  /** Set by the scene: no fight, no weapon with footwork of its own. */
  allowed = true;
  /** Both hands hold a gun. */
  armed = false;
  motions?: Record<GaitClip, Motion>;
  readonly layers: Recorded<GaitClip>["layers"] = [];
  readonly feet = new Feet();
  clip?: GaitClip;
  /** The controller may not go faster than this yet. */
  cap = Infinity;
  /** Goes up when locomotion takes over with its feet as they are now. */
  handoff = 0;
  private time = 0;
  private entry = 0;
  /** How much faster than the recording the body came in. */
  private haste = 1;
  private yaw = 0;
  private turned = 0;
  private share = 0;
  private fade = HAND_OVER;
  private leaving = false;
  private stands = false;
  private asked = 0;
  private pace = 0;
  /** Frames and seconds since the controller last led the way. A climb takes over without a word. */
  private unasked = { frames: 0, time: 0 };

  get active() { return !!this.clip && !this.leaving; }
  /** The feet are watched only while they are of use. */
  get alert() { return this.share > 0 || this.pace > STANDING; }

  /** Once per physics step. The velocity and the facing of a move that leads the body. */
  step(dt: number, input: GaitInput): { vx: number; vz: number; facing: number } | undefined {
    const { velocity, wanted, cruise, run, ahead } = input;
    this.unasked.frames = this.unasked.time = 0;
    const pace = this.pace = Math.hypot(velocity.x, velocity.z), course = Math.atan2(velocity.x, velocity.z);
    if (!this.motions || !this.scale || !this.allowed || !input.free) {
      this.cap = Infinity;
      if (this.active) this.leave(FADE_IN);
      return;
    }
    if (this.active) {
      const kind = this.kind;
      // Something stands in the way, or the player has changed their mind.
      const blocked = kind !== "start" && Math.abs(this.asked) > .8 && pace < .35 * Math.abs(this.asked);
      const other = kind === "start" ? wanted === null || !ahead
        : kind === "stop" ? wanted !== null : wanted !== null && Math.abs(wrap(wanted - this.yaw - this.turned)) > 1;
      if (blocked || other) this.leave(kind === "start" ? HAND_OVER : FADE_IN);
    }
    if (!this.active) {
      if (wanted !== null) {
        if (pace < STANDING) { if (ahead && Math.abs(wrap(wanted - input.facing)) < ASIDE) this.play([this.armed ? "armedStart" : "start"], wanted, 0); }
        else if (ahead && pace > WALKING && Math.abs(wrap(wanted - course)) > BACK && Math.abs(wrap(course - input.facing)) < .7) {
          const left = wrap(wanted - course) > 0;
          this.play([pace > RUNNING ? left ? "turnLeft" : "turn" : left ? "walkTurnLeft" : "walkTurn"], course, pace);
          this.turned = wrap(wanted - course);
        }
      } else if (pace > WALKING && Math.abs(wrap(course - input.facing)) < .7 && input.clear(course, pace > RUNNING ? 1.7 : .9)) {
        this.play(pace > RUNNING ? this.armed ? ["runStop"] : ["runStop", "runStopLeft"] : this.armed ? ["armedStop"] : ["stop", "stopLeft"], course, pace);
      }
    }
    const { clip } = this;
    if (!this.active || !clip) {
      // Weight takes time to get going, on a change from a walk to a run too.
      if (wanted === null) this.cap = Infinity;
      else if (this.cap === Infinity) { if (cruise - pace > .6) this.cap = pace; }
      if (this.cap < Infinity) {
        this.cap = Math.max(this.cap, Math.min(pace, cruise)) + (run ? SPRINT : PICK_UP) * dt;
        if (this.cap >= cruise) this.cap = Infinity;
      }
      return;
    }
    const motion = this.motions[clip], { exit, rate } = TAKES[clip], kind = this.kind;
    const fast = kind === "start" && run ? HURRY : 1, before = motion.hips(this.time, v).z;
    this.time += dt * rate * fast;
    const speed = (motion.hips(this.time, v).z - before) * this.scale / dt
      * lerp(this.haste, 1, smoothstep(this.time - this.entry, 0, .3));
    if (this.time >= exit) {
      this.stands = kind === "stop";
      this.leave(this.stands ? STAND : HAND_OVER, this.stands);
      if (!this.stands) this.cap = Math.max(pace, Math.abs(speed));
      return;
    }
    if (kind === "start") {
      this.cap = Math.max(.1, speed);
      return;
    }
    this.asked = speed;
    if (kind === "stop") return { vx: Math.sin(this.yaw) * speed, vz: Math.cos(this.yaw) * speed, facing: this.yaw };
    const turn = motion.yaw!, begun = turn(this.entry), part = (turn(this.time) - begun) / (turn(motion.duration) - begun);
    // The way back leads where the player wants to go, not exactly opposite.
    const way = speed < 0 ? this.yaw + this.turned : this.yaw;
    return { vx: Math.sin(way) * Math.abs(speed), vz: Math.cos(way) * Math.abs(speed), facing: this.yaw + this.turned * part };
  }

  private get kind() { return /start$/i.test(this.clip!) ? "start" : /stop/i.test(this.clip!) ? "stop" : "turn"; }

  private play(names: GaitClip[], yaw: number, pace: number) {
    let best: { name: GaitClip; time: number; cost: number } | undefined;
    const speedAt = (name: GaitClip, time: number) =>
      (this.motions![name].hips(time + STEP, v).z - this.motions![name].hips(time, w).z) / STEP * TAKES[name].rate * this.scale;
    for (const name of names) {
      const { from: [from, to], rate } = TAKES[name];
      const found = closest(this.motions![name], from, to, this.feet, rate, time => pace && .05 * Math.log(pace / Math.max(.2, speedAt(name, time))) ** 2 + SHORT * (to - time));
      if (!best || found.cost < best.cost) best = { name, ...found };
    }
    const { name, time } = best!;
    this.haste = pace ? clamp(pace / Math.max(.2, speedAt(name, time)), .7, 1.7) : 1;
    this.clip = name;
    this.time = this.entry = time;
    this.yaw = yaw;
    this.asked = 0;
    this.leaving = this.stands = false;
    if (!this.share) this.layers.length = 0;
    this.layers.push({ name, time, weight: this.layers.length ? 0 : 1 });
    if (this.layers.length > 2) this.layers.shift();
  }

  private leave(fade: number, stands = false) {
    this.leaving = true;
    this.stands = stands;
    this.fade = fade;
    if (!stands) this.handoff++;
  }

  weight() { return smoothstep(this.share, 0, 1); }
  pelvis(soles: Vector3, out: Vector3) {
    let height = 0, sway = 0;
    for (const { name, time, weight } of this.layers) {
      this.motions![name].hips(time, v);
      height = lerp(height, v.y, weight);
      sway = lerp(sway, v.x - this.motions![name].middle!, weight);
    }
    // The body itself goes straight. The pelvis moves over the foot that carries it.
    return out.set(soles.x + Math.cos(this.yaw) * sway * this.scale, soles.y + height * this.scale, soles.z - Math.sin(this.yaw) * sway * this.scale);
  }
  hand() { return 0; }
  /** The runner in the recording ends with both hands out in front. Ours lets them hang. */
  arms() { return this.clip?.startsWith("runStop") ? 1 - smoothstep(this.time, .65, 1.05) : 1; }
  /** After a stop the feet step under the body one after the other. */
  foothold(side: "left" | "right") {
    if (!this.stands || !this.leaving) return;
    const done = 1 - this.share;
    return 1 - (side === "right" ? smoothstep(done, 0, .5) : smoothstep(done, .5, 1));
  }
  /** Share of a looped step whose feet are nearest to these. */
  match(loop: Motion, rate: number) { return closest(loop, 0, loop.duration, this.feet, rate).time / loop.duration; }
  /** The feet in the finished pose of this frame. */
  feel(left: Vector3, right: Vector3, dt: number) { this.feet.see(left, right, dt); }

  show(dt: number) {
    if (!this.clip) return;
    this.unasked.frames++;
    this.unasked.time += dt;
    if (this.active && this.unasked.frames > 1 && this.unasked.time > .05) this.leave(FADE_IN);
    // Walking on ends the shuffle on the spot.
    if (this.stands && this.pace > STANDING) { this.stands = false; this.fade = HAND_OVER; }
    this.share = clamp(this.share + dt / (this.leaving ? -this.fade : FADE_IN), 0, 1);
    if (this.leaving && !this.share) {
      this.clip = undefined;
      this.stands = false;
      this.layers.length = 0;
      return;
    }
    const last = this.layers.length - 1;
    this.layers.forEach((layer, i) => {
      const { duration } = this.motions![layer.name];
      if (i === last && !this.leaving) layer.time = this.time;
      else if (!this.stands) layer.time = Math.min(duration - .001, layer.time + dt * TAKES[layer.name].rate);
      if (i === last && i) layer.weight = Math.min(1, layer.weight + dt / FADE_IN);
    });
    if (last > 0 && this.layers[last].weight >= 1) this.layers.splice(0, last);
  }
  cancel() {
    this.clip = undefined;
    this.share = 0;
    this.cap = Infinity;
    this.leaving = this.stands = false;
    this.layers.length = 0;
    this.feet.forget();
  }
}
