// node --experimental-transform-types scripts/obrii-posters.mjs
// Reprint only the photo posters (ride, quiet) inside cabin.glb's atlas, so the
// family prints need not be supplied again. A full obrii-cabin.mjs run draws
// the same plates.
import { readFileSync, writeFileSync } from "node:fs";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { editions, loadPosterPhotos, posterPhotos, printPoster } from "./obrii-collection.mjs";

const file = new URL("../public/3d-models/obrii/cabin.glb", import.meta.url);
const glb = readFileSync(file);
const jsonLength = glb.readUInt32LE(12);
const doc = JSON.parse(glb.toString("utf8", 20, 20 + jsonLength));
const binStart = 20 + jsonLength + 8;
const bin = glb.subarray(binStart, binStart + glb.readUInt32LE(20 + jsonLength));
const views = doc.bufferViews.map(v => bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength));

const imageView = doc.images[0].bufferView;
const atlas = await loadImage(views[imageView]);
const sheet = createCanvas(atlas.width, atlas.height), c = sheet.getContext("2d");
c.drawImage(atlas, 0, 0);
const photos = await loadPosterPhotos();
editions.forEach(([name, , , , h], i) => {
  if (!posterPhotos[name]) return;
  // As collection(): drawn at twice the size, then a light print grain.
  const x = 6 + i * 340, y = 5, w = 332;
  const src = createCanvas(w * 2, h * 2), ctx = src.getContext("2d");
  ctx.scale(2, 2);
  printPoster(ctx, i, photos);
  c.drawImage(src, x, y, w, h);
  const img = c.getImageData(x, y, w, h);
  for (let k = 0; k < img.data.length; k += 4) {
    const d = (Math.random() + Math.random() - 1) * 4;
    for (let j = 0; j < 3; j++) img.data[k + j] += d;
  }
  c.putImageData(img, x, y);
  console.log("printed", name);
});
views[imageView] = sheet.toBuffer("image/webp", 80);

// Repack the binary chunk with the new image, 4-byte aligned.
const parts = [];
let offset = 0;
doc.bufferViews.forEach((v, i) => {
  v.byteOffset = offset;
  v.byteLength = views[i].length;
  const pad = (4 - views[i].length % 4) % 4;
  parts.push(views[i], Buffer.alloc(pad));
  offset += views[i].length + pad;
});
const body = Buffer.concat(parts);
doc.buffers[0].byteLength = body.length;
let json = Buffer.from(JSON.stringify(doc));
json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + json.length + 8 + body.length, 8);
const chunk = (data, type) => { const h = Buffer.alloc(8); h.writeUInt32LE(data.length, 0); h.writeUInt32LE(type, 4); return Buffer.concat([h, data]); };
writeFileSync(file, Buffer.concat([header, chunk(json, 0x4e4f534a), chunk(body, 0x004e4942)]));
console.log("cabin.glb", glb.length, "→", 12 + 8 + json.length + 8 + body.length);
