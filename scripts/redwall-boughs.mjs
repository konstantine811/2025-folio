// Which bough every point of the near spruces belongs to, for the boughs that give way to the hero.
//   node scripts/redwall-boughs.mjs
// Writes public/3d-models/redwall/boughs.json: for each tree the boughs as [base x, y, z, tip x, y, z],
// and `of`: base64 bytes, a bough of each vertex counted from 1. 0 is the trunk.
import { writeFileSync } from "node:fs";
import { readGlb } from "./glb-pack.mjs";

const dir = "public/3d-models/redwall/", { doc, views } = readGlb(dir + "spruce.glb"), out = {};
function read(index) {
  const a = doc.accessors[index], v = doc.bufferViews[a.bufferView], raw = views[a.bufferView];
  const size = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
  const Kind = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[a.componentType];
  const step = v.byteStride ?? size * Kind.BYTES_PER_ELEMENT, data = new Kind(a.count * size);
  const bytes = new Uint8Array(raw).slice(a.byteOffset ?? 0).buffer;
  for (let i = 0; i < a.count; i++) data.set(new Kind(bytes, i * step, size), i * size);
  return { data, size, count: a.count, most: a.normalized ? { 5121: 255, 5123: 65535, 5120: 127, 5122: 32767 }[a.componentType] : 1 };
}
for (const node of doc.nodes.filter(n => n.name?.endsWith("-near"))) {
  const mesh = doc.meshes[node.mesh];
  if (mesh.primitives.length !== 1) throw new Error("one primitive expected");
  const { attributes, indices, extensions } = mesh.primitives[0];
  if (extensions) throw new Error("packed mesh: " + Object.keys(extensions));
  const at = read(attributes.POSITION), col = read(attributes.COLOR_0), index = read(indices).data, n = at.count;
  const scale = node.scale ?? [1, 1, 1], move = node.translation ?? [0, 0, 0];
  const p = i => [0, 1, 2].map(k => at.data[i * at.size + k] / at.most * scale[k] + move[k]);
  // Points in one place are one point: the exporter splits them at the seams.
  const parent = Int32Array.from({ length: n }, (_, i) => i), seen = new Map();
  const root = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const points = Array.from({ length: n }, (_, i) => p(i));
  points.forEach((v, i) => { const k = v.map(x => Math.round(x * 5000)).join(); seen.has(k) ? parent[root(i)] = root(seen.get(k)) : seen.set(k, i); });
  for (let i = 0; i < index.length; i += 3) { parent[root(index[i])] = root(index[i + 1]); parent[root(index[i + 1])] = root(index[i + 2]); }
  const parts = new Map();
  for (let i = 0; i < n; i++) { const r = root(i); parts.has(r) ? parts.get(r).push(i) : parts.set(r, [i]); }
  const bark = i => col.data[i * col.size + 3] / col.most > .5, flat = v => Math.hypot(v[0], v[2]), gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const sticks = [...parts.values()].map(ids => {
    const low = ids.reduce((a, b) => flat(points[a]) < flat(points[b]) ? a : b), tip = ids.reduce((a, b) => gap(points[a], points[low]) > gap(points[b], points[low]) ? a : b);
    return { ids, wood: ids.filter(bark).length > ids.length / 2, base: points[low], tip: points[tip], long: gap(points[low], points[tip]) };
  });
  const trunk = sticks.filter(s => s.wood).reduce((a, b) => b.long > a.long ? b : a);
  const boughs = sticks.filter(s => s !== trunk && s.wood && s.long > .45 && flat(s.base) < .3).sort((a, b) => a.base[1] - b.base[1]).slice(0, 255);
  const of = new Uint8Array(n);
  boughs.forEach((b, k) => b.ids.forEach(i => of[i] = k + 1));
  // Side sticks and twigs hang on the bough they touch.
  for (const s of sticks) {
    if (s === trunk || boughs.includes(s)) continue;
    let best = Infinity, mine = 0;
    boughs.forEach((b, k) => {
      if (Math.abs(b.base[1] - s.base[1]) > 2.5) return;
      for (let i = 0; i < b.ids.length; i += 2) { const d = gap(points[b.ids[i]], s.base); if (d < best) { best = d; mine = k + 1; } }
    });
    if (best < .5) s.ids.forEach(i => of[i] = mine);
  }
  const loose = of.reduce((a, v) => a + !v, 0);
  console.log(node.name, n, "points,", sticks.length, "parts,", boughs.length, "boughs, lowest", boughs.slice(0, 6).map(b => b.base[1].toFixed(2) + "/" + b.long.toFixed(2)).join(" "), "trunk share", (loose / n).toFixed(3), "trunk", trunk.long.toFixed(1));
  // The far end of everything the bough carries.
  const ends = boughs.map((b, k) => { let tip = b.tip, far = b.long; for (let i = 0; i < n; i++) if (of[i] === k + 1) { const d = gap(points[i], b.base); if (d > far) { far = d; tip = points[i]; } } return tip; });
  out[node.name[0]] = { boughs: boughs.map((b, k) => [...b.base, ...ends[k]].map(v => +v.toFixed(3))), of: Buffer.from(of).toString("base64") };
}
writeFileSync(dir + "boughs.json", JSON.stringify(out));
