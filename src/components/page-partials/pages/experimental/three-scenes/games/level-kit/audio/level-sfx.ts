import type { Camera, Vector3 } from "three";

/**
 * Play-mode sound for the level kit: one AudioContext per Play session.
 *
 * Sources: mechanical clicks, cloth, a concrete hit, a grainy shaker and a
 * wind loop come from the Sonniss GDC bundles (royalty-free, see
 * /sound/level-kit/README.md); the footsteps reuse Obrii's heel-to-toe takes.
 * There is no firearm recording in the library, so the AK report is
 * synthesised once per session (crack + body + thump + desert slapback) and
 * layered with a real bolt click at play time.
 */
export type SfxSurface = "sand" | "floor" | "wall";
export type ReloadStage = "out" | "in" | "bolt";

const BASE = "/sound/level-kit/";
const FILES = {
  magOut: BASE + "mag-out.flac",
  magIn: BASE + "mag-in.flac",
  latch: BASE + "latch.flac",
  hitConcrete: BASE + "hit-concrete.flac",
  hitSand: BASE + "hit-sand.flac",
  bolt: BASE + "bolt.flac",
  equip: BASE + "equip.flac",
  grains: BASE + "grains.flac",
  steps: "/sound/obrii/steps.flac",
} as const;
type Clip = keyof typeof FILES;

const STEP_LENGTH = 0.36; // 10 heel-to-toe takes in steps.flac
const STEP_TAKES = 10;
const SHOT_VARIANTS = 4;
const VOLUME = { master: 0.8, shot: 0.75, step: 0.42, wind: 0.22 };

const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class LevelSfx {
  readonly ctx = new AudioContext({ latencyHint: "interactive" });
  private readonly master = this.ctx.createGain();
  private readonly clips = new Map<Clip, AudioBuffer>();
  private readonly shots: AudioBuffer[] = [];
  private readonly abort = new AbortController();
  private wind?: { source: AudioBufferSourceNode; gain: GainNode };
  private gustTimer = 0;
  private lastStepTake = -1;
  private disposed = false;
  muted = false;

  constructor() {
    // auto fire stacks up to ten tails; keep the sum out of the clipper
    const limiter = this.ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.knee.value = 6;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;
    this.master.gain.value = VOLUME.master;
    this.master.connect(limiter).connect(this.ctx.destination);
    for (const clip of Object.keys(FILES) as Clip[]) void this.load(clip);
    void this.renderShots();
  }

  /** Browsers start the context suspended until a click or a key. */
  resume() {
    if (!this.disposed && this.ctx.state === "suspended") void this.ctx.resume();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    this.master.gain.setTargetAtTime(muted ? 0 : VOLUME.master, this.ctx.currentTime, 0.03);
  }

  dispose() {
    this.disposed = true;
    clearTimeout(this.gustTimer);
    this.abort.abort();
    void this.ctx.close();
  }

  /** Ears follow the camera (positional impacts). */
  listen(camera: Camera) {
    const l = this.ctx.listener;
    const e = camera.matrixWorld.elements;
    const [x, y, z] = [e[12], e[13], e[14]];
    // forward = −Z column, up = Y column
    const f = [-e[8], -e[9], -e[10]];
    const u = [e[4], e[5], e[6]];
    if (l.positionX) {
      const t = this.ctx.currentTime;
      l.positionX.setValueAtTime(x, t);
      l.positionY.setValueAtTime(y, t);
      l.positionZ.setValueAtTime(z, t);
      l.forwardX.setValueAtTime(f[0], t);
      l.forwardY.setValueAtTime(f[1], t);
      l.forwardZ.setValueAtTime(f[2], t);
      l.upX.setValueAtTime(u[0], t);
      l.upY.setValueAtTime(u[1], t);
      l.upZ.setValueAtTime(u[2], t);
    } else {
      // Safari < 14.1 / old Firefox
      l.setPosition(x, y, z);
      l.setOrientation(f[0], f[1], f[2], u[0], u[1], u[2]);
    }
  }

  // ── weapon ────────────────────────────────────────────────────────────

  shot(aimed: boolean) {
    if (!this.ready()) return;
    const report = this.shots[(Math.random() * this.shots.length) | 0];
    if (report) this.play(report, { gain: VOLUME.shot * rand(0.9, 1), rate: rand(0.96, 1.04), pan: aimed ? 0 : 0.06 });
    // the bolt carrier slamming home, a beat behind the report
    const bolt = this.clips.get("latch");
    if (bolt) this.play(bolt, { gain: 0.12, rate: rand(1.8, 2.1), delay: 0.035, lowpass: 6000 });
  }

  reload(stage: ReloadStage) {
    if (!this.ready()) return;
    const clip = this.clips.get(stage === "out" ? "magOut" : stage === "in" ? "magIn" : "bolt");
    if (!clip) return;
    // release click at 1.15 s and the magazine coming free at 1.5 s of the take
    if (stage === "out") this.play(clip, { gain: 0.85, rate: rand(0.97, 1.03), offset: 1.0, duration: 0.75 });
    // the take's lock-in clack sits at 1.1 s
    if (stage === "in") this.play(clip, { gain: 0.9, rate: rand(0.97, 1.03), offset: 1.0, duration: 0.5 });
    if (stage === "bolt") {
      // charging handle back and the bolt slamming home (one take, ~0.15 s)
      this.play(clip, { gain: 0.9, rate: rand(0.97, 1.03), duration: 0.45 });
    }
  }

  equip(armed: boolean) {
    if (!this.ready()) return;
    const cloth = this.clips.get("equip");
    if (cloth) this.play(cloth, { gain: 0.5, rate: armed ? 1.15 : 1.3, duration: 0.8 });
    const latch = this.clips.get("latch");
    if (armed && latch) this.play(latch, { gain: 0.35, rate: 1.5, delay: 0.32 });
  }

  /** Where a round lands: positional, after the tracer's flight. */
  impact(surface: SfxSurface, at: Vector3, moved: boolean) {
    if (!this.ready()) return;
    const pos = { x: at.x, y: at.y, z: at.z };
    if (surface === "sand") {
      // recorded thump + grain spray (onset at 0.05 s of the take)
      const sand = this.clips.get("hitSand");
      if (sand) this.play(sand, { gain: 1.2, rate: rand(0.9, 1.08), offset: 0.03, duration: 0.4, at: pos });
      else this.thud(pos, 0.5, 520);
      return;
    }
    // recorded hit (onset at 0.07 s of the take), varied a little per round
    const hit = this.clips.get("hitConcrete");
    if (hit) {
      this.play(hit, {
        gain: moved ? 0.9 : 1.4, rate: rand(0.92, 1.06) * (moved ? 0.85 : 1),
        offset: 0.06, duration: 0.42, at: pos, lowpass: moved ? 2500 : undefined,
      });
    } else this.crack(pos, 0.6);
  }

  // ── body ──────────────────────────────────────────────────────────────

  /** A heel strike. `pace` 0..1 (walk → sprint) sets weight and tone. */
  step(surface: SfxSurface, side: number, pace: number) {
    if (!this.ready()) return;
    const steps = this.clips.get("steps");
    if (!steps) return;
    let take = (Math.random() * STEP_TAKES) | 0;
    if (take === this.lastStepTake) take = (take + 1) % STEP_TAKES;
    this.lastStepTake = take;
    const sand = surface === "sand";
    const gain = VOLUME.step * (0.75 + 0.5 * pace) * rand(0.88, 1.05);
    this.play(steps, {
      gain: sand ? gain * 0.7 : gain,
      rate: (sand ? 0.86 : 0.98) * (1 + 0.08 * pace) * rand(0.96, 1.04),
      offset: take * STEP_LENGTH,
      duration: STEP_LENGTH,
      pan: side * 0.07,
      lowpass: sand ? 1900 : 9000,
    });
    // sand squeaks and slides: a short slice of the grainy shaker under the heel
    const grains = this.clips.get("grains");
    if (sand && grains) {
      this.play(grains, {
        gain: 0.28 + 0.25 * pace,
        rate: rand(0.75, 0.95),
        offset: rand(0, grains.duration - 0.4),
        duration: 0.16 + 0.1 * pace,
        pan: side * 0.07,
        lowpass: 3800,
        fadeIn: 0.012,
      });
    }
  }

  land(surface: SfxSurface, strength: number) {
    if (!this.ready()) return;
    const s = Math.min(1, Math.max(0.2, strength));
    this.step(surface, -1, s);
    this.step(surface, 1, s * 0.8);
    this.thud(null, 0.35 * s, surface === "sand" ? 380 : 700);
  }

  // ── ambience ──────────────────────────────────────────────────────────

  /**
   * Desert wind bed, 0 = off. Procedural: looped brown noise through a low
   * "body" and a moving band-pass "whoosh", with random gusts every few
   * seconds — never repeats, unlike a short recorded loop.
   */
  setWind(level: number) {
    if (this.disposed) return;
    if (!this.wind && level > 0) {
      const ctx = this.ctx;
      const source = ctx.createBufferSource();
      source.buffer = brownNoise(ctx, 8);
      source.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const body = filter(ctx, "lowpass", 320);
      const bodyGain = ctx.createGain();
      bodyGain.gain.value = 0.7;
      const band = filter(ctx, "bandpass", 600, 0.7);
      const bandGain = ctx.createGain();
      bandGain.gain.value = 0.25;
      source.connect(body).connect(bodyGain).connect(gain);
      source.connect(band).connect(bandGain).connect(gain);
      gain.connect(this.master);
      source.start();
      const gust = () => {
        if (this.disposed) return;
        const t = ctx.currentTime;
        const strength = Math.random() ** 2;
        const hold = rand(1.5, 4);
        bodyGain.gain.setTargetAtTime(0.55 + 0.5 * strength, t, hold * 0.4);
        bandGain.gain.setTargetAtTime(0.12 + 0.45 * strength, t, hold * 0.35);
        band.frequency.setTargetAtTime(380 + 650 * strength + rand(-60, 60), t, hold * 0.4);
        this.gustTimer = window.setTimeout(gust, hold * 1000);
      };
      gust();
      this.wind = { source, gain };
    }
    this.wind?.gain.gain.setTargetAtTime(level * VOLUME.wind, this.ctx.currentTime, 1.2);
  }

  // ── internals ─────────────────────────────────────────────────────────

  private ready() {
    return !this.disposed && this.ctx.state === "running";
  }

  private async load(clip: Clip) {
    try {
      const response = await fetch(FILES[clip], { signal: this.abort.signal });
      const buffer = await this.ctx.decodeAudioData(await response.arrayBuffer());
      if (this.disposed) return;
      this.clips.set(clip, buffer);
    } catch (error) {
      if (!this.disposed) console.warn("[level-sfx] could not load", FILES[clip], error);
    }
  }

  private play(
    buffer: AudioBuffer,
    o: {
      gain: number;
      rate?: number;
      delay?: number;
      offset?: number;
      duration?: number;
      pan?: number;
      at?: { x: number; y: number; z: number } | null;
      lowpass?: number;
      highpass?: number;
      fadeIn?: number;
    },
  ) {
    const ctx = this.ctx;
    const t = ctx.currentTime + (o.delay ?? 0);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = o.rate ?? 1;
    let node: AudioNode = source;
    if (o.lowpass) node = node.connect(filter(ctx, "lowpass", o.lowpass));
    if (o.highpass) node = node.connect(filter(ctx, "highpass", o.highpass));
    const gain = ctx.createGain();
    const duration = o.duration ? o.duration / (o.rate ?? 1) : undefined;
    if (o.fadeIn || duration) {
      gain.gain.setValueAtTime(o.fadeIn ? 0 : o.gain, t);
      if (o.fadeIn) gain.gain.linearRampToValueAtTime(o.gain, t + o.fadeIn);
      // a slice ends in a short fade, not a click
      if (duration) {
        gain.gain.setValueAtTime(o.gain, t + Math.max(o.fadeIn ?? 0, duration - 0.04));
        gain.gain.linearRampToValueAtTime(0, t + duration);
      }
    } else gain.gain.value = o.gain;
    node = node.connect(gain);
    if (o.at) node = node.connect(panner(ctx, o.at));
    else if (o.pan) {
      const stereo = ctx.createStereoPanner();
      stereo.pan.value = o.pan;
      node = node.connect(stereo);
    }
    node.connect(this.master);
    source.start(t, o.offset ?? 0, duration ? duration * (o.rate ?? 1) : undefined);
  }

  /** A short filtered noise thump (body of a hit or a landing). */
  private thud(at: { x: number; y: number; z: number } | null, level: number, cutoff: number) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = noise(ctx, 0.12);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(level, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    let node: AudioNode = source.connect(filter(ctx, "lowpass", cutoff)).connect(gain);
    if (at) node = node.connect(panner(ctx, at));
    node.connect(this.master);
    source.start(t);
  }

  /** The supersonic snap of a round hitting something hard: a few ms of band-limited noise. */
  private crack(at: { x: number; y: number; z: number }, level: number) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = noise(ctx, 0.05);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(level, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + rand(0.018, 0.03));
    source
      .connect(filter(ctx, "bandpass", rand(1800, 2600), 0.9))
      .connect(gain)
      .connect(panner(ctx, at))
      .connect(this.master);
    source.start(t, Math.random());
    source.stop(t + 0.05);
  }

  /** Render a few AK reports offline, once. */
  private async renderShots() {
    const rate = this.ctx.sampleRate;
    for (let i = 0; i < SHOT_VARIANTS && !this.disposed; i++) {
      try {
        this.shots.push(await renderReport(rate, i));
      } catch (error) {
        console.warn("[level-sfx] shot render failed", error);
        return;
      }
    }
  }
}

function filter(ctx: BaseAudioContext, type: BiquadFilterType, frequency: number, q = 0.707) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = frequency;
  f.Q.value = q;
  return f;
}

function panner(ctx: BaseAudioContext, at: { x: number; y: number; z: number }) {
  const p = ctx.createPanner();
  p.panningModel = "equalpower";
  p.distanceModel = "inverse";
  p.refDistance = 4;
  p.rolloffFactor = 1.1;
  p.maxDistance = 200;
  if (p.positionX) {
    p.positionX.value = at.x;
    p.positionY.value = at.y;
    p.positionZ.value = at.z;
  } else p.setPosition(at.x, at.y, at.z);
  return p;
}

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
function noise(ctx: BaseAudioContext, seconds: number) {
  const cached = noiseCache.get(ctx);
  if (cached && cached.duration >= seconds) return cached;
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * Math.max(seconds, 2)), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  noiseCache.set(ctx, buffer);
  return buffer;
}

/** Brown (1/f²) noise: the rumble under wind, without white noise's hiss. */
function brownNoise(ctx: BaseAudioContext, seconds: number) {
  const fade = Math.floor(ctx.sampleRate * 0.25);
  const length = Math.ceil(ctx.sampleRate * seconds);
  const raw = new Float32Array(length + fade);
  let last = 0;
  for (let i = 0; i < raw.length; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    raw[i] = last * 3.5;
  }
  // the extra tail crossfades into the head, so the last sample runs on into the first
  for (let i = 0; i < fade; i++) {
    const k = i / fade;
    raw[i] = raw[i] * k + raw[length + i] * (1 - k);
  }
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  buffer.getChannelData(0).set(raw.subarray(0, length));
  return buffer;
}

/**
 * An assault-rifle report built from layers, the way game audio designers
 * stack them: a supersonic crack (bright noise, a few ms), the muzzle body
 * (low-passed noise, ~50 ms), a pitched-down thump for weight, a mid tail and
 * two dull slapback echoes off the dunes. Soft-clipped and normalised.
 */
async function renderReport(sampleRate: number, variant: number) {
  const seconds = 1.4;
  const ctx = new OfflineAudioContext(1, Math.ceil(sampleRate * seconds), sampleRate);
  const out = ctx.createGain();
  const shaper = ctx.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh(2.2 * ((i / (curve.length - 1)) * 2 - 1));
  shaper.curve = curve;
  out.connect(shaper).connect(ctx.destination);
  const src = noise(ctx, seconds);
  const v = 1 + (variant - 1.5) * 0.04;

  const burst = (start: number, attack: number, decay: number, peak: number, chain: AudioNode[]) => {
    const s = ctx.createBufferSource();
    s.buffer = src;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(peak, start + attack);
    g.gain.setTargetAtTime(0.0001, start + attack, decay);
    let node: AudioNode = s;
    for (const n of chain) node = node.connect(n);
    node.connect(g).connect(out);
    s.start(start, Math.random() * 0.5);
  };

  // crack
  burst(0, 0.0008, 0.006 * v, 1.0, [filter(ctx, "highpass", 2200 * v), filter(ctx, "peaking", 4200, 1)]);
  // muzzle body
  burst(0.001, 0.002, 0.04 * v, 1.1, [filter(ctx, "lowpass", 1100 / v), filter(ctx, "highpass", 70)]);
  // mid tail
  burst(0.012, 0.01, 0.22 * v, 0.22, [filter(ctx, "bandpass", 700 * v, 0.6)]);
  // slapback off the dunes
  burst(0.11 * v, 0.008, 0.07, 0.16, [filter(ctx, "lowpass", 1400)]);
  burst(0.23 * v, 0.012, 0.11, 0.08, [filter(ctx, "lowpass", 900)]);

  // thump
  const osc = ctx.createOscillator();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(130 * v, 0);
  osc.frequency.exponentialRampToValueAtTime(42, 0.09);
  const og = ctx.createGain();
  og.gain.setValueAtTime(0.0001, 0);
  og.gain.exponentialRampToValueAtTime(0.9, 0.003);
  og.gain.setTargetAtTime(0.0001, 0.003, 0.05);
  osc.connect(og).connect(out);
  osc.start(0);
  osc.stop(0.5);

  const rendered = await ctx.startRendering();
  const data = rendered.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
  if (peak > 0) for (let i = 0; i < data.length; i++) data[i] *= 0.95 / peak;
  return rendered;
}
