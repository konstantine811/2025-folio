// node scripts/level-kit-truck-sfx.mjs <directory with 448217.wav 558146.wav 71099.wav 520248.wav>
// Decode the Freesound takes first: afconvert -f WAVE -d LEI16@48000 -c 1 <id>.mp3 <id>.wav
// Writes public/sound/level-kit/truck.flac and prints the table for TRUCK_TAKES in audio/truck-voice.ts.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const RATE = 48000, [dir] = process.argv.slice(2);
if (!dir) throw Error("Pass the directory with the decoded takes");
const read = id => {
  const b = readFileSync(join(dir, id + ".wav")), at = b.indexOf("data") + 8;
  if (at < 8 || b.readUInt16LE(22) !== 1 || b.readUInt32LE(24) !== RATE || b.readUInt16LE(34) !== 16) throw Error("Expected 48 kHz mono PCM16: " + id);
  return Float64Array.from({ length: Math.min(b.readUInt32LE(at - 4), b.length - at) >> 1 }, (_, i) => b.readInt16LE(at + 2 * i) / 32768);
};
const rms = (x, a = 0, b = x.length) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / (b - a)); };
const cut = (x, from, to) => x.slice(Math.round(from * RATE), Math.round(to * RATE));
/** Second order Butterworth high pass. */
function high(x, hz) {
  const w = 2 * Math.PI * hz / RATE, c = Math.cos(w), a = Math.sin(w) / Math.SQRT2, b = (1 + c) / 2;
  let p = 0, q = 0, u = 0, v = 0;
  return x.map(s => { const y = (b * (s - 2 * p + q) + 2 * c * u - (1 - a) * v) / (1 + a); q = p; p = s; v = u; return u = y; });
}
/** Evens out the slow swells, so that the end of a loop is as loud as its start. */
function even(x, seconds) {
  const n = Math.round(seconds * RATE), sum = new Float64Array(x.length + 1);
  x.forEach((s, i) => { sum[i + 1] = sum[i] + s * s; });
  return x.map((s, i) => { const a = Math.max(0, i - n), b = Math.min(x.length, i + n); return s / Math.sqrt((sum[b] - sum[a]) / (b - a) + 1e-9); });
}
const limit = (x, top) => x.map(s => top * Math.tanh(s / top));
const level = (x, to) => { const k = to / rms(x); return x.map(s => s * k); };
/** Cuts the loop where its end repeats its beginning best, and blends the two. */
function loop(x, fade) {
  const f = Math.round(fade * RATE);
  let best = [-2, 0];
  const score = (n, step) => {
    let ab = 0, aa = 0, bb = 0;
    for (let i = 0; i < f; i += step) { const a = x[i], b = x[n + i]; ab += a * b; aa += a * a; bb += b * b; }
    return ab / Math.sqrt(aa * bb);
  };
  const last = x.length - f - 1;
  for (let n = Math.round(last * .72); n < last; n += 6) { const s = score(n, 24); if (s > best[0]) best = [s, n]; }
  for (let n = best[1] - 6, m = best[1] + 6; n <= m; n++) { const s = score(n, 2); if (n < last && s > best[0]) best = [s, n]; }
  const [alike, n] = best;
  const out = x.slice(0, n);
  for (let i = 0; i < f; i++) {
    const a = i / f, b = 1 - a;
    out[i] = (x[i] * a + x[n + i] * b) / Math.sqrt(a * a + b * b + 2 * a * b * Math.max(0, alike));
  }
  return { x: out, alike };
}
const fades = (x, a, b) => x.map((s, i) => s * Math.min(1, i / (a * RATE), (x.length - 1 - i) / (b * RATE)));

const diesel = high(read("448217"), 32), doors = high(read("558146"), 45), snow = high(read("71099"), 380), ride = high(read("520248"), 170);
const engine = (from, to) => loop(level(cut(diesel, from, to), .2), .3);
const takes = {
  idle: engine(69.3, 74.4), low: engine(21.6, 24.5), mid: engine(30.1, 34.4), high: engine(81.6, 86.4),
  snow: loop(limit(even(cut(snow, 2.5, 7.3), .35), 3.2).map(s => s * .14), .5),
  rattle: loop(limit(even(cut(ride, 64, 77), .8), 3.5).map(s => s * .14), .6),
  // From the same take as the idle loop, and as loud beside it as they were there.
  start: { x: fades(cut(diesel, 15.06, 17.1).map(s => s * .2 / rms(diesel, 69.3 * RATE | 0, 74.4 * RATE | 0)), .004, .5) },
  stop: { x: fades(cut(diesel, 99.55, 100.75).map(s => s * .2 / rms(diesel, 69.3 * RATE | 0, 74.4 * RATE | 0)), .05, .2) },
  open: { x: fades(level(cut(doors, .08, .62), .07), .01, .08) }, open2: { x: fades(level(cut(doors, 1.08, 1.66), .07), .01, .08) },
  shut: { x: fades(level(cut(doors, 3.66, 4.2), .11), .004, .08) }, shut2: { x: fades(level(cut(doors, 5.66, 6.1), .11), .004, .08) },
};
// A loop is followed by its own beginning: the resampler reads a little past the end.
const GUARD = Math.round(.05 * RATE), parts = [new Float64Array(GUARD)], table = {};
let at = GUARD;
for (const [name, { x, alike }] of Object.entries(takes)) {
  table[name] = [+(at / RATE).toFixed(5), +(x.length / RATE).toFixed(5)];
  const tail = alike === undefined ? new Float64Array(GUARD) : x.slice(0, GUARD);
  parts.push(x, tail, new Float64Array(GUARD));
  at += x.length + 2 * GUARD;
  let peak = 0; for (const s of x) peak = Math.max(peak, Math.abs(s));
  console.error(name.padEnd(7), (x.length / RATE).toFixed(2), "s  rms", rms(x).toFixed(3), "peak", peak.toFixed(2), alike === undefined ? "" : "seam " + alike.toFixed(2));
}
const wav = Buffer.alloc(44 + at * 2);
wav.write("RIFF"); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8);
[[16, 16, 4], [1, 20, 2], [1, 22, 2], [RATE, 24, 4], [2 * RATE, 28, 4], [2, 32, 2], [16, 34, 2]].forEach(([v, o, n]) => wav.writeUIntLE(v, o, n));
wav.write("data", 36); wav.writeUInt32LE(at * 2, 40);
let p = 44;
for (const x of parts) for (const s of x) { wav.writeInt16LE(Math.round(32767 * Math.max(-1, Math.min(1, s))), p); p += 2; }
const file = join(mkdtempSync(join(tmpdir(), "truck-")), "truck.wav");
writeFileSync(file, wav);
execFileSync("afconvert", ["-f", "flac", "-d", "flac", file, "public/sound/level-kit/truck.flac"]);
console.log(JSON.stringify(table));
