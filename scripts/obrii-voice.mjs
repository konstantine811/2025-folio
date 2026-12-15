// Master dry mono takes offline. Usage on macOS: node scripts/obrii-voice.mjs <directory of named .mp3 takes>
// Only the resulting speech clips ship. No additional audio context or live vocoder.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync, mkdirSync, mkdtempSync, unlinkSync, rmdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const rate = 24000, tau = Math.PI * 2;
const { sin, cos, exp } = Math;
const rms = a => Math.sqrt(a.reduce((s,x) => s + x*x, 0) / a.length);
const normalize = (a, level) => {
  const gain = level / Math.max(1e-6, rms(a));
  return a.map(x => x * gain);
};

function filter(input, hz, type, q = .707) {
  const w = tau * hz / rate, a = sin(w) / (2*q), c = cos(w);
  const b = type === "band" ? a : (1 + (type === "high" ? c : -c)) / 2;
  const d = type === "band" ? 0 : type === "high" ? -2 : 2;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return input.map(x => {
    const y = (b * (x + d*x1 + (d ? x2 : -x2)) + 2*c*y1 - (1-a)*y2) / (1+a);
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  });
}

function robot(dry) {
  // Slightly smaller speaker, with a dry consonant path for clarity.
  const speed = 1.147;
  const samples = new Float32Array(Math.floor((dry.length - 1) / speed));
  for (let i = 0; i < samples.length; i++) {
    const t = i*speed, k = Math.floor(t);
    samples[i] = dry[k] + (dry[k+1] - dry[k])*(t-k);
  }
  const voice = normalize(filter(filter(samples, 170, "high"), 7900, "low"), .145);
  const synth = new Float32Array(voice.length);
  // Envelope followers impose the speaker's vowels on a harmonic pulse.
  const carrier = new Float32Array(voice.length);
  let phase = 0;
  for (let i = 0; i < voice.length; i++) {
    phase += (178 + 6 * sin(i*.00054) + 20*exp(-i/3100)) / rate;
    carrier[i] = (phase % 1) * 2 - 1 + .23*sin(phase*tau*2.005);
  }
  for (let f = 190; f < 6400; f *= 1.22) {
    const band = filter(voice, f, "band", 4.8);
    const pulse = normalize(filter(carrier, f, "band", 4.8), .9);
    let amp = 0;
    for (let i = 0; i < voice.length; i++) {
      const x = Math.abs(band[i]);
      amp += (x - amp) * (x > amp ? .019 : .002);
      synth[i] += pulse[i] * amp;
    }
  }
  const vowels = normalize(synth, .145);
  const mix = voice.map((x,i) => {
    const t = i / rate;
    const mod = x * (.78 + .22*sin(tau*47*t)) + .48*vowels[i];
    return .77*Math.tanh(1.3 * (mod + .20*(voice[i-152] || 0) - .12*(voice[i-302] || 0)));
  });
  const clip = new Float32Array(mix.length + 3400);
  for (let i = 0; i < 2760; i++) {
    const t = i/rate, k = Math.max(0,t-.044);
    clip[i] = .08*(sin(tau*830*t)*exp(-t*65) + sin(tau*1245*k)*exp(-k*53));
  }
  clip.set(normalize(mix,.135), 3040);
  return clip;
}

function wav(samples) {
  const buf = Buffer.alloc(44 + samples.length*2);
  buf.write("RIFF"); buf.writeUInt32LE(buf.length-8, 4); buf.write("WAVEfmt ",8);
  buf.writeUInt32LE(16,16); buf.writeUInt16LE(1,20); buf.writeUInt16LE(1,22);
  buf.writeUInt32LE(rate,24); buf.writeUInt32LE(rate*2,28); buf.writeUInt16LE(2,32);
  buf.writeUInt16LE(16,34); buf.write("data",36); buf.writeUInt32LE(samples.length*2,40);
  samples.forEach((x,i) => buf.writeInt16LE(Math.round(32767*Math.max(-.94, Math.min(.94,x))),44+2*i));
  return buf;
}

const input = process.argv[2], out = process.argv[3] || "public/sound/obrii/pik";
if (!input) throw Error("Provide the path to the dry voice takes");
mkdirSync(out, { recursive: true });
const dir = mkdtempSync(join(tmpdir(),"pik-"));
const pcm = join(dir, "voice.wav");
for (const file of readdirSync(input).filter(f => /^[a-z]+\.mp3$/.test(f))) {
  execFileSync("afconvert", ["-f","WAVE","-d","LEI16@24000","-c","1",join(input,file),pcm]);
  const bytes = readFileSync(pcm), start = bytes.indexOf("data");
  if (start < 0) throw Error("Invalid WAVE input");
  const dry = Float32Array.from({ length: bytes.readUInt32LE(start+4)/2 }, (_,i) => bytes.readInt16LE(start+8+2*i) / 32768);
  writeFileSync(pcm, wav(robot(dry)));
  execFileSync("afconvert", ["-f","m4af","-d","aac","-b","56000","-q","110",pcm,join(out,file.replace(".mp3",".m4a"))]);
  unlinkSync(pcm);
}
rmdirSync(dir);
