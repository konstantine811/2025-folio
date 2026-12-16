import { Vector3 } from "three";
import type { GuidedMovement } from "../useCharacterControllerPhysics";

/**
 * Picking an item up (no React): walk the capsule up to it, square up with the
 * item in front of the right shoulder, then run the lift timeline that
 * LiftPose plays on the rig. The item changes hands at CONTACT.
 */

/** Lift timeline (s), from the moment the character stands still. */
export const LIFT = {
  /** the hand closes on the item */
  contact: 0.92,
  /** the lift pose starts fading back to the locomotion pose */
  release: 2.05,
  end: 2.6,
};

/** Stand this far short of the item (m): an arm's reach from the shoulder. */
const REACH = 0.55;
/** The item sits this far to the right of the body's centre line (m). */
const RIGHT = 0.18;

export class PickupSequence {
  phase: "idle" | "approach" | "lift" = "idle";
  /** seconds into the lift */
  time = 0;
  /** the item, world space: where the right hand reaches */
  readonly target = new Vector3();
  onContact?: () => void;
  onDone?: () => void;

  private stance = { x: 0, z: 0 };
  private facing = 0;
  private settled = false;
  private waited = 0;
  private stuck = 0;
  private speed = 0;
  private last = { x: 0, z: 0 };
  private contacted = false;
  private readonly velocity = { vx: 0, vz: 0, facing: 0 };

  get busy() {
    return this.phase !== "idle";
  }

  start(item: Vector3, from: { x: number; z: number }) {
    this.target.copy(item);
    let fx = item.x - from.x, fz = item.z - from.z;
    const length = Math.hypot(fx, fz) || 1;
    fx /= length;
    fz /= length;
    // A body facing yaw ψ has its right hand towards (−cos ψ, sin ψ) = (−fz, fx).
    // Stand back and to the left, so the item is ahead of the right shoulder.
    const rx = -fz, rz = fx;
    this.stance = { x: item.x - fx * REACH - rx * RIGHT, z: item.z - fz * REACH - rz * RIGHT };
    this.facing = Math.atan2(fx, fz);
    this.last = { ...from };
    this.settled = false;
    this.waited = this.stuck = this.speed = this.time = 0;
    this.contacted = false;
    this.phase = "approach";
  }

  cancel() {
    this.phase = "idle";
  }

  /** Guided movement for the character controller while picking up. */
  drive: GuidedMovement = (position, yaw, grounded, dt) => {
    if (this.phase === "idle") return undefined;
    const move = this.velocity;
    move.vx = move.vz = 0;
    if (this.phase === "lift") {
      move.facing = this.facing;
      return move;
    }
    this.waited += dt;
    const dx = this.stance.x - position.x, dz = this.stance.z - position.z;
    const gap = Math.hypot(dx, dz);
    const moved = Math.hypot(position.x - this.last.x, position.z - this.last.z);
    this.last = { x: position.x, z: position.z };
    if (!this.settled && grounded) {
      // a table edge or a wall can stop the capsule short: stand there
      this.stuck = this.waited > 0.3 && moved < 0.003 ? this.stuck + dt : 0;
      if (gap < 0.04 || this.stuck > 0.25 || this.waited > 3) this.settled = true;
    }
    if (!this.settled) {
      this.speed = Math.min(this.speed + dt * 5, 1.5, gap * 6);
      move.vx = (dx / gap) * this.speed;
      move.vz = (dz / gap) * this.speed;
      move.facing = gap > 0.3 ? Math.atan2(dx, dz) : this.facing;
      return move;
    }
    // Square up: the item in front of the right shoulder.
    const ix = this.target.x - position.x, iz = this.target.z - position.z;
    const distance = Math.hypot(ix, iz);
    this.facing = Math.atan2(ix, iz) + Math.asin(Math.min(0.8, RIGHT / Math.max(distance, 0.01)));
    move.facing = this.facing;
    const turn = Math.atan2(Math.sin(this.facing - yaw), Math.cos(this.facing - yaw));
    if (Math.abs(turn) < 0.08 || this.waited > 4.5) {
      this.phase = "lift";
      this.time = 0;
    }
    return move;
  };

  /** Advance the lift; call once per frame. */
  update(dt: number) {
    if (this.phase !== "lift") return;
    this.time += Math.min(dt, 0.1);
    if (!this.contacted && this.time >= LIFT.contact) {
      this.contacted = true;
      this.onContact?.();
    }
    if (this.time >= LIFT.end) {
      this.phase = "idle";
      this.onDone?.();
    }
  }
}
