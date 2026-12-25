import { Color, RepeatWrapping, SRGBColorSpace, TextureLoader, type Texture } from "three";
import { MeshStandardNodeMaterial } from "three/webgpu";
import { abs, materialColor, min, modelScale, normalLocal, normalWorld, positionLocal, positionWorld, pow, texture, vec3 } from "three/tsl";

/**
 * Unreal-style prototype grid (the starter-hub texture), world aligned:
 * triplanar mapping on world position, so the checker stays 1 m per cell
 * however an object is scaled, and lines up across neighbouring blocks.
 * Moving bodies use their own frame so the grid follows the lift and cart.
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

export function gridMaterial(color: string, moving = false): MeshStandardNodeMaterial {
  const key = moving ? "local:" + color : color;
  const cached = cache.get(key);
  if (cached) return cached;

  const map = gridTexture();
  const weights = pow(abs(moving ? normalLocal : normalWorld), vec3(6));
  const w = weights.div(weights.x.add(weights.y).add(weights.z));
  const p = (moving ? positionLocal.mul(modelScale) : positionWorld).mul(TILE);
  const texel = texture(map, p.zy)
    .rgb.mul(w.x)
    .add(texture(map, p.xz).rgb.mul(w.y))
    .add(texture(map, p.xy).rgb.mul(w.z));

  const material = new MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0.05 });
  material.color = new Color(color);
  material.colorNode = materialColor.mul(min(texel.mul(GAIN), vec3(1)));
  cache.set(key, material);
  return material;
}
