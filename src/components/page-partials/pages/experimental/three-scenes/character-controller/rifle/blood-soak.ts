import { DataTexture, LinearFilter, RedFormat, type Scene, type Vector3 } from "three";

// A stain belongs to the whole layer, including the part outside the moving
// footprint simulation. Keep separate scenes (Play and previews) independent.
const layers = new WeakMap<Scene, Set<SoakMask>>();
const resolution = (metres: number) => Math.min(1024, Math.max(1, Math.ceil(metres * 32)));

export function soakBlood(scene: Scene, point: Vector3, radius: number, strength = 1) {
  const fields = layers.get(scene);
  if (fields) for (const field of fields) field.paint(point, radius, strength);
}

/** One byte per texel, at most 1 MiB per surface regardless of shot count. */
export class SoakMask {
  readonly texture: DataTexture;
  private readonly pixels: Uint8Array;
  private dirty = false;
  private centreX = 0;
  private centreZ = 0;
  private floor = 0;
  private top = 0;

  constructor(private readonly sizeX: number, private readonly sizeZ: number) {
    const width = resolution(sizeX), height = resolution(sizeZ);
    this.pixels = new Uint8Array(width * height);
    this.texture = new DataTexture(this.pixels, width, height, RedFormat);
    this.texture.minFilter = this.texture.magFilter = LinearFilter;
    this.texture.needsUpdate = true;
  }

  attach(scene: Scene) {
    let fields = layers.get(scene);
    if (!fields) layers.set(scene, fields = new Set());
    fields.add(this);
    return () => {
      fields.delete(this);
      this.texture.dispose();
    };
  }

  /** Coalesce all droplets of this frame into one upload before the main view. */
  update(origin: Vector3, thickness: number) {
    this.centreX = origin.x;
    this.centreZ = origin.z;
    this.floor = origin.y;
    this.top = origin.y + thickness;
    if (this.dirty) {
      this.texture.needsUpdate = true;
      this.dirty = false;
    }
  }

  paint(point: Vector3, radius: number, strength: number) {
    // Impacts on a bridge or a rock above the snow stay on that surface.
    if (point.y < this.floor - .03 || point.y > this.top + .03) return;
    const x = point.x - this.centreX + this.sizeX / 2;
    const z = point.z - this.centreZ + this.sizeZ / 2;
    if (x < -radius || z < -radius || x > this.sizeX + radius || z > this.sizeZ + radius) return;

    // Rasterize only the footprint of the new drop. Filter the edge over
    // roughly one texel so a small drop between texel centres still shows.
    const { width, height } = this.texture.image;
    const dx = this.sizeX / width, dz = this.sizeZ / height;
    const pixel = Math.max(dx, dz);
    const outer = Math.max(pixel, radius + .25 * pixel);
    const inner = Math.max(0, radius * .5 - .25 * pixel);
    const x0 = Math.max(0, Math.floor((x - outer) / dx));
    const x1 = Math.min(width - 1, Math.floor((x + outer) / dx));
    const z0 = Math.max(0, Math.floor((z - outer) / dz));
    const z1 = Math.min(height - 1, Math.floor((z + outer) / dz));
    const shade = 255 * strength * Math.min(1, 2 * radius / pixel);
    const r2 = outer * outer, falloff = 1 / (r2 - inner * inner);
    for (let j = z0; j <= z1; j++) {
      const v = (j + .5) * dz - z;
      for (let i = x0; i <= x1; i++) {
        const u = (i + .5) * dx - x;
        const t = Math.min(1, (r2 - u * u - v * v) * falloff);
        if (t <= 0) continue;
        const k = j * width + i;
        const value = Math.round(shade * t * t * (3 - 2 * t));
        if (value <= this.pixels[k]) continue;
        this.pixels[k] = value;
        this.dirty = true;
      }
    }
  }
}
