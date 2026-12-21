// Run with node scripts/obrii-stream.mjs after rebuilding the source GLBs.
// Requires cwebp. Keep the original geometry, triangle order, skin and clips.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import meshoptimizer from "meshoptimizer";

const { MeshoptEncoder: encoder, MeshoptDecoder: decoder } = meshoptimizer;
await Promise.all([encoder.ready, decoder.ready]);
const dir = new URL("../public/3d-models/obrii/", import.meta.url);
const out = new URL("stream/", dir);
mkdirSync(out, { recursive: true });
const codec = "EXT_meshopt_compression";
const webp = "EXT_texture_webp";
const align = n => (n + 3) & ~3;

for (const name of ["deck", "pilot", "cabin"]) {
  const glb = readFileSync(new URL(name + ".glb", dir));
  const length = glb.readUInt32LE(12);
  const model = JSON.parse(glb.toString("utf8", 20, 20 + length));
  const binary = glb.subarray(28 + length);
  const parts = [];
  let offset = 0;
  const indices = new Set(model.meshes.flatMap(mesh => mesh.primitives.map(p => p.indices)));
  const lookup = new Map();
  model.accessors.forEach((a, i) => {
    if (a.bufferView != null && !lookup.has(a.bufferView)) lookup.set(a.bufferView, { ...a, index: indices.has(i) });
  });
  for (const [id, view] of model.bufferViews.entries()) {
    const start = view.byteOffset ?? 0;
    let data = binary.subarray(start, start + view.byteLength);
    const imageIndex = model.images.findIndex(image => image.bufferView === id);
    if (imageIndex !== -1) {
      const image = model.images[imageIndex];
      const ext = image.mimeType.split("/")[1];
      const file = name + "-" + imageIndex + "." + ext;
      writeFileSync(new URL(file, out), data);
      const width = name === "deck" ? [768, 384, 576][imageIndex] : 512;
      data = execFileSync("cwebp", ["-quiet", "-resize", String(width), "0", "-q", "75", "-o", "-", "--", "-"], { input: data });
      for (const texture of model.textures) {
        if ((texture.source ?? texture.extensions?.[webp].source) !== imageIndex) continue;
        delete texture.source;
        texture.extensions = { [webp]: { source: imageIndex } };
        texture.name = file;
      }
      image.mimeType = "image/webp";
      view.byteLength = data.length;
    }
    const attr = lookup.get(id);
    if (attr && attr.count && view.byteLength === attr.count * (view.byteStride ?? view.byteLength / attr.count)) {
      const stride = view.byteLength / attr.count;
      // INDICES preserves the exact winding and first vertex, including the
      // triangle offsets used to replace baked props in fitCollection().
      const mode = attr.index ? "INDICES" : "ATTRIBUTES";
      if (stride % 4 === 0 || (attr.index && stride === 2)) {
        const packed = encoder.encodeGltfBuffer(data, attr.count, stride, mode);
        if (packed.length + 100 < data.length) {
          const decoded = Buffer.alloc(data.length);
          decoder.decodeGltfBuffer(decoded, attr.count, stride, packed, mode);
          assert.ok(decoded.equals(data), name + " view " + id);
          view.buffer = 1;
          view.extensions = { [codec]: { buffer: 0, byteOffset: offset, byteLength: packed.length, byteStride: stride, count: attr.count, mode } };
          data = packed;
        }
      }
    }
    if (view.buffer === 0) view.byteOffset = offset;
    parts.push(data, Buffer.alloc(align(data.length) - data.length));
    offset += align(data.length);
  }
  model.buffers = [{ byteLength: offset }, { byteLength: binary.length, extensions: { [codec]: { fallback: true } } }];
  for (const key of ["extensionsUsed", "extensionsRequired"]) {
    model[key] = [...new Set([...(model[key] ?? []), codec, webp])];
  }
  const json = Buffer.from(JSON.stringify(model));
  const header = Buffer.alloc(20);
  const bin = Buffer.alloc(8);
  header.write("glTF");
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + align(json.length) + offset, 8);
  header.writeUInt32LE(align(json.length), 12);
  header.write("JSON", 16);
  bin.writeUInt32LE(offset, 0);
  bin.write("BIN", 4);
  const result = Buffer.concat([header, json, Buffer.alloc(align(json.length) - json.length, 32), bin, ...parts]);
  writeFileSync(new URL(name + ".glb", out), result);
  console.info(name, glb.length, "=>", result.length);
}
