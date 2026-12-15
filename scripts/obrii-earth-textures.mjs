// Run manually with Node and cwebp (libwebp). No encoder is needed at runtime.
import { execFileSync } from "node:child_process";
import { mkdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../public/", import.meta.url));
const output = root + "3d-models/obrii/earth/";
mkdirSync(output, { recursive: true });

// The source maps are shared with the original sci-fi scene. Keep the two
// resolution tiers separate so a phone never downloads a desktop texture.
const sources = [
  ["surface", "NASA/earth_color_8K.jpg", "-q", "83"],
  ["lights", "NASA/earth_nightlights_8K.jpg", "-q", "82"],
  ["weather", "three-journey/specularClouds.jpg", "-m", "6", "-q", "64"],
];
for (const width of [1024, 2048]) {
  let bytes = 0;
  for (const [name, file, ...options] of sources) {
    const target = output + name + "-" + width + ".webp";
    execFileSync("cwebp", ["-quiet", ...options, "-resize", String(width), "0",
      root + "images/textures/earth/" + file, "-o", target]);
    bytes += statSync(target).size;
  }
  console.log(width + "px", bytes, "bytes");
}
