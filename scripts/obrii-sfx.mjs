// Generates interface sound effects with ElevenLabs Sound Effects. Node 23.6+.
//   node scripts/obrii-sfx.mjs [--force] [--only trace]
// The key comes from ELEVENLABS_API_KEY, or .env.local / .env (git-ignored).
// Raw 24 kHz PCM goes to outputs/obrii/audio/originals/sfx/<name>.pcm; existing
// takes are kept unless --force, so re-runs spend no credits. Then run
// scripts/obrii-life-sounds.mjs, which trims, levels and packs them into life.flac.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : undefined;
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

// The globe in the window: a country's border draws itself in light (~0.8 s).
// Three takes of one idea, so sweeping across Europe never repeats a sample.
const trace =
  "Subtle premium sci-fi holographic interface sound: a thin line of light tracing the outline of a country " +
  "on a glass map. Soft airy shimmer rising in pitch, delicate crystalline digital sparkles running along it, " +
  "ending in a gentle soft confirmation chime. Clean, close, quiet, elegant, no bass boom, no whoosh, no music.";
export const effects = {
  "trace-1": { text: trace, seconds: 1.1 },
  "trace-2": { text: trace + " Slightly brighter and quicker.", seconds: 1.1 },
  "trace-3": { text: trace + " Slightly warmer and softer.", seconds: 1.1 },
};

const dir = "outputs/obrii/audio/originals/sfx";
mkdirSync(dir, { recursive: true });
for (const [name, { text, seconds }] of Object.entries(effects)) {
  if (only && !name.startsWith(only)) continue;
  const file = `${dir}/${name}.pcm`;
  if (existsSync(file) && !args.includes("--force")) {
    console.log("keep", name);
    continue;
  }
  const res = await fetch("https://api.elevenlabs.io/v1/sound-generation?output_format=pcm_24000", {
    method: "POST",
    headers: { "xi-api-key": key, "content-type": "application/json" },
    body: JSON.stringify({ text, duration_seconds: seconds, prompt_influence: .55 }),
  });
  if (!res.ok) throw Error(`${name}: ${res.status} ${await res.text()}`);
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  console.log("made", name);
}
writeFileSync(`${dir}/effects.json`, JSON.stringify(effects, null, 2));
