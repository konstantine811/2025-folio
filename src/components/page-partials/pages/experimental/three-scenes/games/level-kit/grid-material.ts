import { Color, RepeatWrapping, SRGBColorSpace, TextureLoader, type Texture } from "three";
import { MeshStandardNodeMaterial } from "three/webgpu";
import { abs, materialColor, min, normalWorld, positionWorld, pow, texture, vec3 } from "three/tsl";

/**
 * Unreal-style prototype grid (the starter-hub texture), world aligned:
 * triplanar mapping on world position, so the checker stays 1 m per cell
 * however an object is scaled, and lines up across neighbouring blocks.
 * The object's color tints it. (TSL — the level kit renders with WebGPU.)
 */

const TEXTURE_PATH = "/textures/final-texture.png";
/** texture repeats per meter: the 2×2 checker → 1 m cells */
const TILE = 0.5;
/** the texture is mid grey — lift it so the tint reads at its own brightness */
const GAIN = 1.6;

let gridMap: Texture | null = null;
function gridTexture() {
  if (!gridMap) {
    gridMap = new TextureLoader().load(TEXTURE_PATH);
    gridMap.wrapS = gridMap.wrapT = RepeatWrapping;
    gridMap.colorSpace = SRGBColorSpace;
    gridMap.anisotropy = 8;
  }
  return gridMap;
}

const cache = new Map<string, MeshStandardNodeMaterial>();

export function gridMaterial(color: string): MeshStandardNodeMaterial {
  const cached = cache.get(color);
  if (cached) return cached;

  const map = gridTexture();
  const weights = pow(abs(normalWorld), vec3(6));
  const w = weights.div(weights.x.add(weights.y).add(weights.z));
  const p = positionWorld.mul(TILE);
  const texel = texture(map, p.zy)
    .rgb.mul(w.x)
    .add(texture(map, p.xz).rgb.mul(w.y))
    .add(texture(map, p.xy).rgb.mul(w.z));

  const material = new MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0.05 });
  material.color = new Color(color);
  material.colorNode = materialColor.mul(min(texel.mul(GAIN), vec3(1)));
  cache.set(color, material);
  return material;
}
