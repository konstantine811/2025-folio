// macOS, Node 23.6+ (imports the .ts cue table directly).
// Bakes the small life aboard Obrii:
//   public/sound/obrii/life.flac        one-shot cuts in the order of lifeCues
//   public/sound/obrii/radio-*.flac     extra receiver stations (loops)
//   public/sound/obrii/pa/*.flac        ship PA announcements (ElevenLabs takes from
//                                       scripts/obrii-pa-voice.mjs, else macOS "Lesya")
// `--preview` also writes WAV copies to outputs/obrii/audio/life/.
import { lifeCues } from "../src/components/page-partials/pages/experimental/three-scenes/demo-scenes/obrii/interface-cues.ts";
import { paLines } from "../src/components/page-partials/pages/experimental/three-scenes/demo-scenes/obrii/ship-announcements.ts";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "obrii-life-"));
const sr = 24000, tau = Math.PI * 2;
const { sin, cos, exp, tanh, min, max, abs, pow, floor } = Math;
let seed = 7741;
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const smooth = (a, b, x) => { const t = min(1, max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const preview = process.argv.includes("--preview");

const frames = seconds => Math.round(seconds * sr);
const render = (seconds, f) => Float32Array.from({ length: frames(seconds) }, (_, i) => f(i / sr, i));
const noise = n => Float32Array.from({ length: n }, () => random() * 2 - 1);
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
function room(dry, depth, taps = [[11, .2], [19, -.16], [29, .14], [43, .11], [61, -.09], [83, .07], [109, -.05], [151, .035], [197, -.022]]) {
  const wet = dry.slice();
  for (const [ms, gain] of taps) {
    const delay = Math.round(ms * sr / 1000);
    for (let i = delay; i < dry.length; i++) wet[i] += depth * gain * dry[i - delay];
  }
  return wet;
}
function master(input, peak, fadeIn = 48) {
  const fade = Math.round(.03 * sr);
  const clip = input.map((x, i) => x * min(1, i / fadeIn, (input.length - 1 - i) / fade));
  const top = clip.reduce((m, x) => max(m, abs(x)), 1e-9);
  return clip.map(x => .9 * tanh(x * peak / top / .9));
}
// Loops: normalise without end fades; the material itself is periodic.
function loop(input, peak) {
  const top = input.reduce((m, x) => max(m, abs(x)), 1e-9);
  return input.map(x => .9 * tanh(x * peak / top / .9));
}
const seconds = cut => cut.length;

// --- one-shots ------------------------------------------------------------

// Three quick FM chirps with a wobble, like a startled house mouse.
function squeak(cut, base = 3900, harsh = 0) {
  const n = frames(seconds(cut)), white = noise(n);
  const air = svf(white, base * .8, .3);
  const calls = [[0, .07, 1], [.1, .06, 1.08], [.19, .085, .96]];
  let phase = 0;
  return master(room(render(seconds(cut), (t, i) => {
    let s = 0;
    for (const [at, length, pitch] of calls) {
      const u = t - at;
      if (u < 0 || u > length) continue;
      const env = sin(Math.PI * u / length) ** 1.5;
      const hz = base * pitch * (1 + .18 * sin(Math.PI * u / length) + .05 * sin(tau * 70 * u));
      phase += tau * hz / sr;
      s += env * (sin(phase) + .3 * sin(2 * phase) + harsh * .6 * air[i] * 6);
    }
    return s;
  }), .25), .7);
}

// Claws on a steel deck: sparse ticks with a short ring.
function scurry(cut) {
  const n = frames(seconds(cut)), out = new Float32Array(n);
  for (let t = .01; t < seconds(cut) - .03; t += .018 + .03 * random()) {
    const start = frames(t), amp = (.4 + .6 * random()) * smooth(0, .08, t) * (1 - smooth(.45, .62, t));
    const hz = 2600 + 2600 * random();
    for (let k = 0; k < 90 && start + k < n; k++) out[start + k] += amp * exp(-k / 14) * sin(tau * hz * k / sr);
  }
  return master(room(svf(out, 3800, .5), .35), .55);
}

// Tiny bites and rustle, for a mouse eating crumbs.
function nibble(cut) {
  const n = frames(seconds(cut)), out = new Float32Array(n), white = noise(n);
  for (let t = .02; t < seconds(cut) - .05; t += .055 + .05 * random()) {
    const start = frames(t), amp = .3 + .7 * random(), hz = 1800 + 2400 * random();
    for (let k = 0; k < 150 && start + k < n; k++) out[start + k] += amp * exp(-k / 22) * (sin(tau * hz * k / sr) + white[start + k]);
  }
  return master(svf(out, 3200, .7), .45);
}

// Steam escaping a floor grate: a quick valve pop, then turbulent hiss.
function steam(cut) {
  const n = frames(seconds(cut)), white = noise(n);
  const hiss = svf(white, t => 5200 - 1900 * smooth(0, 1.6, t), .45);
  const rumble = svf(white, 380, .5, "low");
  return master(room(render(seconds(cut), (t, i) => {
    const env = smooth(0, .05, t) * exp(-t * 1.7);
    const swirl = .7 + .3 * sin(tau * 7.3 * t + 2 * sin(tau * 2.1 * t));
    return env * swirl * (hiss[i] + .9 * rumble[i]) + (t < .03 ? white[i] * (1 - t / .03) * .6 : 0);
  }), .3), .66);
}

// A two-tone whoop, the classic ship alarm.
function klaxon(cut) {
  let phase = 0;
  const raw = render(seconds(cut), t => {
    const hz = 420 + 360 * smooth(0, 1.05, t);
    phase += tau * hz / sr;
    const env = smooth(0, .04, t) * (1 - smooth(1.15, 1.45, t));
    let saw = 0;
    for (let k = 1; k < 9; k++) saw += sin(k * phase) / k;
    return env * tanh(1.8 * saw);
  });
  return master(room(svf(raw, 1500, .9), .55), .82);
}

// The breaker: a heavy clunk, relay chatter and mains climbing back.
function breaker(cut) {
  const n = frames(seconds(cut)), white = noise(n);
  const knock = svf(white, 220, .5, "low"), tick = svf(white, 4100, .4);
  let hum = 0;
  return master(room(render(seconds(cut), (t, i) => {
    const relay = [.16, .21, .27, .3].reduce((s, at) => s + (t > at ? exp(-(t - at) * 400) : 0), 0);
    const u = max(0, t - .32);
    hum += tau * (45 + 75 * smooth(0, .7, u)) / sr;
    const power = t > .32 ? smooth(0, .25, u) * (1 - smooth(.85, 1.08, t)) : 0;
    return 3 * knock[i] * exp(-t * 26) + 1.3 * tick[i] * (exp(-t * 300) + relay)
      + power * (.6 * sin(hum) + .25 * sin(2 * hum) + .12 * sin(3 * hum));
  }), .35), .8);
}

// Lights failing: a thud and a descending whine.
function powerdown(cut) {
  const n = frames(seconds(cut)), white = noise(n);
  const knock = svf(white, 160, .5, "low");
  let phase = 0;
  return master(room(render(seconds(cut), (t, i) => {
    phase += tau * (880 * pow(.06, min(1, t / 1.2)) + 30) / sr;
    return 2.5 * knock[i] * exp(-t * 20) + .5 * (sin(phase) + .3 * sin(3 * phase)) * smooth(0, .02, t) * (1 - smooth(.9, 1.3, t));
  }), .4), .75);
}

// The PA's two-note chime.
function chime(cut) {
  return master(room(render(seconds(cut), t =>
    [[0, 784], [.42, 622.3]].reduce((s, [at, hz]) => {
      const u = t - at;
      if (u < 0) return s;
      return s + smooth(0, .006, u) * exp(-u * 2.4) * (sin(tau * hz * u) + .35 * sin(tau * 2 * hz * u) + .12 * sin(tau * 3.01 * hz * u));
    }, 0)), .55), .7);
}

// A burst of receiver static while the dial travels between stations.
function stat(cut) {
  const n = frames(seconds(cut)), white = noise(n), band = svf(white, 1700, .35);
  let phase = 0;
  return master(render(seconds(cut), (t, i) => {
    phase += tau * (300 + 2200 * smooth(0, .9, t)) / sr;
    return smooth(0, .05, t) * (band[i] * (.7 + .3 * sin(tau * 9 * t)) + .15 * sin(phase)) + (random() < .002 ? 2 * white[i] : 0);
  }), .6);
}

// The window globe drawing a country's border: a soft glass tone that blooms as the
// line is traced, crystalline sparkles running along it, then a quiet bell-like lock.
function trace(cut) {
  const glints = [];
  for (let at = .05, gap = .09; at < .7; gap *= .84, at += max(.022, gap * (.7 + .6 * random()))) {
    glints.push([at, 2600 + 2600 * random() + 1800 * at, .4 + .6 * at]);
  }
  const root = 660 * (.94 + .12 * random());
  const partials = [[1, 1], [2.76, .32], [5.4, .12], [1.003, .7]];
  return master(room(render(seconds(cut), t => {
    const bloom = smooth(0, .28, t) * exp(-max(0, t - .3) * 3.6);
    const glide = 1 + .5 * smooth(0, .75, t);
    const glass = partials.reduce((sum, [ratio, gain]) => sum + gain * sin(tau * root * ratio * glide * t), 0) * bloom * .3;
    let sparkle = 0;
    for (const [at, hz, gain] of glints) {
      const u = t - at;
      if (u >= 0 && u < .09) sparkle += gain * smooth(0, .002, u) * exp(-u * 70) * sin(tau * hz * u);
    }
    const u = t - .74;
    const lock = u < 0 ? 0 : smooth(0, .003, u) * exp(-u * 6) * (sin(tau * root * 2 * u) + .45 * sin(tau * root * 3.01 * u) + .2 * sin(tau * root * 5.42 * u));
    return glass + .55 * sparkle + .5 * lock;
  }), .8, [[13, .22], [23, -.18], [37, .15], [53, .12], [71, -.1], [97, .08], [131, -.06], [173, .04], [229, -.03]]), .5);
}

// An ElevenLabs take from scripts/obrii-sfx.mjs (raw 16-bit 24 kHz), trimmed of
// its leading silence and levelled; else the synthesized trace above.
function sfx(name, fallback) {
  const file = `outputs/obrii/audio/originals/sfx/${name}.pcm`;
  if (!existsSync(file)) return fallback();
  const raw = readFileSync(file);
  const pcm = Float32Array.from({ length: raw.length >> 1 }, (_, i) => raw.readInt16LE(i * 2) / 32768);
  const top = pcm.reduce((m, x) => max(m, abs(x)), 1e-9);
  const start = max(0, pcm.findIndex(x => abs(x) > top * .02) - frames(.004));
  return master(pcm.subarray(start), .62, frames(.004));
}

// --- loops ------------------------------------------------------------------

// A beacon keying the ship's name in Morse, then repeating after a pause.
function morse() {
  const unit = .085, text = "--- -... .-. .. ..", length = 9;
  const keys = [];
  let t = .4;
  for (const ch of text) {
    if (ch === " ") { t += 2 * unit; continue; }
    const on = ch === "-" ? 3 * unit : unit;
    keys.push([t, on]);
    t += on + unit;
  }
  const n = frames(length), white = noise(n), hiss = svf(white, 2200, .5);
  return loop(render(length, (t, i) => {
    let key = 0;
    for (const [at, on] of keys) key = max(key, smooth(at, at + .006, t) * (1 - smooth(at + on - .006, at + on, t)));
    return .8 * key * sin(tau * 720 * t) + .22 * hiss[i] * (.7 + .3 * sin(tau * .9 * t));
  }), .62);
}

// A pulsar sonified: regular broadband ticks in deep static. 11 pulses per loop.
function pulsar() {
  const length = 8, period = length / 11, n = frames(length), white = noise(n);
  const body = svf(white, 900, .4), hiss = svf(white, 2600, .6);
  return loop(render(length, (t, i) => {
    const u = t % period;
    return 1.4 * body[i] * exp(-u * 38) + .9 * sin(tau * 160 * u) * exp(-u * 30) + .2 * hiss[i];
  }), .6);
}

// --- speech -------------------------------------------------------------------

function speak(text, voice, name) {
  const aiff = join(dir, name + ".aiff"), wav = join(dir, name + ".wav");
  execFileSync("say", ["-v", voice, "-r", "168", "-o", aiff, text]);
  execFileSync("afconvert", ["-f", "WAVE", "-d", "LEI16@" + sr, "-c", "1", aiff, wav]);
  const raw = readFileSync(wav);
  let at = 12;
  while (raw.toString("ascii", at, at + 4) !== "data") at += 8 + raw.readUInt32LE(at + 4);
  const bytes = raw.readUInt32LE(at + 4);
  return Float32Array.from({ length: bytes / 2 }, (_, i) => raw.readInt16LE(at + 8 + 2 * i) / 32768);
}

// A ceiling horn: band-limited, a little driven, with a long steel slap.
function horn(voice) {
  const band = svf(svf(voice, 1500, .9), 2400, 1.4);
  const driven = band.map((x, i) => tanh(3 * (x + .25 * voice[i])));
  const hall = [[37, .42], [71, -.3], [113, .26], [167, .2], [233, -.15], [311, .11], [419, .07]];
  return room(driven, .8, hall);
}

// An ElevenLabs take from scripts/obrii-pa-voice.mjs if there is one (raw
// 16-bit 24 kHz PCM), otherwise macOS "Lesya" as a stand-in.
function take(line, text) {
  const pcm = `outputs/obrii/audio/originals/pa/${line}.pcm`;
  if (!existsSync(pcm)) return speak(text, "Lesya (Enhanced)", "pa");
  const raw = readFileSync(pcm);
  return Float32Array.from({ length: raw.length >> 1 }, (_, i) => raw.readInt16LE(2 * i) / 32768);
}

function announcement(line, text) {
  const voice = horn(take(line, text));
  const bell = sfx("chime", () => chime(lifeCues.chime));
  const gap = frames(.25), tail = frames(.6);
  const out = new Float32Array(bell.length + gap + voice.length + tail);
  out.set(bell.map(x => x * .55));
  out.set(voice, bell.length + gap);
  return master(room(out, .25), .8);
}

// A numbers station: a music-box interval, then a calm voice reading digits.
function numbers() {
  // ElevenLabs take in originals/pa/numbers.pcm when present, else macOS.
  const voice = horn(take("numbers", "Увага. Сім. Два. Дев'ять. Чотири. Нуль. Повторюю. Сім. Два. Дев'ять. Чотири. Нуль."));
  const intro = render(1.6, t => [0, .4, .8, 1.2].reduce((s, at, k) => {
    const u = t - at;
    return u < 0 ? s : s + sin(tau * [880, 659, 740, 494][k] * u) * exp(-u * 5);
  }, 0));
  const length = intro.length + voice.length + frames(1.2);
  const white = noise(length), hiss = svf(white, 2000, .5);
  const out = new Float32Array(length);
  out.set(intro.map(x => .5 * x));
  out.set(voice, intro.length);
  return loop(out.map((x, i) => .85 * x + .14 * hiss[i]), .62);
}

// --- files ----------------------------------------------------------------------

function save(path, ...slices) {
  const bytes = slices.reduce((sum, clip) => sum + clip.length * 2, 0);
  const raw = Buffer.alloc(44 + bytes);
  raw.write("RIFF"); raw.writeUInt32LE(bytes + 36, 4); raw.write("WAVEfmt ", 8);
  raw.writeUInt32LE(16, 16); raw.writeUInt16LE(1, 20); raw.writeUInt16LE(1, 22);
  raw.writeUInt32LE(sr, 24); raw.writeUInt32LE(sr * 2, 28); raw.writeUInt16LE(2, 32);
  raw.writeUInt16LE(16, 34); raw.write("data", 36); raw.writeUInt32LE(bytes, 40);
  let at = 44;
  for (const slice of slices) for (const x of slice) {
    raw.writeInt16LE(Math.round(32767 * max(-1, min(1, x))), at);
    at += 2;
  }
  const wav = join(dir, "out.wav");
  writeFileSync(wav, raw);
  execFileSync("afconvert", ["-f", "flac", "-d", "flac", wav, "public/sound/obrii/" + path + ".flac"]);
  if (preview) {
    mkdirSync("outputs/obrii/audio/life", { recursive: true });
    writeFileSync(join("outputs/obrii/audio/life", path.replace("/", "-") + ".wav"), raw);
  }
}

// Fit each one-shot to the exact length of its cut.
const fit = (clip, cut) => {
  const out = new Float32Array(frames(cut.length));
  out.set(clip.subarray(0, out.length));
  return out;
};

try {
  const c = lifeCues;
  save("life",
    // ElevenLabs takes (scripts/obrii-sfx.mjs or the MCP picks), else the synthesis below.
    fit(sfx("squeak", () => squeak(c.squeak)), c.squeak), fit(sfx("squeal", () => squeak(c.squeal, 2300, .5)), c.squeal),
    fit(sfx("scurry", () => scurry(c.scurry)), c.scurry), fit(sfx("nibble", () => nibble(c.nibble)), c.nibble),
    fit(sfx("steam", () => steam(c.steam)), c.steam), fit(sfx("klaxon", () => klaxon(c.klaxon)), c.klaxon),
    fit(sfx("breaker", () => breaker(c.breaker)), c.breaker), fit(sfx("powerdown", () => powerdown(c.powerdown)), c.powerdown),
    fit(sfx("chime", () => chime(c.chime)), c.chime), fit(sfx("static", () => stat(c.static)), c.static), ...[c.trace1, c.trace2, c.trace3].map((cut, i) => fit(sfx("trace-" + (i + 1), () => trace(cut)), cut)));
  save("radio-morse", morse());
  save("radio-pulsar", pulsar());
  save("radio-numbers", numbers());
  mkdirSync("public/sound/obrii/pa", { recursive: true });
  for (const [key, text] of Object.entries(paLines)) save("pa/" + key, announcement(key, text));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
