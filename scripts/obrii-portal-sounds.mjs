// macOS, Node 22.7+ with --experimental-transform-types (type stripping is on by default from 23.6).
// Bakes public/sound/obrii/portal.flac: three mono cuts laid end to end,
// in the order and lengths of portalCues in interface-cues.ts.
import { portalCues } from "../src/components/page-partials/pages/experimental/three-scenes/demo-scenes/obrii/audio/interface-cues.ts";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "obrii-portal-"));
const wav = join(dir, "portal.wav");
const sr = 24000, tau = Math.PI * 2;
const { sin, exp, tanh, min, max, abs, pow } = Math;
let seed = 40417;
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const smooth = (a, b, x) => { const t = min(1, max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const frames = cut => Math.round(cut.length * sr);
function render(cut, f) {
  return Float32Array.from({ length: frames(cut) }, (_, i) => f(i / sr, i));
}
function noise(n) {
  return Float32Array.from({ length: n }, () => random() * 2 - 1);
}
// Chamberlin state variable filter with a per-sample centre frequency.
function svf(input, hz, q, mode = "band") {
  let low = 0, band = 0;
  return input.map((x, i) => {
    const f = 2 * sin(Math.PI * min(.24 * sr, typeof hz === "function" ? hz(i / sr) : hz) / sr);
    low += f * band;
    const high = x - low - q * band;
    band += f * high;
    return mode === "low" ? low : mode === "high" ? high : band;
  });
}
function room(dry, depth) {
  const wet = dry.slice();
  for (const [ms, gain] of [[11, .2], [19, -.16], [29, .14], [43, .11], [61, -.09], [83, .07], [109, -.05], [151, .035], [197, -.022]]) {
    const delay = Math.round(ms * sr / 1000);
    for (let i = delay; i < dry.length; i++) wet[i] += depth * gain * dry[i - delay];
  }
  return wet;
}
// Fade both ends to zero so every cut can be started on its own.
function master(input, peak) {
  const fade = Math.round(.04 * sr);
  const clip = input.map((x, i) => x * min(1, i / 48, (input.length - 1 - i) / fade));
  const top = clip.reduce((m, x) => max(m, abs(x)), 1e-9);
  return clip.map(x => .9 * tanh(x * peak / top / .9));
}

// Charge whine with crackle (0 – .8 s), the bloom as the ring catches, then a
// mains hum that hands over to the looping rift bed.
function ignite(cut) {
  const n = frames(cut), white = noise(n);
  const sparks = svf(white.map((_, i) => {
    const t = i / sr, charge = min(1, t / .8);
    return t < .82 && random() < (25 + 640 * charge * charge) / sr ? random() * 2 - 1 : 0;
  }), 2900, .35);
  const air = svf(white, t => 2400 * exp(-2.2 * max(0, t - .8)) + 220, .9, "low");
  const hiss = svf(white, 5200, .6);
  let whine = 0, boom = 0;
  return master(room(render(cut, (t, i) => {
    const charge = t < .8 ? pow(t / .8, 2) : exp(-(t - .8) * 16);
    whine += tau * (150 + 1350 * pow(min(t, .8) / .8, 2.2)) * (1 + .012 * sin(tau * (5 + 9 * charge) * t)) / sr;
    const u = max(0, t - .8), on = t >= .8 ? 1 : 0;
    boom += tau * (44 + 110 * exp(-8 * u)) / sr;
    const ring = [523.3, 786.1, 1046.5, 1569.8, 2094.6, 3141]
      .reduce((s, hz, k) => s + sin(tau * hz * u * (1 + .0016 * k)) * exp(-(1.5 + .55 * k) * u) / (k + 1.4), 0);
    const hum = (.5 * sin(tau * 60 * u) + .24 * sin(tau * 120 * u + .7) + .1 * sin(tau * 180 * u)) * (1 - exp(-7 * u)) * exp(-1.15 * u);
    return charge * (.42 * (sin(whine) + .36 * sin(2 * whine) + .18 * sin(3.01 * whine)) + .5 * sparks[i] + .14 * hiss[i] * charge)
      + .18 * smooth(.5, .8, t) * (1 - on) * sin(tau * 52 * t)
      + on * ((1 - exp(-260 * u)) * (1.05 * sin(boom) * exp(-3 * u) + .9 * air[i] * exp(-5.2 * u)) + .34 * ring + .3 * hum);
  }), .75), .82);
}

// A detuned swoop down and back up through the channels, then a latch.
function retune(cut) {
  const n = frames(cut), white = noise(n);
  const latch = svf(white, 4300, .4);
  let a = 0, b = 0, c = 0, clunk = 0;
  return master(room(render(cut, (t, i) => {
    const bend = t < .72 ? -1.25 * sin(Math.PI * t / .72) : 0;
    const hz = 820 * pow(2, bend);
    a += tau * hz / sr; b += tau * hz * 1.0063 / sr; c += tau * hz * .5 / sr;
    const env = smooth(0, .03, t) * (1 - smooth(.62, .78, t));
    const tremolo = .62 + .38 * sin(tau * (16 - 9 * abs(bend)) * t);
    const sweep = env * tremolo * (sin(a) + .8 * sin(b) + .45 * sin(c) + .18 * sin(3 * a));
    const u = max(0, t - .72), on = t >= .72 ? 1 : 0;
    clunk += tau * (95 + 160 * exp(-30 * u)) / sr;
    const lock = on * (1.6 * latch[i] * exp(-320 * u) + .8 * sin(clunk) * exp(-22 * u)
      + .3 * [660, 990, 1320, 1980].reduce((s, f, k) => s + sin(tau * f * u) * exp(-(4.2 + k) * u) / (k + 1), 0));
    return .5 * sweep + lock;
  }), .6), .78);
}

// Grains spark off the body from the feet up (≈ .1 – 1.6 s), rush into the
// ring with a rising draw and fold into a low implosion as the camera dives.
function dissolve(cut) {
  const n = frames(cut), white = noise(n), out = new Float32Array(n);
  for (let g = 0; g < 900; g++) {
    // Rejection sample a density that swells with the travelling edge.
    let t;
    do t = random() * 2.75; while (random() > smooth(0, .4, t) * (1 - .55 * smooth(1.7, 2.7, t)));
    const pitch = (1400 + 3600 * min(1, t / 1.6) + 1800 * random()) * (t > 1.6 ? 1 + .4 * (t - 1.6) : 1);
    const length = (.012 + .03 * random()) * sr, start = Math.round(t * sr), amp = .25 + .75 * random();
    for (let k = 0; k < length && start + k < n; k++) {
      const w = sin(Math.PI * k / length) ** 2;
      out[start + k] += amp * w * sin(tau * pitch * k / sr + g);
    }
  }
  const fizz = svf(white, t => 4200 + 2600 * min(1, t / 1.6), .5);
  const draw = svf(white, t => 260 + 2600 * smooth(1.1, 2.62, t) ** 1.6, .22);
  const thump = svf(white, 180, .7, "low");
  let fall = 0;
  return master(room(render(cut, (t, i) => {
    const edge = smooth(.05, .5, t) * (1 - smooth(2.3, 2.66, t));
    const swell = smooth(.9, 2.6, t) ** 2 * (1 - smooth(2.6, 2.68, t));
    const u = max(0, t - 2.64), on = t >= 2.64 ? 1 : 0;
    fall += tau * (36 + 190 * exp(-7 * u)) / sr;
    const glass = [1244, 1661, 2489, 3322].reduce((s, f, k) => s + sin(tau * f * u) * exp(-(3.4 + 1.3 * k) * u) / (k + 1.5), 0);
    return .17 * out[i] * edge + .3 * fizz[i] * edge * (.4 + .6 * smooth(0, 1.6, t))
      + 1.05 * draw[i] * swell + .22 * sin(tau * 41 * t) * swell
      + on * ((1 - exp(-180 * u)) * (1.2 * sin(fall) * exp(-4.2 * u) + 1.4 * thump[i] * exp(-7 * u)) + .2 * glass);
  }), .7), .86);
}

function save(name, ...slices) {
  const bytes = slices.reduce((sum, clip) => sum + clip.length * 2, 0);
  const raw = Buffer.alloc(44 + bytes);
  raw.write("RIFF"); raw.writeUInt32LE(bytes + 36, 4); raw.write("WAVEfmt ", 8);
  raw.writeUInt32LE(16, 16); raw.writeUInt16LE(1, 20); raw.writeUInt16LE(1, 22);
  raw.writeUInt32LE(sr, 24); raw.writeUInt32LE(sr * 2, 28); raw.writeUInt16LE(2, 32);
  raw.writeUInt16LE(16, 34); raw.write("data", 36); raw.writeUInt32LE(bytes, 40);
  let at = 44;
  for (const slice of slices) for (const x of slice) {
    raw.writeInt16LE(Math.round(32767 * x), at);
    at += 2;
  }
  writeFileSync(wav, raw);
  execFileSync("afconvert", ["-f", "flac", "-d", "flac", wav, "public/sound/obrii/" + name + ".flac"]);
  // A WAV preview beside it, for listening without the deck.
  if (process.argv.includes("--preview")) writeFileSync(join(process.cwd(), "outputs/obrii/audio/portal-preview.wav"), raw);
  unlinkSync(wav);
}

try {
  save("portal", ignite(portalCues.ignite), retune(portalCues.retune), dissolve(portalCues.dissolve));
} finally {
  rmSync(wav, { force: true });
  rmdirSync(dir);
}
