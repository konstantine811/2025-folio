// Read and write a binary glTF without a library: the JSON document and one
// byte array per buffer view. Writing repacks the views 4-byte aligned.
import { readFileSync, writeFileSync } from "node:fs";

export function readGlb(file) {
  const glb = readFileSync(file);
  const jsonLength = glb.readUInt32LE(12);
  const doc = JSON.parse(glb.toString("utf8", 20, 20 + jsonLength));
  const binStart = 20 + jsonLength + 8;
  const bin = glb.subarray(binStart, binStart + glb.readUInt32LE(20 + jsonLength));
  const views = doc.bufferViews.map(v => bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength));
  return { doc, views, size: glb.length };
}

export function writeGlb(file, doc, views) {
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
  const chunk = (data, type) => {
    const head = Buffer.alloc(8);
    head.writeUInt32LE(data.length, 0);
    head.writeUInt32LE(type, 4);
    return Buffer.concat([head, data]);
  };
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + json.length + 8 + body.length, 8);
  const out = Buffer.concat([header, chunk(json, 0x4e4f534a), chunk(body, 0x004e4942)]);
  writeFileSync(file, out);
  return out.length;
}
