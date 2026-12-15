// Offline, repeatable single-channel wear map. Encode as grey YUV with libwebp.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const size = 512;
const map = new Float32Array(size * size).fill(88);
const wrap = i => (i + size) % size;
let seed = 30183;
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
}
const smooth = t => t * t * (3 - 2 * t);
const mix = (a, b, f) => a + (b - a) * f;

for (let cells = 4; cells <= size; cells *= 2) {
  const values = Float32Array.from({ length: cells * cells }, () => random() - .5);
  const at = (x, y) => values[(y % cells) * cells + (x % cells)];
  const gain = cells <= 16 ? 43 : 15;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x * cells / size, v = y * cells / size;
    const a = Math.floor(u), b = Math.floor(v);
    const dx = smooth(u - a), dy = smooth(v - b);
    map[y * size + x] += gain * mix(
      mix(at(a, b), at(a + 1, b), dx), mix(at(a, b + 1), at(a + 1, b + 1), dx), dy,
    );
  }
}

function stroke(x, y, angle, length, bend, amount) {
  for (let k = 0; k < length; k += .5) {
    const value = amount * Math.sin(Math.PI * k / length) * (.31 + .46 * random());
    const a = Math.floor(x), b = Math.floor(y);
    for (const u of [a, a + 1]) for (const v of [b, b + 1]) {
      map[wrap(v) * size + wrap(u)] += value * (1 - Math.abs(u - x)) * (1 - Math.abs(v - y));
    }
    x += .5 * Math.cos(angle);
    y += .5 * Math.sin(angle);
    angle += bend;
  }
}
// Small arcs left by cleaning, then clusters of fine scuffs and a little dust.
for (let i = 0; i < 13; i++) {
  const x = size * random(), y = size * random(), angle = random() * 6.28;
  for (let j = 0; j < 25; j++) {
    const shift = random() * 46;
    stroke(x - Math.sin(angle) * shift, y + Math.cos(angle) * shift,
      angle, 45 + random() * 120, .003, random() * 63 - 26);
  }
}
for (let i = 0; i < 86; i++) {
  const x = size * random(), y = size * random(), angle = random() * 6.28;
  const count = 1 + Math.floor(4 * random());
  for (let j = 0; j < count; j++) {
    stroke(x + random() * 13, y + random() * 9, angle + random() * .13,
      5 + 52 * random() ** 3, .0006, 60 + random() * 133);
  }
}
for (let i = 0; i < 1150; i++) map[Math.floor(random() * map.length)] += 88 * random();

const yuv = Buffer.alloc(size * size * 1.5, 128);
for (let i = 0; i < map.length; i++) yuv[i] = Math.round(Math.max(16, Math.min(235, 16 + map[i] * .86)));
const path = fileURLToPath(new URL("../public/3d-models/obrii/laminate.webp", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "obrii-glass-"));
const raw = join(dir, "wear.yuv");
writeFileSync(raw, yuv);
try {
  execFileSync("cwebp", ["-quiet", "-q", "76", "-m", "6", "-s", String(size), String(size), raw, "-o", path]);
} finally {
  unlinkSync(raw);
  rmdirSync(dir);
}
