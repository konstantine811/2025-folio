import { create } from "zustand";

export type QualityLevel = 0 | 1 | 2;

// Phones and tablets start one level down. The frame monitor can still go lower.
export const lowPowerDevice = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

/** What the frame monitor can give up, one rung at a time: first pixels alone, then the shadows of the sun as well. */
const LADDER: { level: QualityLevel; dpr: number }[] = [
  { level: 0, dpr: 2 }, { level: 0, dpr: 1.75 }, { level: 0, dpr: 1.5 }, { level: 1, dpr: 1.5 }, { level: 2, dpr: 1 },
];
/** The last rung that is given up for 120 frames and not for 60. */
const SHARP = 2;

export const useRenderQuality = create<{ level: QualityLevel; dpr: number; set: (rung: number) => void }>(set => ({
  ...LADDER[lowPowerDevice ? 3 : 0],
  set: rung => set(LADDER[rung]),
}));

/** Pixel ratio of the screen, up to `cap`. */
export function qualityDpr(cap: number) {
  const device = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  return Math.max(1, Math.min(device, cap));
}

/** Mean frame time that counts as too slow, and the one that leaves room for a higher rung (60 Hz vsync passes). */
const SLOW = 20, FAST = 18.5, SLOW_WINDOWS = 2, FAST_WINDOWS = 8;
/** The same for a screen that shows 120 frames a second. */
const SLOW_120 = 9.3, FAST_120 = 8.7;
/** After this many climbs that had to be taken back, stay down. */
const RETRIES = 2;

/** Steps down the ladder when frames are slow, and back up after a long run of fast ones. Takes the mean frame time of every second. */
export class FrameWatch {
  /** No screen of 60 Hz shows more than 60 frames. */
  quick = false;
  private slow = 0;
  private fast = 0;
  private retries = 0;
  /** The rung of the last climb, until it proves stable. */
  private climbed?: number;

  constructor(public rung = lowPowerDevice ? 3 : 0) {}

  /** A new scene, or a rung just taken: what was counted before says nothing. */
  restart() { this.slow = this.fast = 0; }

  /** The new rung, if it is time for one. */
  second(mean: number) {
    this.quick ||= mean < 14.5;
    const { rung, quick } = this;
    this.slow = mean > (quick && rung < SHARP ? SLOW_120 : SLOW) ? this.slow + 1 : 0;
    this.fast = mean < (quick && rung <= SHARP ? FAST_120 : FAST) ? this.fast + 1 : 0;
    if (this.slow >= SLOW_WINDOWS && rung < LADDER.length - 1) {
      // Slow right after a climb: that rung does not fit this device.
      if (this.climbed === rung) this.retries++;
      this.climbed = undefined;
      // Far below 60 a few pixels do not help.
      return this.take(mean > SLOW && rung < SHARP ? SHARP + 1 : rung + 1);
    }
    if (this.fast < FAST_WINDOWS) return;
    this.fast = 0;
    if (this.climbed === rung) this.climbed = undefined;
    else if (rung > 0 && this.retries < RETRIES) return this.climbed = this.take(quick || rung > SHARP + 1 ? rung - 1 : 0);
  }
  private take(rung: number) {
    this.restart();
    return this.rung = rung;
  }
}
