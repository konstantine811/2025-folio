import { MathUtils, Quaternion, Vector3, type Vector3Like } from "three";
import { placeElbow, rotateBoneWorld } from "../../../character-controller/character-animation/ik-utils";
import { takeSeconds, takeStride } from "./zombie-takes";

const { smoothstep } = MathUtils;

/** Seconds and metres of one cycle of the recorded "Running Crawl", for a full-grown Stalker. */
export const CLIMB_CYCLE = takeSeconds("scramble"), CLIMB_STRIDE = 1.15 * takeStride("scramble");
/** From the hips to the hands and to the trailing feet, as shares of the body's size. */
const HANDS = 0.55, FEET = 0.75;
/** How steep a body can haul itself up, hang head down, and slide feet first. */
const STEEP = 1.2, DIVE = -0.65, SLIDE = 1.05;
/** A crawling body carries the next one this high above its own hands and knees. */
const LAYER = 0.46;

/** Whoever carries the next one: a standing body by its shoulders, a crawling one by its whole back. */
export type Bearer = { position: Vector3Like; yaw: number; size: number; back: number; layer?: { air: number } | null };

/** Height that `bearer` offers above its floor at the point (x, z). */
export function hold({ position, yaw, size, back, layer }: Bearer, x: number, z: number) {
  let dx = x - position.x, dz = z - position.z;
  if (!layer) return back * (1 - smoothstep(Math.hypot(dx, dz), 0.38 * size, 1.02 * size));
  const sin = Math.sin(yaw), cos = Math.cos(yaw), along = MathUtils.clamp(dx * sin + dz * cos, -FEET * size, HANDS * size);
  dx -= sin * along;
  dz -= cos * along;
  return (layer.air + LAYER * size) * (1 - smoothstep(Math.hypot(dx, dz), 0.26 * size, 0.7 * size));
}

/** A body on the slope of the heap: hands on what lies ahead, feet on what lies behind. */
export class Slope {
  /** Height of the hips' footing above the floor, and the lean of the whole body, nose up. */
  air = 0;
  pitch = 0;
  private speed = 0;

  constructor(public size = 1) {}

  /** How far the feet of a steep body hang below its middle. */
  get rise() { return FEET * this.size * Math.sin(Math.max(0, this.pitch)); }
  clear() { this.air = this.pitch = this.speed = 0; }
  /** Straighten up on the floor. */
  stand(dt: number) {
    this.pitch = Math.max(0, this.pitch - 4.5 * dt);
    this.air = this.rise;
  }

  /** The points where the height of the heap matters: hips, hands and feet. */
  probes(p: Vector3Like, yaw: number, visit: (x: number, z: number, part: 0 | 1 | 2) => void) {
    const sin = Math.sin(yaw), cos = Math.cos(yaw), { size } = this, behind = FEET * size * Math.max(0.35, Math.cos(this.pitch));
    visit(p.x, p.z, 0);
    visit(p.x + HANDS * size * sin, p.z + HANDS * size * cos, 1);
    visit(p.x - behind * sin, p.z - behind * cos, 2);
  }

  /** `heights` under the hips, hands and feet. True once a falling body has its feet on the floor. */
  settle([hips, hands, feet]: readonly number[], falling: boolean, dt: number) {
    const { size } = this;
    const lean = falling ? SLIDE : MathUtils.clamp(Math.atan2(hands - hips, HANDS * size), DIVE, STEEP);
    this.pitch += MathUtils.clamp(lean - this.pitch, -(falling ? 5 : 2.4) * dt, 4.5 * dt);
    const goal = falling ? 0 : hips;
    // It hauls itself up hand over hand, and drops faster and faster once the hold is gone.
    this.speed = goal > this.air ? Math.min(2 * Math.sqrt(size), this.speed + 9 * dt) : Math.max(-6, Math.min(0, this.speed) - (falling ? 12 : 6) * dt);
    this.air += MathUtils.clamp(goal - this.air, Math.min(0, this.speed * dt), Math.max(0, this.speed * dt));
    const low = (falling ? 0 : Math.min(feet, hips)) + this.rise, landed = this.air <= low + 0.02;
    // The feet push off from whatever they stand on.
    if (this.air < low) this.air = Math.min(low, this.air + 4.5 * dt);
    return falling && landed && this.pitch > 0.8 * SLIDE;
  }
}

/** Bend a two-bone limb so that its end reaches the goal. */
export function limb() {
  const a = new Vector3(), b = new Vector3(), aim = new Vector3(), q = new Quaternion();
  return (root: Parameters<typeof placeElbow>[0], bend: Parameters<typeof placeElbow>[1], end: Parameters<typeof placeElbow>[2], goal: Vector3, pole?: Vector3) => {
    bend.getWorldPosition(a);
    const upper = root.getWorldPosition(b).distanceTo(a), lower = end.getWorldPosition(b).distanceTo(a);
    placeElbow(root, bend, end, upper, lower, goal, pole);
    bend.getWorldPosition(a);
    end.getWorldPosition(b).sub(a).normalize();
    rotateBoneWorld(bend, q.setFromUnitVectors(b, aim.copy(goal).sub(a).normalize()));
  };
}
