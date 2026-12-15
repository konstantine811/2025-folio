import { DataTexture, LinearFilter } from "three";

export function contactMap() {
  const size = 64;
  const rgba = new Uint8Array(size * size * 4).fill(255);
  for (let i = 0; i < size * size; i++) {
    const x = (i % size + 0.5) * 2 / size - 1;
    const y = (Math.floor(i / size) + 0.5) * 2 / size - 1;
    rgba[i * 4 + 3] = Math.round(255 * Math.max(0, 1 - x * x - y * y) ** 3);
  }
  const map = new DataTexture(rgba, size, size);
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}
