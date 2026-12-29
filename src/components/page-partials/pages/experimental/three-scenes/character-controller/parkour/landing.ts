import { MathUtils, Vector3 } from "three";
import type { ObstacleQuery } from "./obstacle";
import type { Motion, Recorded } from "./recorded";

/** Coming down from a height: the fall itself, then a roll on the move or a heavy landing on the spot. */
export type LandingClip = "fall" | "roll" | "hard";
export const LANDING_CLIPS: Record<LandingClip, string> = {
  fall: "/3d-models/animations-pack/Fall/Falling Idle.fbx",
  roll: "/3d-models/animations-pack/Climb/Falling To Roll.fbx",
  hard: "/3d-models/animations-pack/Climb/Hard Landing.fbx",
};
/** Metres down from the highest point. A plain jump of the hero is below both. */
const FALLING = 2.3, HEAVY = 2.6;
/** Touchdown, where the player may walk away and where the recording ends. */
const ROLL = { from: .1, exit: 1.22, rate: 1.25 }, HARD = { from: .1, free: 1.2, exit: 1.6, rate: 1.35 };
const FADE_IN = .09, FADE_OUT = .3, FALL_IN = .3;
const { smoothstep } = MathUtils;
const v = new Vector3(), w = new Vector3();

export class Landing implements Recorded<LandingClip> {
  scale = 0;
  motions?: Record<LandingClip, Motion>;
  readonly layers: Recorded<LandingClip>["layers"] = [];
  /** A strike from above has its own landing. */
  blocked?: () => boolean;
  clip?: LandingClip;
  private time = 0;
  private yaw = 0;
  private share = 0;
  private leaving = false;
  private top = -Infinity;

  /** Every physics step, on the ground or not. `moving`: the way the player goes. */
  watch(query: ObstacleQuery, grounded: boolean, moving: number | null, facing: number) {
    const { y } = query.at;
    if (!this.motions || !this.scale || this.blocked?.()) {
      this.top = y;
      if (this.clip === "fall") this.leaving = true;
      return;
    }
    if (!grounded) {
      this.top = Math.max(this.top, y);
      if (this.clip !== "fall" && this.top - y > FALLING && query.body.linvel().y < -4) this.play("fall", 0);
      return;
    }
    const height = this.top - y;
    this.top = y;
    if (height < HEAVY) {
      if (this.clip === "fall") this.leaving = true;
      return;
    }
    if (moving !== null && this.clearRoll(query, moving)) {
      this.yaw = moving;
      this.play("roll", ROLL.from);
    } else {
      this.yaw = facing;
      this.play("hard", HARD.from);
    }
  }
  /** The body has been carried or put somewhere: that was no fall. */
  settle(y: number) { this.top = y; }

  private clearRoll({ physics: { world, rapier }, filter, body, at, support }: ObstacleQuery, yaw: number) {
    const way = 2.7 * this.scale, dir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
    if (world.castShape({ x: at.x, y: at.y - support + .75, z: at.z }, { x: 0, y: 0, z: 0, w: 1 }, dir, new rapier.Ball(.3), 0, way, true, undefined, filter, undefined, body)) return false;
    return [.5, 1].every(part => {
      const hit = world.castRay(new rapier.Ray({ x: at.x + dir.x * way * part, y: at.y, z: at.z + dir.z * way * part }, { x: 0, y: -1, z: 0 }), support + .5, true, undefined, filter, undefined, body);
      return !!hit;
    });
  }
  private play(clip: LandingClip, time: number) {
    this.clip = clip;
    this.time = time;
    this.leaving = false;
    if (!this.share) this.layers.length = 0;
    this.layers.push({ name: clip, time, weight: this.layers.length ? 0 : 1 });
    if (this.layers.length > 2) this.layers.shift();
  }

  /** Leads the body through the landing. Undefined: the player has it. */
  guide(dt: number, grounded: boolean, wantsToMove: boolean) {
    const { clip } = this;
    if (!this.motions || !clip || clip === "fall" || this.leaving) return;
    const { rate, exit } = clip === "roll" ? ROLL : HARD;
    this.motions[clip].hips(this.time, v);
    this.time += dt * rate;
    if (this.time >= exit || !grounded || (clip === "hard" && wantsToMove && this.time > HARD.free)) {
      this.leaving = true;
      return;
    }
    const pace = clip === "roll" ? (this.motions.roll.hips(this.time, w).z - v.z) * this.scale / dt : 0;
    return { vx: Math.sin(this.yaw) * pace, vz: Math.cos(this.yaw) * pace, facing: this.yaw };
  }

  weight() { return smoothstep(this.share, 0, 1); }
  pelvis(body: Vector3, out: Vector3) {
    out.copy(body);
    let height = 0;
    for (const { name, time, weight } of this.layers) height = MathUtils.lerp(height, this.motions![name].hips(time, v).y, weight);
    out.y += height * this.scale;
    return out;
  }
  hand() { return 0; }
  show(dt: number) {
    if (!this.clip) return;
    this.share = MathUtils.clamp(this.share + dt / (this.leaving ? -FADE_OUT : this.clip === "fall" ? FALL_IN : FADE_IN), 0, 1);
    if (this.leaving && !this.share) {
      this.clip = undefined;
      this.layers.length = 0;
      return;
    }
    const last = this.layers.length - 1;
    this.layers.forEach((layer, i) => {
      const { duration } = this.motions![layer.name];
      if (layer.name === "fall") layer.time = (layer.time + dt) % duration;
      else layer.time = i === last && !this.leaving ? this.time : Math.min(duration, layer.time + dt);
      if (i === last && i) layer.weight = Math.min(1, layer.weight + dt / FADE_IN);
    });
    if (last > 0 && this.layers[last].weight >= 1) this.layers.splice(0, last);
  }
  cancel() {
    this.clip = undefined;
    this.share = 0;
    this.leaving = false;
    this.layers.length = 0;
    this.top = -Infinity;
  }
}
