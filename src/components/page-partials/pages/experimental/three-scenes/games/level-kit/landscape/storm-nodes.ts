import { RepeatWrapping, TextureLoader, Vector2, type Texture } from "three";
import type { Node } from "three/webgpu";
import { sin, uniform, type ShaderNodeObject } from "three/tsl";
import { storm } from "../storm";

/** The storm on the GPU. Shared, so one write a frame serves snow, mist and trees. */
export const gale = {
  power: uniform(0), gust: uniform(0), time: uniform(0), path: uniform(0),
  /** Ground direction the wind blows in. */
  wind: uniform(new Vector2(0, 1)),
};
/** The gust at a place, 0…1. It rolls over the land with the air, so a wood bends tree after tree. */
export const gustAt = (ground: ShaderNodeObject<Node>) =>
  gale.gust.mul(sin(ground.dot(gale.wind).sub(gale.path).mul(Math.PI * 2 * 64 / 4096)).mul(.42).add(.74)).clamp();

export function syncGale() {
  gale.power.value = storm.power;
  gale.gust.value = storm.gust;
  gale.time.value = storm.time;
  // Kept short for float precision. Everything that reads it repeats every 4096 m.
  gale.path.value = storm.path % 4096;
  gale.wind.value.set(storm.x, storm.z);
}

const tiles = new Map<string, Texture>();
/** One repeating texture of the valley, loaded once for all its users. */
export function valleyTile(name: string, srgb = false) {
  let tile = tiles.get(name);
  if (!tile) {
    tile = new TextureLoader().load(`/textures/redwall/${name}.webp`);
    tile.wrapS = tile.wrapT = RepeatWrapping;
    tile.anisotropy = 8;
    if (srgb) tile.colorSpace = "srgb";
    tiles.set(name, tile);
  }
  return tile;
}
