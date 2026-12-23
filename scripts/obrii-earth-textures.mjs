// Run manually with Node and cwebp (libwebp). No encoder is needed at runtime.
import { execFileSync } from "node:child_process";
import { mkdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../public/", import.meta.url));
const output = root + "3d-models/obrii/earth/";
mkdirSync(output, { recursive: true });

// The source maps are shared with the original sci-fi scene. Phones and
// desktops load the same set; the widths match earthMapWidths in earth-material.ts.
const sources = [
  ["surface", 4096, "NASA/earth_color_8K.jpg", "-q", "83"],
  ["lights", 2048, "NASA/earth_nightlights_8K.jpg", "-q", "82"],
  ["weather", 2048, "three-journey/specularClouds.jpg", "-m", "6", "-q", "64"],
];
let bytes = 0;
for (const [name, width, file, ...options] of sources) {
  const target = output + name + "-" + width + ".webp";
  execFileSync("cwebp", ["-quiet", ...options, "-resize", String(width), "0",
    root + "images/textures/earth/" + file, "-o", target]);
  bytes += statSync(target).size;
}
console.log(bytes, "bytes");
