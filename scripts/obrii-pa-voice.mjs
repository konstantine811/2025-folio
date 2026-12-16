// Voices the ship PA lines with ElevenLabs. Node 23.6+.
//   ELEVENLABS_API_KEY=… node scripts/obrii-pa-voice.mjs [--voice <id>] [--model <id>] [--force] [--list]
// The key may also sit in .env.local or .env as ELEVENLABS_API_KEY=… (git-ignored).
// Raw 24 kHz PCM goes to outputs/obrii/audio/originals/pa/<line>.pcm; existing
// takes are kept unless --force, so re-runs spend no credits. Then run
// scripts/obrii-life-sounds.mjs, which puts the takes through the ceiling horn.
import { paLines } from "../src/components/page-partials/pages/experimental/three-scenes/demo-scenes/obrii/ship/ship-announcements.ts";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf("--" + name);
  return i >= 0 ? args[i + 1] : fallback;
};
function apiKey() {
  if (process.env.ELEVENLABS_API_KEY) return process.env.ELEVENLABS_API_KEY.trim();
  for (const file of [".env.local", ".env"]) {
    if (!existsSync(file)) continue;
    const line = readFileSync(file, "utf8").split("\n").find(l => l.startsWith("ELEVENLABS_API_KEY="));
    if (line) return line.slice("ELEVENLABS_API_KEY=".length).trim().replace(/^["']|["']$/g, "");
  }
}
const key = apiKey();
if (!key) {
  console.error("No ELEVENLABS_API_KEY in the environment, .env.local or .env");
  process.exit(1);
}
const headers = { "xi-api-key": key };

if (args.includes("--list")) {
  const res = await fetch("https://api.elevenlabs.io/v1/voices", { headers });
  if (!res.ok) throw Error(`voices: ${res.status} ${await res.text()}`);
  for (const v of (await res.json()).voices) {
    console.log(v.voice_id, "·", v.name, "·", v.category, "·", Object.values(v.labels ?? {}).join(", "));
  }
  process.exit(0);
}

// A calm, clear announcer. Override with --voice for any voice in the library.
const voice = option("voice", process.env.ELEVENLABS_PA_VOICE ?? "21m00Tcm4TlvDq8ikWAM");
const model = option("model", "eleven_multilingual_v2");
const dir = "outputs/obrii/audio/originals/pa";
mkdirSync(dir, { recursive: true });

for (const [line, text] of Object.entries(paLines)) {
  const out = `${dir}/${line}.pcm`;
  if (existsSync(out) && !args.includes("--force")) {
    console.log("keep", line);
    continue;
  }
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=pcm_24000`, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json", accept: "audio/pcm" },
    body: JSON.stringify({
      text, model_id: model, language_code: model.includes("multilingual") ? undefined : "uk",
      voice_settings: { stability: .62, similarity_boost: .8, style: .1, use_speaker_boost: true, speed: .94 },
    }),
  });
  if (!res.ok) throw Error(`${line}: ${res.status} ${await res.text()}`);
  writeFileSync(out, Buffer.from(await res.arrayBuffer()));
  console.log("voiced", line);
}
writeFileSync(`${dir}/voice.json`, JSON.stringify({ voice, model }, null, 2) + "\n");
