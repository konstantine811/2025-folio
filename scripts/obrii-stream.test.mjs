// Check the shipped files against the source assets without re-encoding them.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const dir = new URL("../public/3d-models/obrii/", import.meta.url);
function read(file) {
  const bytes = readFileSync(new URL(file, dir));
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  const length = bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.toString("utf8", 20, 20 + length));
  const binary = bytes.subarray(28 + length);
  function data(index) {
    const view = json.bufferViews[index];
    const packed = view.extensions?.EXT_meshopt_compression;
    if (packed) {
      const result = Buffer.alloc(view.byteLength);
      const src = binary.subarray(packed.byteOffset, packed.byteOffset + packed.byteLength);
      MeshoptDecoder.decodeGltfBuffer(result, packed.count, packed.byteStride, src, packed.mode);
      return result;
    }
    assert.equal(view.buffer, 0);
    const start = view.byteOffset ?? 0;
    return binary.subarray(start, start + view.byteLength);
  }
  return { json, data, bytes };
}

await MeshoptDecoder.ready;
let total = 0;
for (const name of ["deck", "pilot", "cabin"]) {
  const original = read(name + ".glb");
  const packed = read("stream/" + name + ".glb");
  total += gzipSync(packed.bytes).length;
  for (const field of ["nodes", "meshes", "accessors", "animations", "skins", "scenes", "materials"]) {
    assert.deepEqual(packed.json[field], original.json[field], name + " " + field);
  }
  for (const [index] of original.json.bufferViews.entries()) {
    const image = original.json.images.findIndex(x => x.bufferView === index);
    if (image < 0) {
      assert.ok(original.data(index).equals(packed.data(index)), name + " buffer " + index);
      continue;
    }
    const texture = packed.json.textures.find(t => t.extensions.EXT_texture_webp.source === image);
    const full = readFileSync(new URL("stream/" + texture.name, dir));
    assert.ok(full.equals(original.data(index)));
    const small = packed.data(packed.json.images[image].bufferView);
    assert.equal(small.toString("ascii", 8, 12), "WEBP");
    assert.ok(small.length < full.length);
  }
  console.log("PASS", name, "geometry, rig, clips and full textures");
}
assert.ok(total < 1400000, "Initial compressed models exceed 1.4 MB");
console.log("Initial models (gzip)", total);
