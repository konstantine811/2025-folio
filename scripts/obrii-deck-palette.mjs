// Offline material bake. Keep the packed UV layout, worn surfaces, light
// falloff and instancing. Write the matching light map next to the GLB.
// node --experimental-transform-types scripts/obrii-deck-palette.mjs [output.glb]
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { ThemePalette } from "../src/config/theme-colors.config.ts";
import { printDeck } from "./obrii-print.mjs";
import { bakeLight } from "./obrii-lightmap.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const source = new URL("../outputs/obrii/three/source/", import.meta.url);
const uv = JSON.parse(readFileSync(new URL("uv.json", source)));
const file = readFileSync(new URL("Obrii-03-Glazing.glb", source));
const jsonEnd = 20 + file.readUInt32LE(12);
const doc = JSON.parse(file.toString("utf8", 20, jsonEnd));
// Both retired bridge robots share one mesh. Prune its complete subtree and
// streams here so it can never show up in rendering, picking or Rapier.
function retain(entries, keep) {
  const remap = [];
  let count = 0;
  const kept = entries.filter((value, index) => {
    if (!keep(value, index)) return false;
    remap[index] = count++;
    return true;
  });
  entries.splice(0, entries.length, ...kept);
  return i => remap[i];
}
const remapNode = retain(doc.nodes, n => n.name !== "Surveyors");
for (const scene of doc.scenes) scene.nodes = scene.nodes.map(remapNode).filter(Number.isInteger);
const meshIndex = retain(doc.meshes, (_, i) => doc.nodes.some(n => n.mesh === i));
for (const node of doc.nodes) {
  if (node.children) node.children = node.children.map(remapNode);
  if (node.mesh != null) node.mesh = meshIndex(node.mesh);
}
const parts = doc.meshes.flatMap(mesh => mesh.primitives);
const used = new Set(parts.flatMap(p => [p.indices, ...Object.values(p.attributes)]));
const accIndex = retain(doc.accessors, (_, i) => used.has(i));
for (const p of parts) {
  p.indices = accIndex(p.indices);
  for (const key of Object.keys(p.attributes)) p.attributes[key] = accIndex(p.attributes[key]);
}
const streams = [...doc.images, ...doc.accessors];
const viewIndex = retain(doc.bufferViews, (_, i) => streams.some(a => a.bufferView === i));
for (const stream of streams) stream.bufferView = viewIndex(stream.bufferView);
const blocks = doc.bufferViews.map(({ byteOffset, byteLength }) =>
  file.subarray(jsonEnd + 8 + byteOffset, jsonEnd + 8 + byteOffset + byteLength));

const { dark, light } = ThemePalette;
const byte = x => Math.round(Math.min(255, Math.max(0, x)));
const rgb = hex => hex.slice(1).match(/../g).map(c => parseInt(c, 16));
const ink = rgb(dark.background), blue = rgb(dark.primary), silver = rgb(dark.foreground);
const white = rgb(light.background), danger = rgb(dark.destructive);
const mix = (a, b, t) => a.map((x, i) => x + t * (b[i] - x));
const shade = (r, g, b) => byte(.25 * r + .64 * g + .11 * b);

// Per-material luminance ramps preserve seams, ink, wear and baked shadows.
// Keep the portfolio primary for wayfinding and small luminous details.
function ramp(...stops) {
  return Array.from({ length: 256 }, (_, value) => {
    const k = Math.max(1, stops.findIndex(([x]) => x >= value));
    const [a, left] = stops[k - 1], [b, right] = stops[k];
    return mix(left, right, (value - a) / (b - a)).map(byte);
  });
}
const pearl = rgb("#ede9db");
const warm = rgb("#fff1d6"), cool = rgb("#edf5ef");
const panel = ramp([0, ink], [45, [29, 31, 30]], [120, [117, 120, 115]], [201, [213, 209, 196]], [255, white]);
const graphite = ramp([0, ink], [40, [24, 27, 27]], [95, [60, 66, 66]], [170, [134, 139, 137]], [255, silver]);
const titanium = ramp([0, ink], [50, [37, 39, 40]], [110, [100, 103, 102]], [185, [188, 186, 175]], [255, pearl]);
const sage = ramp([0, ink], [54, [36, 45, 43]], [117, [91, 111, 103]], [185, [164, 180, 165]], [255, pearl]);
const petrol = ramp([0, ink], [52, [29, 45, 44]], [115, [66, 100, 95]], [156, [88, 125, 117]], [255, pearl]);
const brass = ramp([0, ink], [53, [60, 46, 32]], [126, [169, 122, 70]], [193, [227, 186, 121]], [255, warm]);
const clay = ramp([0, ink], [57, [70, 44, 34]], [124, [163, 88, 58]], [190, [222, 153, 101]], [255, pearl]);
const leather = ramp([0, ink], [55, [40, 30, 25]], [115, [96, 64, 48]], [169, [149, 104, 77]], [255, pearl]);
const cloth = ramp([0, ink], [70, [38, 57, 54]], [130, [78, 108, 99]], [221, [204, 210, 191]], [255, white]);
const cobalt = ramp([0, ink], [52, mix(ink, blue, .42)], [118, blue], [178, mix(blue, white, .31)], [255, white]);
const print = ramp([0, ink], [65, [23, 35, 34]], [132, [78, 98, 94]], [211, pearl], [255, white]);
const amber = ramp([0, ink], [35, [30, 24, 19]], [108, [204, 144, 73]], [199, [255, 224, 165]], [255, white]);
const beyond = ramp([0, [6, 10, 11]], [43, [37, 51, 55]], [98, [90, 131, 125]], [169, [248, 182, 123]], [234, warm], [255, white]);

// Each UV island includes a 3 px gutter for bilinear filtering and mipmaps.
const finishByName = {
  roof: graphite, mid: graphite, dark: graphite, black: graphite, rubber: graphite,
  navy: graphite, grate: graphite, slats: graphite, fan: graphite, server: graphite, bay: graphite,
  deck: titanium, deckB: titanium, hall: titanium, chrome: titanium, nickel: titanium,
  sage, locker: sage, tile1: sage, case: sage, teal: petrol, hullO: petrol, orange: petrol,
  yellow: brass, tact: brass, clay, cargo: clay, rust: leather, welt: leather,
  light: panel,
};
function coat(name, r, g, b) {
  const value = shade(r, g, b);
  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
  if (name === "crema") return [r, g, b];
  if (name === "beyond") return beyond[byte(value * 1.13)];
  if (name === "warm") return warm;
  if (name === "cool") return cool;
  if (name === "aqua" || name === "pink") return mix(cool, blue, .15);
  if (name === "gold") return brass[206];
  if (name === "blue") return blue;
  if (name === "red") return danger;
  if (name === "hullO" || name === "orange" || name === "cargo") {
    return finishByName[name][byte(value * 1.07)];
  }
  if (chroma > 32) {
    if (name === "server" || name === "fuse") {
      if (g > r * 1.32) return cobalt[value];
      if (r > g * 1.12) return brass[value];
    }
    if (name === "tray") return (g > .64 * r ? brass : clay)[byte(value * .79)];
    if (name === "haz" || name === "deckB") return brass[value];
    if (r > g * 1.13) return clay[value];
  }
  return (finishByName[name] ?? panel)[value];
}

function finish(sheet, rect, material) {
  const [x, y, w, h] = rect;
  for (let row = y; row < y + h; row++) for (let col = x; col < x + w; col++) {
    const i = 3 * (row * sheet.width + col);
    const { data } = sheet;
    const color = material(data[i], data[i + 1], data[i + 2], col, row);
    for (let c = 0; c < 3; c++) data[i + c] = byte(color[c]);
  }
}

// Use libjpeg-turbo's packed RGB stream. No image codec in the app bundle.
function materialAtlas(index, width, height) {
  const header = Buffer.from(`P6\n${width} ${height}\n255\n`);
  const ppm = execFileSync("djpeg", ["-pnm"], { input: blocks[index], maxBuffer: 8 << 20 });
  if (!ppm.subarray(0, header.length).equals(header)) throw Error("Unexpected atlas dimensions");
  return {
    width, data: ppm.subarray(header.length),
    bake(quality) {
      blocks[index] = execFileSync("cjpeg", ["-optimize", "-quality", String(quality)], {
        input: ppm, maxBuffer: 2 << 20,
      });
    },
  };
}
const [deck, paper, interior] = doc.images.map(i => i.bufferView);
const sheet = materialAtlas(deck, 2048, 1024);
for (const [name, [x, y, w, h]] of Object.entries(uv)) {
  finish(sheet, [x - 3, y - 3, w + 6, h + 6], (r, g, b) => coat(name, r, g, b));
}
printDeck(sheet, uv);
sheet.bake(88);

// The vines and blueprints share palette entries. Reserve every leaf colour
// and the original alpha mask, then assign the free slots to the printed UVs.
const indexed = blocks[paper];
const table = indexed.indexOf("PLTE");
const alpha = indexed.indexOf("tRNS") + 4;
if (table < 4 || alpha < 8 || indexed[24] !== 8 || indexed[25] !== 3 ||
    indexed.readUInt32BE(16) !== 1024 || indexed.readUInt32BE(20) !== 512) {
  throw Error("Expected the 8-bit indexed stationery sheet");
}
const end = table + 4 + indexed.readUInt32BE(table - 4);
const start = indexed.indexOf("IDAT") - 4;
const chunks = [];
for (let i = start; indexed.toString("ascii", i + 4, i + 8) === "IDAT";) {
  const len = indexed.readUInt32BE(i);
  chunks.push(indexed.subarray(i + 8, i + 8 + len));
  i += 12 + len;
}
const pixels = inflateSync(Buffer.concat(chunks));
const free = new Set(Array.from({ length: 256 }, (_, i) => i).filter(i => indexed[alpha + i] === 255));
const firstPrint = y => 1025 * y + 1 + (y < 256 ? 768 : 640);
for (let y = 0; y < 512; y++) {
  if (pixels[y * 1025] !== 0) throw Error("Expected unfiltered scanlines");
  for (let k = y * 1025 + 1; k < firstPrint(y); k++) free.delete(pixels[k]);
}
const slots = [...free];
if (slots.length < 64) throw Error("Too few free ink colours");
const remap = Array.from({ length: 256 }, (_, i) => {
  if (!indexed[alpha + i]) return i;
  const k = table + 4 + 3 * i;
  const l = shade(indexed[k], indexed[k + 1], indexed[k + 2]);
  return slots[Math.round(l * (slots.length - 1) / 255)];
});
for (let y = 0; y < 512; y++) {
  for (let k = firstPrint(y); k < (y + 1) * 1025; k++) pixels[k] = remap[pixels[k]];
}
slots.forEach((i, n) => indexed.set(print[byte(n * 255 / (slots.length - 1))], table + 4 + i * 3));
indexed.writeUInt32BE(crc32(indexed.subarray(table, end)), end);
const idat = Buffer.concat([Buffer.from("IDAT"), deflateSync(pixels, { level: 9 })]);
const uint = value => { const buf = Buffer.alloc(4); buf.writeUInt32BE(value); return buf; };
blocks[paper] = Buffer.concat([indexed.subarray(0, start), uint(idat.length - 4), idat, uint(crc32(idat)), indexed.subarray(-12)]);

const crew = materialAtlas(interior, 1536, 1024);
finish(crew, [0, 0, 512, 1024], (r, g, b, x, y) => {
  const value = shade(r, g, b);
  if (r > 160 && g > 150 && b < 128 && y < 215) return warm;
  return (x > 29 && x < 486 && y > 30 && y < 215 ? amber : panel)[value];
});
finish(crew, [512, 0, 512, 1024], (r, g, b) => leather[shade(r, g, b)]);
finish(crew, [1024, 0, 512, 512], (r, g, b) => cloth[shade(r, g, b)]);
finish(crew, [1024, 512, 512, 512], (r, g, b) => panel[shade(r, g, b)]);
crew.bake(89);

const destination = process.argv[2] ?? fileURLToPath(new URL("../public/3d-models/obrii/deck.glb", import.meta.url));
const illumination = bakeLight(doc, blocks, uv);
doc.asset.generator = "Obrii 03 • AbC-folio";
doc.asset.extras = { primary: dark.primary };
const words = (...values) => Buffer.from(new Uint32Array(values).buffer);
const binary = [];
let offset = 0;
for (const [i, block] of blocks.entries()) {
  const padding = Buffer.alloc((-block.length) & 3);
  Object.assign(doc.bufferViews[i], { byteOffset: offset, byteLength: block.length });
  binary.push(block, padding);
  offset += block.length + padding.length;
}
doc.buffers[0].byteLength = offset;
const json = Buffer.from(JSON.stringify(doc));
const space = Buffer.alloc((-json.length) & 3, 32);
const n = json.length + space.length;
const output = Buffer.concat([
  words(0x46546c67, 2, n + offset + 28, n, 0x4e4f534a), json, space,
  words(offset, 0x004e4942), ...binary,
]);
writeFileSync(destination, output);
writeFileSync(join(dirname(destination), "illumination.webp"), illumination);
console.log("Deck GLB bytes", file.length, "→", output.length);
