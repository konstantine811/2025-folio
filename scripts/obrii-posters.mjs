// node --experimental-transform-types scripts/obrii-posters.mjs
// Reprint only the photo posters (ride, quiet) inside cabin.glb's atlas, so the
// family prints need not be supplied again. A full obrii-cabin.mjs run draws
// the same plates.
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { readGlb, writeGlb } from "./glb-pack.mjs";
import { editions, loadPosterPhotos, posterPhotos, printPoster } from "./obrii-collection.mjs";

const file = new URL("../public/3d-models/obrii/cabin.glb", import.meta.url);
const { doc, views, size } = readGlb(file);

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

console.log("cabin.glb", size, "→", writeGlb(file, doc, views));
