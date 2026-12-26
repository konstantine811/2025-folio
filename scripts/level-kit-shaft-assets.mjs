// Offline only. Rebuild the rock scans and hanged workers of the lift shaft:
// CC0 scans from Poly Haven, thinned into a near and a far version in Blender.
//
//   node scripts/level-kit-shaft-assets.mjs
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const cache = process.argv[2] ?? mkdtempSync(join(tmpdir(), "shaft-"));
const save = async (url, path) => {
  if (existsSync(path)) return;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, Buffer.from(await (await fetch(url)).arrayBuffer()));
};
for (const name of ["namaqualand_cliff_01", "mountainside"]) {
  const { gltf } = await (await fetch("https://api.polyhaven.com/files/" + name)).json();
  const file = gltf["2k"].gltf;
  await save(file.url, join(cache, name, name + ".gltf"));
  await Promise.all(Object.entries(file.include).map(([path, f]) => save(f.url, join(cache, name, path))));
}
const log = execFileSync("/Applications/Blender.app/Contents/MacOS/Blender", ["-b", "--factory-startup", "--python", "scripts/blender/shaft_assets.py", "--",
  cache, resolve("public/3d-models/obrii/pilot.glb"), resolve("public/3d-models/greenhouse-9/shaft.glb")], { encoding: "utf8" });
console.log(log.match(/^MESH.*$/gm)?.join("\n"));

// The grey tile for the arches, bridges and dripstone.
const tile = join(cache, "rock_face_03.jpg");
await save("https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/rock_face_03/rock_face_03_diff_1k.jpg", tile);
const image = await loadImage(tile), n = 1024, canvas = createCanvas(n, n), ctx = canvas.getContext("2d");
ctx.drawImage(image, 0, 0, n, n);
const pixels = ctx.getImageData(0, 0, n, n), { data } = pixels;
const grey = Float32Array.from({ length: n * n }, (_, i) => .3 * data[i * 4] + .59 * data[i * 4 + 1] + .11 * data[i * 4 + 2]);
const order = grey.slice().sort(), low = order[Math.floor(.02 * n * n)], high = order[Math.floor(.98 * n * n)];
grey.forEach((v, i) => data.fill(Math.max(0, Math.min(255, 255 * (v - low) / (high - low))), i * 4, i * 4 + 3));
ctx.putImageData(pixels, 0, 0);
writeFileSync("public/textures/greenhouse-9/shaft-rock.webp", await canvas.encode("webp", 78));
