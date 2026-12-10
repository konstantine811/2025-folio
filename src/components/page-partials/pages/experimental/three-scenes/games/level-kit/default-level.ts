import type { LevelDocument, LevelObject } from "./level.types";

function obj(partial: Omit<LevelObject, "id" | "rotation"> & Partial<LevelObject>): LevelObject {
  return { id: crypto.randomUUID(), rotation: [0, 0, 0], ...partial };
}

export function createDefaultLevel(): LevelDocument {
  return {
    version: 1,
    id: crypto.randomUUID(),
    name: "Untitled level",
    updatedAt: new Date().toISOString(),
    spawn: [0, 1.3, 4],
    objects: [
      // top face sits exactly on the grid (y = 0)
      obj({ type: "box", name: "Floor", position: [0, -0.1, 0], scale: [30, 0.2, 30], color: "#d4d4d8", physics: "static" }),
      obj({ type: "box", name: "Block", position: [3, 1, -2], scale: [2, 2, 2], color: "#93c5fd", physics: "static" }),
      obj({ type: "ramp", name: "Ramp", position: [-3, 0.5, -2], scale: [2, 1, 3], color: "#86efac", physics: "static" }),
      obj({ type: "playerStart", name: "PlayerStart", position: [0, 0, 4], scale: [1, 1, 1], physics: "none" }),
    ],
  };
}
