const { max, min, abs, exp, log } = Math;
const IDLE = 890, TOP = 2850;
/** Metres per second at which each gear reaches the top revs, and the revs at which the box changes up and down. */
const GEARS = [5, 9, 13.5, 19], UP = 2450, DOWN = 1250, SHIFT = .38;

/** What the driver of the truck hears of its engine: revs, load and the changes of gear. The physics has one endless gear. */
export class TruckEngine {
  revs = IDLE;
  /** 0…1, the work the engine does. */
  load = 0;
  gear = 0;
  private shifting = 0;

  step(dt: number, speed: number, gas: number) {
    const v = abs(speed), pulls = gas * speed > -.5 && !!gas;
    this.shifting = max(0, this.shifting - dt);
    const at = (gear: number) => v / GEARS[gear] * TOP;
    if (!this.shifting) {
      const next = at(this.gear) > UP && this.gear < 3 && speed > 0 ? this.gear + 1 : this.gear && at(this.gear) < DOWN ? this.gear - 1 : this.gear;
      if (next !== this.gear) { this.gear = next; this.shifting = SHIFT; }
    }
    // Under way from rest the clutch slips: the engine turns faster than the wheels.
    const slip = pulls && !this.gear ? 1500 : IDLE, work = pulls && !this.shifting ? abs(gas) : 0;
    const to = min(TOP, max(slip, at(this.gear)));
    this.revs += (to - this.revs) * (1 - exp(-dt * (this.shifting ? 9 : to > this.revs ? 5 : 3.5)));
    this.load += (work - this.load) * (1 - exp(-dt * (work ? 7 : 11)));
  }
}

/** Firing strokes a second of a four-cylinder diesel in each recorded loop. */
export const LOOPS = [["idle", 29.8], ["low", 37.9], ["mid", 60], ["high", 73]] as const;
/** How loud and how fast each loop plays at these revs: two neighbours blend, each one bent to the right pitch. */
export function mixLoops(revs: number) {
  const hz = revs / 30;
  return LOOPS.map(([, own], i) => {
    const below = LOOPS[i - 1]?.[1], above = LOOPS[i + 1]?.[1];
    const k = hz < own ? below ? log(hz / below) / log(own / below) : 1 : above ? log(above / hz) / log(above / own) : 1;
    return { rate: hz / own, gain: Math.sqrt(max(0, min(1, k))) };
  });
}
