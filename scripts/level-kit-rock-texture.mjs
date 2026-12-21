// Bake one seamless, linear-data tile for all the procedural formations.
// Run with node scripts/level-kit-rock-texture.mjs from the project root.
import { createCanvas } from "@napi-rs/canvas";
import { writeFileSync } from "node:fs";

const size = 768;
const canvas = createCanvas(size, size);
const ctx = canvas.getContext("2d");
const pixels = ctx.createImageData(size, size);
let seed = 1182;
const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
const wrap = (x, n) => ((x % n) + n) % n;
const mix = (a, b, t) => a + (b - a) * t;
const smooth = t => t * t * (3 - 2 * t);
const lut = Float32Array.from({length: size*size}, () => random() - .5);
function noise(x, y, n, m = n) {
  const u = x*n, v = y*m;
  const i = Math.floor(u), j = Math.floor(v);
  const a = smooth(u-i), b = smooth(v-j);
  const at = (p, q) => lut[wrap(p,n)+size*wrap(q,m)];
  return mix(mix(at(i,j), at(i+1,j), a), mix(at(i,j+1), at(i+1,j+1), a), b);
}

// Voronoi vein network, broken up by softer patches of the underlying rock.
function seam(x, y, n) {
  let first = Infinity, second = Infinity;
  for (let i = Math.floor(x*n)-1; i<=Math.floor(x*n)+1; i++) {
    for (let j = Math.floor(y*n)-1; j<=Math.floor(y*n)+1; j++) {
      const k = wrap(i,n)+size*wrap(j,n);
      const d = (x*n-i-.5-lut[k]*.89)**2 + (y*n-j-.5-lut[k+160]*.89)**2;
      if (d < first) { second = first; first = d; }
      else if (d < second) second = d;
    }
  }
  return Math.max(0, 1-(Math.sqrt(second)-Math.sqrt(first))*19);
}

for (let i=0; i<size*size; i++) {
  const x = (i%size)/size, y = Math.floor(i/size)/size;
  const grain = random()-.5;
  const micro = noise(x,y,128)*.42 + noise(x,y,256)*.34 + noise(x,y,512)*.22 + grain*.24;
  const warp = noise(x,y,8)*.016 + noise(x,y,32)*.005 + micro*.004;
  const u = x+noise(y,x,6)*.023+micro*.006, v = y+warp;
  const bed = noise(u,v,6,64)*.6 + noise(u,v,14,256)*.4;
  const patch = noise(u,v,5)*.54 + noise(u,v,16)*.4 + noise(x,y,43)*.29 + micro*.61;
  const cracks = seam(u,v,6)*Math.max(0, .65+patch*2) + seam(u,v,17)*Math.max(0, .28-patch);
  const vein = Math.max(0, 1-Math.abs(noise(u,v,7,24)) * 24) * Math.max(0,.45+patch);
  const k = i*4;
  pixels.data[k] = 255*(.5 + micro*.56 + bed*.3 + patch*.16 - cracks*.35 - vein*.2);
  pixels.data[k+1] = 255*(.5 + patch);
  pixels.data[k+2] = 255*(1 - cracks - vein*.86);
  pixels.data[k+3] = 255;
}
ctx.putImageData(pixels,0,0);
writeFileSync("public/textures/rock-strata.webp",canvas.toBuffer("image/webp", 94));
