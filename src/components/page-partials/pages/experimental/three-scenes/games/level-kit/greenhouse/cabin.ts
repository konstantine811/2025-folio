import type { LevelObject, Vec3 } from "../level.types";

export function insideCabin(cage: LevelObject, x: number, z: number, inset: number) {
  return Math.abs(x - cage.position[0]) <= cage.scale[0]/2 - inset &&
    Math.abs(z - cage.position[2]) <= cage.scale[2]/2 - inset;
}

/** The hall wall is half a metre thick and overlaps each front post. */
export function liftThreshold(vault: LevelObject, cage: LevelObject) {
  const hallEdge = vault.position[0] + vault.scale[0]/2, deckEdge = cage.position[0] - cage.scale[0]/2;
  return { hallEdge, deckEdge, z: cage.position[2], width: cage.scale[2] - 1 };
}

/** Right side as seen from the hall. Leave the centre aisle clear at both stops. */
export function panelPosition(cage: LevelObject): Vec3 {
  const [x,y,z] = cage.position;
  return [x + .5, y + cage.scale[1]/2 + .68, z + cage.scale[2]/2 - .65];
}
