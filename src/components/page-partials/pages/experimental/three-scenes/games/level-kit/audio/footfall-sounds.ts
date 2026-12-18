import { Vector3 } from "three";
import type { FootIKSolver } from "../../../character-controller/character-animation/foot-ik-core";
import type { LevelSfx, SfxSurface } from "./level-sfx";

/** Sprint speed that counts as full pace for footstep weight. */
const FULL_PACE = 8;

/**
 * Footfalls from the foot IK: a heel strike is the moment a leg's `plant`
 * rises through a threshold (with hysteresis), so the sound follows the
 * animation on every clip, rig and speed — no per-clip contact tables.
 */
export class FootfallSounds {
  private readonly armed = [true, true];
  private readonly last = new Vector3();
  private readonly ankle = new Vector3();
  private airTime = 0;
  private wasGrounded = true;
  private pace = 0;

  constructor(private readonly sfx: LevelSfx, private readonly surfaceAt: (p: Vector3) => SfxSurface) {}

  feel(solver: FootIKSolver, grounded: boolean, moving: boolean, root: Vector3, delta: number) {
    if (delta > 0) {
      const speed = Math.hypot(root.x - this.last.x, root.z - this.last.z) / delta;
      this.pace += (Math.min(1, speed / FULL_PACE) - this.pace) * Math.min(1, delta * 8);
    }
    this.last.copy(root);

    if (!grounded) {
      this.airTime += delta;
      this.wasGrounded = false;
      this.armed.fill(false);
      return;
    }
    if (!this.wasGrounded) {
      if (this.airTime > 0.3) this.sfx.land(this.surfaceAt(root), Math.min(1, this.airTime / 1.2));
      this.airTime = 0;
      this.wasGrounded = true;
    }
    const legs = solver.rig?.legs;
    if (!legs) return;
    for (let i = 0; i < legs.length; i++) {
      const plant = legs[i].plant;
      if (plant < 0.3) this.armed[i] = true;
      else if (plant > 0.62 && this.armed[i]) {
        this.armed[i] = false;
        if (!moving) continue;
        legs[i].foot.getWorldPosition(this.ankle);
        this.sfx.step(this.surfaceAt(this.ankle), i ? -1 : 1, this.pace);
      }
    }
  }
}
