// node scripts/level-kit-chainsaw.mjs /path/to/chainsaw-01.wav
// Supply the losslessly decoded 48 kHz stereo PCM16 from chainsaw-01.mp3.
import { readFileSync, writeFileSync } from "node:fs";

const rate = 24000;
const sourceDir = "src/assets/level-kit-audio/";
function read(path, channels) {
  const b = readFileSync(path);
  const start = b.indexOf("data") + 8;
  if (start < 8 || b.readUInt16LE(20) !== 1 || b.readUInt16LE(22) !== channels ||
      b.readUInt32LE(24) !== channels * rate || b.readUInt16LE(34) !== 16) throw Error("Expected PCM16: " + path);
  const samples = new Int16Array(b.buffer, b.byteOffset + start, b.readUInt32LE(start - 4) / 2);
  const mono = new Float64Array(samples.length / channels);
  for (let i = 0; i < samples.length; i++) mono[Math.floor(i / channels)] += samples[i] / (32768 * channels);
  return mono;
}

function level(x, target) {
  const rms = Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
  if (!(rms > 0.0001)) throw Error("Silent source");
  return x.map(v => v * target / rms);
}

// Forward/backward Butterworth pair. Process the continuous recording
// before taking slices to keep the filters' startup transients out of loops.
function low(x, frequency, hz = rate) {
  const w = 2 * Math.PI * frequency / hz;
  const c = Math.cos(w), a = Math.sin(w) / Math.SQRT2, b = (1 - c) / 2;
  function pass(signal) {
    let p = 0, q = 0, u = 0, v = 0;
    return signal.map(sample => {
      const y = (b * (sample + 2 * p + q) + 2 * c * u - (1 - a) * v) / (1 + a);
      q = p; p = sample; v = u; u = y;
      return y;
    });
  }
  return pass(pass(x).reverse()).reverse();
}

function write(name, parts) {
  const length = parts.reduce((n, x) => n + x.length, 0);
  const wav = Buffer.alloc(44 + length * 2);
  wav.write("RIFF"); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(2 * rate, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36);
  wav.writeUInt32LE(length * 2, 40);
  let p = 44;
  for (const x of parts) for (const v of x) {
    wav.writeInt16LE(Math.round(31128 * Math.tanh(v)), p);
    p += 2;
  }
  writeFileSync("public/sound/level-kit/saw-" + name + ".wav", wav);
}

if (!process.argv[2]) throw Error("Pass the decoded chainsaw-01.wav as the first argument");
const raw = read(process.argv[2], 2);
if (Math.abs(raw.length / 48000 - 37.67) > 0.08) throw Error("Expected the 37.67 s chainsaw-01 recording");
const filtered = low(low(raw, 9400, 48000), 9400, 48000);
const motor = filtered.filter((_, i) => i % 2 === 0);
const exhaust = low(motor, 440), rumble = low(motor, 58), body = low(motor, 1440);
// Retain the 100–245 Hz engine pulses and some dry chain noise. Tame
// the narrow 700–780 Hz harmonic and the 2–3 kHz ringing at full revs.
const engine = motor.map((v, i) => 0.45 * v + 0.36 * body[i] + 1.18 * exhaust[i] - 1.99 * rumble[i]);
const take = (start, seconds) => engine.slice(Math.round(start * rate), Math.round((start + seconds) * rate));

function loop(parts, fadeSeconds) {
  const fade = Math.round(rate * fadeSeconds);
  return parts.map((part, i) => {
    const previous = parts[(i + parts.length - 1) % parts.length];
    return part.slice(0, -fade).map((s, j) => {
      if (j >= fade) return s;
      const angle = j / fade * Math.PI / 2;
      return s * Math.sin(angle) + previous[previous.length - fade + j] * Math.cos(angle);
    });
  });
}

write("idle", loop([level(take(1.94, 1.23), 0.18), level(take(13.67, 1.11), 0.17)], 0.14));
write("drive", loop([level(take(3.69, 1.28), 0.20), level(take(15.40, 2.32), 0.20)], 0.13));

// Three real pulls of the throttle followed by three engine run-downs.
// The gain of each take follows the recording including its acceleration.
write("revs", [3.18, 14.88, 30.10, 5.16, 19.18, 32.44].map(start => {
  const x = level(take(start, 0.56), 0.188);
  return x.map((v, i) => v * Math.min(1, i / 600, (x.length - i - 1) / 3500));
}));

// The dry impacts have no baked-in engine. A short rough, lower-RPM
// passage adds resistance under the chain before it picks up speed.
for (const metal of [false, true]) {
  const dry = read(sourceDir + (metal ? "steel.wav" : "wet.wav"), 1);
  const grit = low(dry, metal ? 2950 : 4050);
  const impact = level(dry.map((v, i) => 0.24 * v + 0.76 * grit[i]), 0.125);
  const load = level(take(21.01, 0.39), 0.18);
  const mix = impact.map((v, i) => {
    const strain = (load[i] ?? 0) * Math.max(0, 1 - i / load.length) ** 2;
    return (v + strain) * Math.min(1, i / 42, (impact.length - i - 1) / 640);
  });
  write(metal ? "metal" : "bite", [mix]);
}
