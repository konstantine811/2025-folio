import { DataTexture, FloatType, NearestFilter, RGBAFormat } from "three";

type Line = [x: number, z: number][];
/** Beyond this distance a road leaves no marks. */
const BAND = 8;
export const NO_ROAD = 40;

/** Metres across and along the nearest road for every metre of the land: the main one
 * in R and G, the branches in B and A. The snow reads it to lay tyre marks that follow the bends. */
export function roadMap(width: number, depth: number, road: Line, branches: Line[]) {
  const data = new Float32Array(width * depth * 4);
  for (let i = 0; i < data.length; i += 4) data[i] = data[i + 2] = NO_ROAD;
  const draw = (line: Line, channel: 0 | 2, start: number) => {
    let along = start;
    for (let k = 1; k < line.length; k++) {
      const [ax, az] = line[k - 1], [bx, bz] = line[k], dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz);
      const from = (a: number, b: number, half: number) => Math.max(0, Math.floor(Math.min(a, b) - BAND + half));
      const to = (a: number, b: number, half: number, size: number) => Math.min(size - 1, Math.ceil(Math.max(a, b) + BAND + half));
      for (let j = from(az, bz, depth / 2); j <= to(az, bz, depth / 2, depth); j++) for (let i = from(ax, bx, width / 2); i <= to(ax, bx, width / 2, width); i++) {
        // Texel centres.
        const x = i + .5 - width / 2 - ax, z = j + .5 - depth / 2 - az;
        const t = Math.max(0, Math.min(1, (x * dx + z * dz) / (length * length)));
        const away = Math.hypot(x - t * dx, z - t * dz), at = (j * width + i) * 4 + channel;
        if (away >= Math.abs(data[at]) || away > BAND) continue;
        data[at] = Math.sign(x * dz - z * dx || 1) * away;
        data[at + 1] = along + t * length;
      }
      along += length;
    }
  };
  draw(road, 0, 0);
  branches.forEach((line, i) => draw(line, 2, 13 * i));
  const map = new DataTexture(data, width, depth, RGBAFormat, FloatType);
  map.minFilter = map.magFilter = NearestFilter;
  map.needsUpdate = true;
  return map;
}
