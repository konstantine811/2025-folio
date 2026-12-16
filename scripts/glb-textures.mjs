// node scripts/glb-textures.mjs <file.glb> [--max 512] [--quality 85]
// Downscale every embedded image larger than --max px on its long side, in
// place, keeping its format. A prop a few dozen pixels tall on screen needs no
// 2048² maps: each costs ~21 MB of video memory with mipmaps.
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { readGlb, writeGlb } from "./glb-pack.mjs";

const [file, ...flags] = process.argv.slice(2);
if (!file) throw Error("usage: glb-textures.mjs <file.glb> [--max 512] [--quality 85]");
const flag = (name, fallback) => Number(flags[flags.indexOf(name) + 1]) || fallback;
const max = flag("--max", 512), quality = flag("--quality", 85);

const { doc, views, size } = readGlb(file);
for (const image of doc.images ?? []) {
  if (image.bufferView === undefined) continue;
  const source = await loadImage(views[image.bufferView]);
  const scale = max / Math.max(source.width, source.height);
  if (scale >= 1) continue;
  const w = Math.round(source.width * scale), h = Math.round(source.height * scale);
  const canvas = createCanvas(w, h), c = canvas.getContext("2d");
  c.imageSmoothingQuality = "high";
  c.drawImage(source, 0, 0, w, h);
  const type = image.mimeType ?? "image/png";
  views[image.bufferView] = canvas.toBuffer(type, type === "image/png" ? undefined : quality);
  console.log(`${image.name ?? "image"}: ${source.width}×${source.height} → ${w}×${h}`);
}
console.log(`${file}: ${size} → ${writeGlb(file, doc, views)} bytes`);
