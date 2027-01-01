// node scripts/arah-pack-pocket.mjs
// Empties the left side pocket of the pack: takes the grey flask out of public/3d-models/arah/pack.glb, so that
// the torch can be there. Run after scripts/arah-pack-straps.py. Prints where the flask was.
import { readFileSync, writeFileSync } from "node:fs";
const path = "public/3d-models/arah/pack.glb", file = readFileSync(path), length = file.readUInt32LE(12);
const gltf = JSON.parse(file.subarray(20, 20 + length)), start = 28 + length;
const { indices, attributes } = gltf.meshes.find(m => m.name === "FieldPack").primitives[0];
const at = i => { const a = gltf.accessors[i], v = gltf.bufferViews[a.bufferView]; return start + (v.byteOffset ?? 0) + (a.byteOffset ?? 0); };
const points = gltf.accessors[attributes.POSITION].count, wide = gltf.accessors[indices].componentType === 5125, step = wide ? 4 : 2;
const P = Array.from({ length: points }, (_, i) => [0, 4, 8].map(o => file.readFloatLE(at(attributes.POSITION) + i * 12 + o)));
const I = Array.from({ length: gltf.accessors[indices].count }, (_, i) => wide ? file.readUInt32LE(at(indices) + i * 4) : file.readUInt16LE(at(indices) + i * 2));
// Separate pieces: vertices joined by a triangle or by their place.
const parent = P.map((_, i) => i), find = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; }, places = new Map();
P.forEach((p, i) => { const k = p.map(v => Math.round(v * 5e3)).join(); if (places.has(k)) parent[find(i)] = find(places.get(k)); else places.set(k, i); });
for (let i = 0; i < I.length; i += 3) { parent[find(I[i])] = find(I[i + 1]); parent[find(I[i + 1])] = find(I[i + 2]); }
const pieces = new Map();
P.forEach((p, i) => { const r = find(i); pieces.set(r, [...(pieces.get(r) ?? []), p]); });
const inside = p => p[0] > -.22 && p[0] < -.1 && p[1] > -.42 && p[1] < -.19 && p[2] > .05 && p[2] < .14;
const flask = [...pieces].filter(([, all]) => all.every(inside) && Math.max(...all.map(p => p[1])) - Math.min(...all.map(p => p[1])) > .15);
if (flask.length !== 1) throw Error(`expected one flask, found ${flask.length}`);
const [name, all] = flask[0], middle = pick => { const some = all.filter(pick); return [0, 1, 2].map(a => +(some.reduce((s, p) => s + p[a], 0) / some.length).toFixed(4)); };
const ys = all.map(p => p[1]), top = Math.max(...ys), bottom = Math.min(...ys);
console.log("flask: bottom", middle(p => p[1] < bottom + .03), "top", middle(p => p[1] > top - .03));
const rest = [];
for (let i = 0; i < I.length; i += 3) if (find(I[i]) !== name) rest.push(I[i], I[i + 1], I[i + 2]);
rest.forEach((v, i) => wide ? file.writeUInt32LE(v, at(indices) + i * step) : file.writeUInt16LE(v, at(indices) + i * step));
const count = gltf.accessors[indices].count, json = Buffer.from(JSON.stringify(gltf).replace(JSON.stringify(gltf.accessors[indices]), JSON.stringify({ ...gltf.accessors[indices], count: rest.length })));
if (json.length > length) throw Error("header grew");
Buffer.concat([json, Buffer.alloc(length - json.length, 32)]).copy(file, 20);
writeFileSync(path, file);
console.log(`triangles ${count / 3} -> ${rest.length / 3}`);
