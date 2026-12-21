// node scripts/level-kit-pain.mjs <directory of Freesound ID.wav files, mono PCM16 at 24 kHz>
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const rate = 24000;
const sources = new Map();
function read(id) {
  if (sources.has(id)) return sources.get(id);
  const b = readFileSync(join(process.argv[2], id + ".wav"));
  if (b.readUInt16LE(22) !== 1 || b.readUInt32LE(24) !== rate || b.readUInt16LE(34) !== 16) throw Error("Bad PCM " + id);
  const start = b.indexOf("data") + 8;
  const x = Float64Array.from(new Int16Array(b.buffer, b.byteOffset + start, b.readUInt32LE(start - 4) / 2), v => v / 32768);
  sources.set(id, x);
  return x;
}

// Different actors for ordinary hits. Keep the breath after long cries.
const grunts = [[547201], [547203], [547206], [547209]];
const hurt = [[413180, .02], [413181, .02], [413183, .02], [413185, .025]];
const yell = [[745726, .18, .99], [745726, 1.54, 2.39], [745726, 2.92, 3.72]];
const scream = [[745726, 4.33, 6.08], [745726, 6.49, 8.51]];
const death = [[554443, .06], [577033, .04]];
const banks = [
  [...grunts, ...yell, ...scream],
  [...hurt, [547208], ...death.slice(0, 1), [577033, .04, .82], ...scream],
  [[464486, .06], hurt[1], hurt[0], grunts[1], ...yell, ...death],
  [...grunts, ...yell, ...scream],
];

function sample(x, t) {
  const i = Math.floor(t);
  return (x[i] || 0) * (1 - (t - i)) + (x[i + 1] || 0) * (t - i);
}

function master([id, start = 0, end = Infinity], role, slot, take) {
  const x = read(id).slice(Math.round(start * rate), Math.round(end * rate));
  const y = new Float64Array(Math.round(rate * slot));
  const speed = [1, .905, .745, 1.04][role];
  let bass = 0, treble = 0;
  for (let i = 0; i < y.length; ++i) {
    const t = i / rate;
    const dry = sample(x, i * speed);
    let v = dry;
    if (role === 2) {
      // Two throat registers drifting apart, with a rough subharmonic.
      v = dry * (.73 + .17 * Math.sin(2 * Math.PI * 37 * t)) +
        .66 * sample(x, i * .56 - 335 + 6 * Math.sin(39 * t)) + .26 * sample(x, i * .91 - 160);
    } else if (role === 3) {
      // Distressed speaker with inharmonic sidebands and short casing resonances.
      const ring = Math.sin(2 * Math.PI * (81 + take * 3) * t + 4 * Math.sin(30 * t));
      v = (.39 + .84 * ring) * dry + .52 * (y[i - 97] || 0) - .32 * (y[i - 157] || 0);
    }
    bass += (v - bass) * (role === 3 ? .053 : .017);
    treble += (v - bass - treble) * (role === 2 ? .57 : .84);
    y[i] = treble;
  }
  // Match the loudest 50 ms, not the silence at the end of the slot.
  let power = 0, peak = 0;
  for (let i = 0; i < y.length; ++i) {
    power += y[i] ** 2 - (y[i - 1200] || 0) ** 2;
    peak = Math.max(peak, power);
  }
  if (peak < .01) throw Error("Empty take " + id);
  const gain = .32 / Math.sqrt(peak / 1200);
  return y.map((v, i) => {
    const fade = Math.min(1, i / 90, (y.length - 1 - i) / (rate * .085));
    return .93 * Math.tanh(v * gain) * Math.sin(fade * Math.PI / 2);
  });
}

const parts = banks.flatMap((bank, role) => bank.map((x, i) => master(x, role, i < 4 ? .6 : i < 7 ? 1.2 : 2.4, i)));
const size = parts.reduce((n, x) => n + x.length * 2, 0);
const file = Buffer.alloc(44 + size);
file.write("RIFF"); file.writeUInt32LE(size + 36, 4); file.write("WAVEfmt ", 8);
file.writeUInt32LE(16, 16); file.writeUInt16LE(1, 20); file.writeUInt16LE(1, 22);
file.writeUInt32LE(rate, 24); file.writeUInt32LE(2 * rate, 28);
file.writeUInt16LE(2, 32); file.writeUInt16LE(16, 34); file.write("data", 36); file.writeUInt32LE(size, 40);
let p = 44;
for (const part of parts) for (const v of part) {
  file.writeInt16LE(Math.round(32767 * v), p);
  p += 2;
}
writeFileSync("public/sound/level-kit/pain.wav", file);
