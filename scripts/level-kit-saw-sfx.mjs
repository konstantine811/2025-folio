// node --env-file=.env.local scripts/level-kit-saw-sfx.mjs
// One paid generation per missing take. Cache the raw PCM before processing.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const key = process.env.ELEVENLABS_API_KEY?.trim();
const dir = "outputs/level-kit/saw-originals";
const rate = 24000;
const takes = {
  idle: [3.5, true, "Professional field recording, a single real 60cc petrol chainsaw already running at low idle, close microphone. Uneven two stroke exhaust putter, low throaty pulses and faint loose chain chatter, subtle natural variation. Steady idle throughout, no throttle, no start or stop."],
  drive: [2.5, true, "Close dry field recording of a single real 60cc gasoline chainsaw held at high RPM under light load. Steady full throttle two stroke growl, sharp buzzing steel chain whirring along the bar, rich raspy harmonics. Already at speed from the first instant, stable pitch throughout."],
  bite: [0.7, false, "Close Foley, one abrupt heavy slicing impact into a wet fibrous watermelon wrapped in thick canvas. Sharp initial crunch, brief coarse ripping rasp with a wet splash, stopping quickly. Immediate onset."],
  metal: [0.7, false, "Close Foley of a spinning chain striking a steel plate once. Immediate sharp metallic bite, a short burst of chattering grinding teeth and scattered bright metal ticks, fast decay."],
};

mkdirSync(dir, { recursive: true });
for (const [name, [duration_seconds, loop, prompt]] of Object.entries(takes)) {
  const raw = dir + "/" + name + ".pcm";
  if (!existsSync(raw)) {
    if (!key) throw Error("Add ELEVENLABS_API_KEY to .env.local");
    const res = await fetch("https://api.elevenlabs.io/v1/sound-generation?output_format=pcm_24000", {
      method: "POST",
      headers: { "xi-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({
        text: prompt + " Isolated sound effect, no ambience, music, voices or reverb.",
        duration_seconds, loop, prompt_influence: 0.48, model_id: "eleven_text_to_sound_v2",
      }),
    });
    if (!res.ok) {
      const detail = (await res.json().catch(() => ({}))).detail;
      throw Error(name + " HTTP " + res.status + " " + (detail?.status ?? ""));
    }
    const data = Buffer.from(await res.arrayBuffer());
    if (data.length < rate * duration_seconds || data.length % 2) throw Error("Invalid audio for " + name);
    writeFileSync(raw, data);
  }

  const pcm = readFileSync(raw);
  const samples = Float32Array.from(new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2), x => x / 32768);
  const peak = samples.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
  const rms = Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);
  if (rms < 0.0001) throw Error("Silent take: " + name);
  const gain = Math.min(0.92 / peak, 0.19 / rms);
  const start = loop ? 0 : Math.max(0, samples.findIndex(v => Math.abs(v) > peak * 0.14) - 144);
  const crossfade = loop ? Math.round(0.04 * rate) : 0;
  const count = samples.length - start - crossfade;
  const wav = Buffer.alloc(44 + count * 2);
  wav.write("RIFF"); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++) {
    let v = samples[start + i];
    if (i < crossfade) {
      const t = i / crossfade;
      v = v * t + samples[count + i] * (1 - t);
    }
    if (!loop) v *= Math.min(1, i / 48, (count - i) / 600);
    wav.writeInt16LE(Math.round(v * gain * 32767), 44 + i * 2);
  }
  writeFileSync("public/sound/level-kit/saw-" + name + ".wav", wav);
  console.log(name, (count / rate).toFixed(3), "seconds, RMS", (rms * gain).toFixed(3));
}
