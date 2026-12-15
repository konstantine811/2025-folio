// Turns an ElevenLabs ambient music take into the deck's seamless hull bed.
//
//   node scripts/obrii-hull-loop.mjs <take.wav> [seconds=48]
//
// The take must be 16-bit PCM WAV (afconvert -f WAVE -d LEI16@24000 -c 2 …).
// Skips the fade-in, takes a steady stretch, folds its tail into its head with
// an equal-power crossfade, levels it and writes public/sound/obrii/hull.m4a.
//
// AAC adds encoder priming and padding, so a plain loop would click or gap.
// The file carries PAD seconds of the loop's own tail before it and of its head
// after it; DeckAudio loops exactly LOOP seconds from PAD on, which stays
// seamless whether or not a browser trims the priming.
const PAD = .3;
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [input, secondsArg] = process.argv.slice(2);
if (!input) throw new Error("usage: node scripts/obrii-hull-loop.mjs <take.wav> [seconds]");
const wav = readFileSync(input);

function chunk(id) {
  for (let at = 12; at < wav.length - 8; at += 8 + wav.readUInt32LE(at + 4) + (wav.readUInt32LE(at + 4) & 1)) {
    if (wav.toString("ascii", at, at + 4) === id) return { at: at + 8, size: wav.readUInt32LE(at + 4) };
  }
  throw new Error("no " + id + " chunk");
}
const fmt = chunk("fmt ");
const channels = wav.readUInt16LE(fmt.at + 2), rate = wav.readUInt32LE(fmt.at + 4), bits = wav.readUInt16LE(fmt.at + 14);
if (bits !== 16) throw new Error("expected 16-bit PCM");
const data = chunk("data");
const frames = Math.floor(data.size / 2 / channels);
const sample = (i, c) => wav.readInt16LE(data.at + 2 * (i * channels + c)) / 32768;

// Start after the take's fade-in; leave its fade-out alone.
const skip = Math.round(4 * rate);
const fade = Math.round(6 * rate);
const length = Math.min(Math.round(Number(secondsArg ?? 48) * rate), frames - skip - fade - Math.round(3 * rate));
if (length < fade * 3) throw new Error("take too short for a loop");

const out = Array.from({ length: channels }, () => new Float32Array(length));
for (let c = 0; c < channels; c++) {
  for (let i = 0; i < length; i++) {
    const head = sample(skip + i, c);
    if (i < fade) {
      // The loop's end runs into frame `length`, which is where the fade starts:
      // fade out that continuation over the head, equal power.
      const t = i / fade;
      out[c][i] = head * Math.sin(t * Math.PI / 2) + sample(skip + length + i, c) * Math.cos(t * Math.PI / 2);
    } else out[c][i] = head;
  }
}

// Level to a quiet bed (-23 dBFS RMS, a touch above the old drone).
let power = 0, peak = 0;
for (const ch of out) for (const v of ch) { power += v * v; peak = Math.max(peak, Math.abs(v)); }
const rms = Math.sqrt(power / (length * channels));
const gain = Math.min(.0708 / rms, .89 / peak);

const pad = Math.round(PAD * rate), total = length + 2 * pad;
const body = Buffer.alloc(total * channels * 2);
for (let i = 0; i < total; i++) {
  const at = (i - pad + length) % length;
  for (let c = 0; c < channels; c++) {
    body.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(out[c][at] * gain * 32767))), 2 * (i * channels + c));
  }
}
const header = Buffer.alloc(44);
header.write("RIFF", 0); header.writeUInt32LE(36 + body.length, 4); header.write("WAVE", 8);
header.write("fmt ", 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(channels, 22);
header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * channels * 2, 28); header.writeUInt16LE(channels * 2, 32); header.writeUInt16LE(16, 34);
header.write("data", 36); header.writeUInt32LE(body.length, 40);
const loop = join(mkdtempSync(join(tmpdir(), "hull-")), "hull.wav");
writeFileSync(loop, Buffer.concat([header, body]));
execFileSync("afconvert", ["-f", "m4af", "-d", "aac", "-b", "64000", loop, "public/sound/obrii/hull.m4a"]);
console.log(`hull.m4a: loop ${(length / rate).toFixed(2)} s + ${PAD} s pads, ${channels} ch @ ${rate} Hz, gain ${gain.toFixed(2)}, rms ${(20 * Math.log10(rms * gain)).toFixed(1)} dBFS`);
