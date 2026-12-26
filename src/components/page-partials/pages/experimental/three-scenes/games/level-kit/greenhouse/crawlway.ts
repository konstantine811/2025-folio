import type { LevelObject } from "../level.types";

// The original box is the dark back of the passage. Build the open end
// towards the hall, including in saved levels where both boxes have yaw 0.
export const TUNNEL = 1.65, JAMB = .24, CLEAR = TUNNEL+1.2, CRAWL_STRIDE = 2.2;
export const GALLOP_STRIDE = 4.55, HIND_PLANT = .42;

export function crawlway(vent: LevelObject, hall?: LevelObject) {
  const [x,,z] = vent.position, yaw = vent.rotation[1];
  const u = Math.sin(yaw), v = Math.cos(yaw);
  const sign = hall && (hall.position[0]-x)*u + (hall.position[2]-z)*v < 0 ? -1 : 1;
  const dx = sign*u, dz = sign*v;
  return {
    flip: sign < 0, dx, dz, half: vent.scale[0]/2, depth: vent.scale[2]/2,
    x: x + dx*vent.scale[2]/2, z: z + dz*vent.scale[2]/2,
  };
}

export type Crawlway = ReturnType<typeof crawlway>;
