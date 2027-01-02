import { LOOPS, mixLoops, TruckEngine } from "../vehicle/truck-engine";

/** Where each sound lies in truck.flac: [start, seconds]. Printed by scripts/level-kit-truck-sfx.mjs. */
export const TRUCK_TAKES = {
  idle: [.05, 4.73673], low: [4.88673, 2.5374], mid: [7.52412, 3.14973], high: [10.77385, 3.62573],
  snow: [14.49958, 4.1181], rattle: [18.71769, 10.5646],
  start: [29.38229, 2.04], stop: [31.52229, 1.2],
  open: [32.82229, .54], open2: [33.46229, .58], shut: [34.14229, .54], shut2: [34.78229, .44],
} as const;
export type TruckTake = keyof typeof TRUCK_TAKES;
/** Seconds of the starter before the engine runs by itself. */
const CRANK = 1.15;
export type Drive = { speed: number; gas: number; brake: boolean; ground: boolean };

/** The running truck: four loops of one diesel, the tyres on the snow and everything that is loose in the cab. */
export class TruckVoice {
  readonly engine = new TruckEngine();
  private readonly out: GainNode;
  private readonly tone: BiquadFilterNode;
  private readonly loops: { source: AudioBufferSourceNode; level: GainNode }[];
  /** When the engine runs by itself. */
  private readonly runs: number;
  private last: number;

  constructor(private readonly ctx: AudioContext, buffer: AudioBuffer, output: AudioNode, starter: boolean) {
    this.last = ctx.currentTime;
    this.runs = this.last + (starter ? CRANK : 0);
    this.out = ctx.createGain();
    this.out.connect(output);
    this.tone = ctx.createBiquadFilter();
    this.tone.type = "lowpass";
    this.tone.frequency.value = 1800;
    this.tone.connect(this.out);
    this.loops = [...LOOPS.map(([name]) => name), "snow" as const, "rattle" as const].map((name, i) => {
      const [start, size] = TRUCK_TAKES[name], source = ctx.createBufferSource(), level = ctx.createGain();
      source.buffer = buffer;
      source.loop = true;
      source.loopStart = start;
      source.loopEnd = start + size;
      level.gain.value = 0;
      source.connect(level).connect(i < LOOPS.length ? this.tone : this.out);
      source.start(0, start + Math.random() * size);
      return { source, level };
    });
  }

  step({ speed, gas, brake, ground }: Drive) {
    const { engine, loops } = this, t = this.ctx.currentTime, v = Math.abs(speed);
    const running = t >= this.runs;
    engine.step(Math.min(.1, t - this.last), speed, running ? gas : 0);
    this.last = t;
    const { revs, load } = engine, high = (revs - 890) / 1960;
    const set = (i: number, gain: number, rate: number, ease = .05) => {
      loops[i].level.gain.setTargetAtTime(gain, t, ease);
      loops[i].source.playbackRate.setTargetAtTime(rate, t, .03);
    };
    mixLoops(revs).forEach(({ gain, rate }, i) => set(i, running ? gain * (.5 + .32 * load + .16 * high) : 0, rate, t < this.runs + .6 ? .14 : .05));
    // Off the throttle a diesel only hums, under load it knocks.
    this.tone.frequency.setTargetAtTime(1500 + 1500 * high + 5200 * load, t, .09);
    const roll = ground ? Math.min(1, v / 13) : 0, skid = brake && ground ? Math.min(1, v / 7) : 0;
    set(4, .62 * roll ** .8 + .45 * skid, .78 + .34 * roll, .09);
    set(5, .5 * roll ** 1.5, .9 + .14 * roll, .12);
  }

  /** `quick`: a pause or the end of the level, not the key. */
  stop(quick: boolean) {
    const t = this.ctx.currentTime;
    this.out.gain.setTargetAtTime(0, t, quick ? .012 : .05);
    for (const { source } of this.loops) source.stop(t + (quick ? .07 : .3));
  }
}
