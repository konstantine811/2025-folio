import { land, rows } from "./plot-land";

export type PlotShape = "terrain" | "globe" | "cube";
export type Motion = {
  time: number;
  rotation: number;
  x: number;
  y: number;
  hover: number;
  pulse: number;
};

const { sin, cos, exp, PI } = Math;
const tau = PI * 2;
export const aspect = 1.8;
export const stride = 5;
// One visible hemisphere (~4,100) or the stack (4,200 grid + 625 surface + 800 slice points).
export const capacity = 6000;

// A square grid viewed diagonally. Each successive diagonal lies closer
// to the camera, so the beads naturally occlude the rows behind them.
const divisions = 32;
function buildTerrain() {
  // Centre, height and falloff on each axis. Negative height carves the valley.
  const hills = [
    [.49, -.53, .49, 4.5, 7],
    [-.17, .09, .32, 2.5, 9],
    [.54, .23, -.18, 3.4, 10],
    [-1.5, 0, .22, 3, 3],
  ];
  const samples = [];
  for (let row = 0; row <= divisions * 2; row++) {
    const z = row / divisions - 1;
    for (let col = Math.max(0, row - divisions); col <= Math.min(divisions, row); col++) {
      const x = (col * 2 - row) * 1.69 / divisions;
      let h = 0, dx = 0, dz = 0;
      for (const [cx, cz, height, a, b] of hills) {
        const bump = height * exp(-a * (x - cx) ** 2 - b * (z - cz) ** 2);
        h += bump;
        dx -= 2 * a * (x - cx) * bump;
        dz -= 2 * b * (z - cz) * bump;
      }
      // Use the surface normal to light entire slopes as well as individual beads.
      const light = (.57 + .57 * dx - .31 * dz) / Math.hypot(1, dx, dz);
      const shade = Math.max(.09, Math.min(1, .13 + .91 * Math.max(0, light) + .42 * h - .26 * z - .16 * x));
      samples.push({ x, z, h, shade });
    }
  }
  return samples;
}

let terrain: ReturnType<typeof buildTerrain> | undefined;

export function terrainSamples() {
  return terrain ??= buildTerrain();
}

function drawTerrain(m: Motion, points: Float32Array) {
  const wave = sin(PI * m.pulse);
  let i = 0;
  for (const { x, z, h, shade } of terrainSamples()) {
    const px = x * (1 + z * .08) + z * (.32 + m.x * m.hover * .13);
    const py = h - .13 - z * (.72 + m.y * m.hover * .06);
    const distance = (m.hover || wave) && Math.hypot(px - m.x, py - m.y);
    const lift = m.hover && m.hover * exp(-3.6 * distance ** 2);
    const ring = wave && wave * exp(-15 * (distance - 2.5 * m.pulse) ** 2);
    points[i++] = px;
    points[i++] = py + (1 - py * py) * (lift * .09 + ring * .14
      + m.hover * .038 * sin(3 * x + 5 * z - m.time * 1.5));
    points[i++] = .0315 * (1 + .09 * z);
    points[i++] = Math.min(1, shade + .24 * lift + .32 * ring);
    points[i++] = Math.min(1, .51 * lift + .58 * ring);
  }
  return i / stride;
}

// Distribute the beads by parallel length so they don't bunch up at the poles.
function buildGlobe() {
  const bits = atob(land);
  const width = rows * 2;
  function isLand(col: number, row: number) {
    const index = row * width + (col + width) % width;
    return bits.charCodeAt(index >> 3) & (1 << (index & 7));
  }
  const samples = [];
  for (let row = 0; row < rows; row++) {
    const lat = PI * (.5 - (row + .5) / rows);
    const n = Math.round(width * cos(lat));
    for (let k = 0; k < n; k++) {
      const u = (k + .5) / n;
      const col = Math.floor(u * width);
      const lon = tau * (u - .5);
      const dry = isLand(col, row);
      const coast = dry && !(isLand(col - 1, row) && isLand(col + 1, row)
        && isLand(col, row + 1) && isLand(col, row - 1));
      samples.push({
        x: sin(lon) * cos(lat), y: sin(lat), z: cos(lon) * cos(lat),
        light: coast ? 1 : dry ? .73 : .16,
        radius: coast ? .021 : dry ? .018 : .012,
      });
    }
  }
  return samples;
}

let globe: ReturnType<typeof buildGlobe> | undefined;

export function globeSamples() {
  return globe ??= buildGlobe();
}

function drawGlobe(m: Motion, points: Float32Array) {
  const turn = -.07 + m.rotation + m.hover * m.x * .56;
  const tilt = .22 + m.hover * m.y * .42;
  const ct = cos(tilt), st = sin(tilt), cs = cos(turn), sn = sin(turn);
  const wave = sin(m.pulse * PI);
  let i = 0;
  for (const sample of globeSamples()) {
    const z = sample.z * cs - sample.x * sn;
    const depth = z * ct + sample.y * st;
    if (depth <= 0) continue;
    const x = sample.x * cs + sample.z * sn;
    const y = sample.y * ct - z * st;
    const sun = Math.max(0, .8 * y - .42 * x + .44 * depth);
    const rim = (1 - depth) ** 3;
    const distance = (m.hover || wave) && Math.hypot(x * .89 - m.x, y * .89 - m.y);
    const scan = wave && wave * exp(-50 * (distance - 2.6 * m.pulse) ** 2);
    const focus = m.hover && m.hover * exp(-6 * distance ** 2);
    const radius = .89 + .045 * scan;
    points[i++] = radius * x;
    points[i++] = radius * y;
    points[i++] = sample.radius + .005 * rim + .003 * scan;
    points[i++] = Math.min(1, sample.light * (.53 + .62 * sun) + rim * (.52 + .48 * sun) + .42 * scan + .18 * focus);
    points[i++] = .55 * focus + .45 * scan;
  }
  return i / stride;
}

// Upper wire mesh, a lower point sample of the same heights, then fading slices.
const cells = 14;
function buildLayers() {
  const samples = [];
  function height(x: number, z: number) {
    return .48 * exp(-7 * (x + .4) ** 2 - 12 * (z - .23) ** 2)
      + .32 * exp(-12 * (x - .32) ** 2 - 10 * (z + .1) ** 2)
      - .13 * exp(-18 * x * x - 7 * (z - .24) ** 2);
  }
  for (let layer = 6; layer >= 1; layer--) {
    const n = layer === 1 ? 24 : 40;
    for (let j = 0; j <= n; j++) {
      for (let k = 0; k <= n; k++) {
        if (layer > 1 && j && k && j < n && k < n) continue;
        const x = 2 * j / n - 1, z = 2 * k / n - 1;
        samples.push({ x, z, layer, h: layer === 1 ? height(x, z) * .50 : 0 });
      }
    }
  }
  // Interpolate along each grid edge to keep the same faceted silhouette
  // on Canvas and WebGPU, without a separate pipeline for lines.
  for (let j = 0; j <= cells; j++) {
    const a = 2 * j / cells - 1;
    for (let k = 0; k < cells; k++) {
      const b = 2 * k / cells - 1;
      const end = b + 2 / cells;
      const h0 = height(a, b), h1 = height(a, end);
      const v0 = height(b, a), v1 = height(end, a);
      for (let s = 0; s < 10; s++) {
        const f = s / 10;
        const p = b + (end - b) * f;
        samples.push({ x: a, z: p, layer: 0, h: h0 + (h1 - h0) * f });
        samples.push({ x: p, z: a, layer: 0, h: v0 + (v1 - v0) * f });
      }
    }
  }
  return samples;
}

let layers: ReturnType<typeof buildLayers> | undefined;
function drawLayers(m: Motion, points: Float32Array) {
  layers ??= buildLayers();
  const turn = PI / 4 + .22 * sin(m.rotation) + .2 * m.hover * m.x;
  const cs = cos(turn), sn = sin(turn);
  const wave = sin(m.pulse * PI);
  let i = 0;
  for (const { x, z, h, layer } of layers) {
    const depth = (x * sn + z * cs) / Math.SQRT2;
    const px = (x * cs - z * sn) * .98;
    const offset = layer ? .36 + .076 * (layer - 1) : 0;
    const py = .32 - offset - depth * (.46 + .025 * m.hover * m.y) + h;
    const distance = (m.hover || wave) && Math.hypot(px - m.x, py - m.y);
    const scan = wave && wave * exp(-22 * (distance - 2.8 * m.pulse) ** 2);
    const focus = m.hover && m.hover * exp(-5 * distance ** 2);
    // Let the rear of the stack fall into shadow under the relief.
    const light = layer === 0 ? .52 + .35 * h
      : layer === 1 ? .58 - .33 * Math.max(0, py + .18)
      : (.53 - .063 * layer) * Math.min(1, Math.max(0, .45 + depth * 4));
    points[i++] = px;
    points[i++] = py + (.39 - offset) * .14 * m.hover + (1 - py * py) * (.1 * focus + .12 * scan);
    points[i++] = layer === 0 ? .008 : layer === 1 ? .014 : .012;
    points[i++] = Math.min(1, light * (1 + .27 * depth + .6 * scan + .58 * focus));
    points[i++] = .7 * focus + .3 * scan;
  }
  return i / stride;
}

// Positions in half-heights, y up. Both backends consume the same small point buffer.
export function drawCloud(shape: PlotShape, m: Motion, points: Float32Array) {
  if (shape === "terrain") return drawTerrain(m, points);
  if (shape === "globe") return drawGlobe(m, points);
  return drawLayers(m, points);
}
