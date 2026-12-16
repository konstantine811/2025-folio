import { MathUtils, Spherical, Vector3, type Camera } from "three";
import type { GuidedMovement } from "../../../character-controller/useCharacterControllerPhysics";
import { reader } from "../ship/expedition";
import type { ReaderArm } from "./reader-arm";

// The terminal faces -Z. The fingerprint on its raised glass is at (300,457)
// on the 400 x 640 faceplate, 116 mm from the local origin.
export const pad = new Vector3(reader.x - 100 * .00104, reader.y - 137 * .00104, reader.z - .116);
export const stance = { x: pad.x + .23, z: pad.z - .52 };
const contact = .85;
const release = 1.78;
const ease = MathUtils.smootherstep;

export class ReaderMotion {
  private waiting = 0;
  private settled = false;
  private speed = 0;
  private time = 0;
  private touched = false;
  private finished = false;
  private readonly velocity = { vx: 0, vz: 0, facing: 0 };
  private readonly offset = new Vector3();
  private readonly orbit = new Spherical();

  constructor(private readonly resolve: (touched: boolean) => void) {}

  get steppingBack() {
    return this.velocity.vz < -Math.abs(this.velocity.vx);
  }

  // Walk on the physical deck. Back clear of the projecting doorpost before
  // moving sideways, then brake and square the shoulders to the panel.
  drive: GuidedMovement = (position, yaw, grounded, dt) => {
    if (this.finished) return;
    const move = this.velocity;
    move.vx = move.vz = move.facing = 0;
    if (this.settled) return move;
    this.waiting += dt;
    if (!grounded) return move;
    const dz = stance.z - position.z;
    const dx = dz < -.09 ? 0 : stance.x - position.x;
    const gap = Math.hypot(dx, dz);
    if (gap > .012) {
      this.speed = Math.min(this.speed + dt * 5.4, 1.42, gap * 8);
      move.vx = dx / gap * this.speed;
      move.vz = dz / gap * this.speed;
      move.facing = Math.atan2(dx, Math.max(.08, dz)) * ease(gap, .06, .38);
    } else if (Math.cos(yaw) > .999) {
      this.settled = true;
    }
    return move;
  };

  update(arm: ReaderArm, dt: number) {
    if (this.finished) return;
    if (!this.settled) {
      // A companion or a missed landing must never leave the controls captured.
      if (this.waiting > 3.4) {
        this.finished = true;
        this.resolve(false);
      }
      return;
    }
    this.time += Math.min(.08, dt);
    const t = this.time;
    const lift = ease(t, 0, .63) * (1 - ease(t, 1.23, release));
    const press = ease(t, .61, contact) * (1 - ease(t, 1.10, 1.33));
    const hit = arm.reach(pad, lift, press);
    if (!this.touched && t >= contact && hit) {
      this.touched = true;
      this.resolve(true);
    }
    if (t >= release) {
      this.finished = true;
      if (!this.touched) this.resolve(false);
    }
  }

  // Blend a right-shoulder shot over the live orbit.
  frame(camera: Camera, target: Vector3) {
    const mix = ease(this.time, 0, .71) * (1 - ease(this.time, 1.14, release));
    if (!mix) return;
    const orbit = this.orbit.setFromVector3(this.offset.subVectors(camera.position, target));
    const angle = -2.52 - orbit.theta;
    orbit.theta += Math.atan2(Math.sin(angle), Math.cos(angle)) * mix;
    orbit.phi = MathUtils.lerp(orbit.phi, 1.36, mix);
    const portraitClearance = Math.max(0, camera.projectionMatrix.elements[0] - 2) * .18;
    orbit.radius = MathUtils.lerp(orbit.radius, 1.17 + portraitClearance, mix);
    target.lerp(this.offset.set(pad.x + .035, pad.y + .105, pad.z - .23), mix);
    camera.position.setFromSpherical(orbit).add(target);
  }
}
