import { createNoise2D } from "simplex-noise";
import type { Vec3 } from "../level.types";

/** The basin, in metres. The same sampler places landmarks and builds the
 * worker's collision/render grid, including the pitches at both bridgeheads. */
export const GLACIER_SIZE: Vec3 = [360, 50, 448];
export const GLACIER_LAKE = { x: 6, z: -76, rx: 44, rz: 34 };
const { sin, cos, abs, hypot, max, min } = Math;
let seed = 17563;
const noise = createNoise2D(() => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296));
function rise(from: number, to: number, n: number) {
  const t = max(0, min(1, (n - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

export function glacierHeight(x: number, z: number) {
  const drift = noise(x * .038, z * .034);
  const weather = noise(x * .015, z * .013);
  const hill = (cx: number, cz: number, rx: number, rz: number) =>
    1 - rise(.08, 1, hypot((x - cx) / rx, (z - cz) / rz));
  let h = drift * .62 + weather * 1.9 + noise(x * .102, z * .088) * .19;
  h += 2.9 * cos(.051 * x + .025 * z) + 1.6 * sin(.066 * z + drift * .21);
  // A wind-scoured throat that opens abruptly into a glacial cirque.
  const throat = rise(88, 137, z);
  const edge = abs(x - sin(z * .103) * 1.8) - 8 - 11 * (1 - throat) - 1.8 * drift;
  h += (rise(-6, 8, edge) * 3.5 + rise(5, 23, edge) * (45 + 12 * weather)) * throat;
  h += 6 * hill(0, 171, 24, 72) + 6 * hill(-32, 69, 25, 33) + 11 * hill(35, 61, 30, 42);
  // The western snow ramp overlooks the low road. A melt channel cuts
  // through the ridge under the span, accessible from both ends.
  h += 29 * hill(-91, 4, 63, 101) + 15 * hill(-92, -88, 62, 63);
  h += (29 - h) * hill(-89, 3, 11, 11);
  const cut = 1 - rise(6, 22, abs(z + 39));
  h -= cut * 16 * rise(-142, -102, x) * (1 - rise(-69, -34, x));
  const sill = (1 - rise(4, 18, abs(x + 88))) * (1 - rise(2, 21, abs(z + 39) - 14));
  h += (17 - h) * sill * rise(9, 14, abs(z + 39));
  // A diagonal snow tongue connects the plateau to the west end of the cut.
  const descent = (1 - rise(4, 21, abs(x + 111 - .42 * z))) * rise(-47, -30, z) * (1 - rise(4, 24, z));
  h += (14 + z * .54 - h) * descent;
  // Smooth the grotto floor, bank up its outside, and round off the tarn.
  h += 13 * hill(67, 0, 24, 51) + 9 * hill(118, -66, 43, 60) + 12 * hill(64, -124, 56, 32);
  h *= rise(.28, 1, hypot((x - 99) / 24, (z - 6) / 55));
  const { x: cx, z: cz, rx, rz } = GLACIER_LAKE;
  const lake = hypot((x - cx) / rx, (z - cz) / rz);
  h += (-3.6 - h) * (1 - rise(.97, 1.51, lake));
  h += 22 * hill(0, -165, 82, 65) + 7 * hill(-67, -142, 30, 40);
  h += (21 - h) * (1 - rise(12, 29, hypot(x, z + 165)));
  // The edge turns into an unscalable rim inside the last row of samples.
  const rim = max(abs(x) - 142, abs(z) - 183) + 5 * weather + 1.3 * drift;
  h += (78 + 22 * weather + 6 * drift) * rise(-4, 26, rim);
  return h;
}
