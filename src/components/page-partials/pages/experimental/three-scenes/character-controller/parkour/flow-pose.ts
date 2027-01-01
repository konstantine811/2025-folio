import { MathUtils, Vector3 } from "three";
import type { Motion, Recorded } from "./recorded";
import type { Edge, Side } from "./flow-surfaces";

const file = (name: string) => "/3d-models/animations-pack/Parkour/" + name + ".fbx";
export const FLOW_TAKES = {
  urls: {
    sprint: file("Two Cycle Sprint"), slide: file("Running Slide"), dive: file("Sprint To Backslide"),
    climb: file("Sprint To Wall Climb"), flip: file("Run To Flip"),
    wall: file("Wall Run"), wallRight: file("Wall Run"),
    push: file("Diagonal Wall Run"), pushRight: file("Diagonal Wall Run"),
  },
  mirrored: ["wallRight", "pushRight"],
};
export type FlowAction = "slide" | "dive" | "climb" | "wall" | "flip" | "push";
type Take = keyof typeof FLOW_TAKES.urls;
const { smoothstep, lerp, euclideanModulo } = MathUtils;
const v = new Vector3();

/** Poses relative to the moving controller. Source clips are sampled at 30 Hz.
 * Only the lift uses absolute hand/foot plants, from the measured ledge. */
export class FlowPose implements Recorded<Take> {
  scale = 0;
  motions?: Record<Take, Motion>;
  readonly layers: Recorded<Take>["layers"] = [];
  action?: FlowAction;
  protected frame = 0;
  protected phase = 0;
  protected side: Side = 1;
  protected yaw = 0;
  protected edge?: Edge;
  protected fromWall = false;
  protected elapsed = 0;
  protected wallDistance = 0;
  protected wallY = 0;
  protected readonly at = new Vector3();
  protected mix = 0;
  private share = 0;
  private lean = { bank: 0, yaw: 0 };
  private floor = 0;
  private height = 0;
  private contact = 0;
  private previous?: { layer: Recorded<Take>["layers"][number]; height: number; bank: number; yaw: number; age: number };

  /** Cross-fade the pose and the bank together, including a wall change mid-air. */
  protected transition() {
    const layer = this.layers[this.layers.length - 1];
    this.previous = layer && this.share > .2 ? { layer: { ...layer, weight: 1 }, height: this.height, ...this.lean, age: 0 } : undefined;
  }

  weight() { return this.share; }
  orientation() { return this.lean; }

  show(dt: number) {
    if (!this.motions || !this.scale) return;
    const { action, frame, side } = this;
    const target = action ? 1 : this.mix;
    this.share += MathUtils.clamp(target - this.share, -dt * 7, dt * 9);
    if (!this.share) { this.layers.length = 0; this.previous = undefined; return; }
    // When giving the body back to locomotion, fade out from its last pose.
    if (!action && !target && this.layers.length) return;
    this.layers.length = 0;
    this.lean.bank = this.lean.yaw = this.contact = 0;
    const layer = (name: Take, f: number, weight = 1) => {
      this.layers.push({ name, time: f / 30, weight });
      return this.motions![name].hips(f / 30, v).y * this.scale;
    };
    const sprint = () => layer("sprint", this.phase);
    if (!action) {
      this.height = sprint();
    } else if (action === "wall") {
      // The source climbs away after two steps. Match its supporting foot to
      // the continuous sprint, then run the rest of the bend on that cycle.
      const cycle = smoothstep(frame, 14, 21), load = smoothstep(frame, 0, 6);
      if (!cycle) layer(side === 1 ? "wall" : "wallRight", frame);
      else {
        if (cycle < 1) layer(side === 1 ? "wall" : "wallRight", frame);
        layer("sprint", this.phase, cycle);
      }
      this.lean.bank = side * load * lerp(.37, .79, cycle);
      this.height = (.94 + .04 * Math.cos((this.phase - 2) * Math.PI / 4)) * this.scale;
      this.contact = load;
    } else if (action === "flip" || action === "push") {
      const flip = action === "flip";
      const release = smoothstep(frame, flip ? 12 : 10, flip ? 28 : 25);
      this.lean.yaw = flip ? side * 1.38 * (1 - release) : 0;
      this.lean.bank = side * (1 - release) * (flip ? .24 : .39);
      layer(flip ? "flip" : side === 1 ? "push" : "pushRight", frame);
      // The arc is in the rigid body already.
      this.height = .93 * this.scale;
    } else if (action === "climb") {
      layer("climb", frame);
      if (this.fromWall) this.lean.yaw = side * Math.PI / 2 * (1 - smoothstep(frame, 41, 54));
      this.height = .94 * this.scale;
    } else this.height = layer(action, frame);
    const old = this.previous;
    if (old) {
      old.age += dt;
      const blend = smoothstep(old.age, 0, .117);
      if (blend >= 1) this.previous = undefined;
      else {
        for (const next of this.layers) next.weight *= blend;
        this.layers.unshift(old.layer);
        this.lean.bank = lerp(old.bank, this.lean.bank, blend);
        this.lean.yaw = lerp(old.yaw, this.lean.yaw, blend);
        this.contact *= blend;
        this.height = lerp(old.height, this.height, blend);
      }
    }
  }

  pelvis(soles: Vector3, out: Vector3) {
    this.floor = soles.y;
    return out.copy(soles).setY(soles.y + this.height);
  }
  ground() {
    if (!this.action && this.mix > 0) return { floor: this.floor, hold: .9 };
    if (this.action === "climb" && this.edge && this.frame > 42)
      return { floor: this.edge.feet + this.edge.height, hold: smoothstep(this.frame, 42, 48) };
  }
  hand(side: "left" | "right", out: Vector3) {
    if (this.action !== "climb" || !this.edge) return 0;
    const { origin, feet, dir, face, height } = this.edge;
    const across = (side === "left" ? .32 : -.21) * this.scale;
    out.copy(origin).addScaledVector(dir, face + .028);
    out.x += dir.z * across;
    out.z -= dir.x * across;
    out.y = feet + height + .065;
    return smoothstep(this.frame, 16, 20) * (1 - smoothstep(this.frame, 33, 40));
  }
  foot(side: "left" | "right", out: Vector3) {
    if (this.action === "climb" && this.edge && side === "right") {
      const { origin, feet, dir, face } = this.edge;
      out.copy(origin).addScaledVector(dir, face - .13);
      out.y = feet + .99 * this.scale;
      return smoothstep(this.frame, 12, 15) * (1 - smoothstep(this.frame, 21, 25));
    }
    if (this.action !== "wall" || !this.contact) return 0;
    const step = euclideanModulo(this.phase - (side === "left" ? 6 : 14) + 8, 16) - 8;
    if (Math.abs(step) > 3.5) return 0;
    const across = this.side * (this.wallDistance - .115), along = .04 - step * .204;
    const dx = Math.sin(this.yaw), dz = Math.cos(this.yaw);
    out.set(this.at.x + across * dz + along * dx, this.wallY - .54, this.at.z - across * dx + along * dz);
    return this.contact * (1 - smoothstep(Math.abs(step), 1.55, 3.5));
  }
  cancel() {
    this.action = this.edge = this.previous = undefined;
    this.fromWall = false;
    this.share = this.mix = this.phase = this.elapsed = 0;
    this.layers.length = 0;
  }
}
