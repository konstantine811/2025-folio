/**
 * Visual step smoothing (render space, after rapier interpolation).
 * The model follows the body exactly, except that its vertical speed is capped
 * to what the current walking speed can explain on a ≤50° slope. Step-up /
 * step-down teleports exceed that cap and get eased out; slopes, jumps and
 * falls pass through untouched. So does the ride on a lift: its climb is the
 * platform's, not a step.
 */
export class VisualStepSmoother {
  /** model offset below/above the body (m); decays to 0 */
  offset = 0;
  private prevBodyY: number | null = null;
  private visualY = 0;

  /** Returns the vertical offset to apply to the model group.
   *  `rise`: how far the platform underfoot rose since the last frame. */
  update(bodyY: number, horizontalSpeed: number, walking: boolean, delta: number, rise = 0) {
    if (this.prevBodyY === null || !walking) {
      // not walking: just let any leftover offset fade out quickly
      this.visualY = bodyY + this.offset * Math.exp(-30 * delta);
    } else {
      const rawVy = (bodyY - this.prevBodyY - rise) / delta;
      const maxVy = horizontalSpeed * 1.25 + 0.6;
      this.visualY += rise + Math.max(-maxVy, Math.min(maxVy, rawVy)) * delta;
      this.visualY += (bodyY - this.visualY) * (1 - Math.exp(-12 * delta));
    }
    this.prevBodyY = bodyY;
    this.offset = Math.max(-0.6, Math.min(0.6, this.visualY - bodyY));
    if (Math.abs(this.offset) < 1e-4) this.offset = 0;
    this.visualY = bodyY + this.offset;
    return this.offset;
  }
}
