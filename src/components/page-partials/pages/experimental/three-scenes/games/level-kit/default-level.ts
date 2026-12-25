import { BLOCKOUT } from "./blockout";
import { presetEnvironment } from "./level-environment";
import { ENEMY_KINDS } from "./enemies/enemy-kinds";
import { desertDefaults, sandColor } from "./landscape/desert";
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
      obj({ type: "box", name: "Floor", position: [0, -0.1, 0], scale: [30, 0.2, 30], ...BLOCKOUT, physics: "static" }),
      obj({ type: "box", name: "Block", position: [3, 1, -2], scale: [2, 2, 2], ...BLOCKOUT, physics: "static" }),
      obj({ type: "ramp", name: "Ramp", position: [-3, 0.5, -2], scale: [2, 1, 3], ...BLOCKOUT, physics: "static" }),
      obj({ type: "playerStart", name: "PlayerStart", position: [0, 0, 4], scale: [1, 1, 1], physics: "none" }),
    ],
  };
}

/** A temporary Play session. Never enter the editor's history or draft. */
export function createStalkerPreview(kind: "stalker" | "robot" = "stalker"): LevelDocument {
  const { name } = ENEMY_KINDS[kind];
  return {
    version: 1,
    id: kind === "robot" ? "skeleton-robot-preview" : "sand-stalker-preview",
    name,
    updatedAt: new Date().toISOString(),
    spawn: [3, 1.3, -6],
    environment: presetEnvironment("desert"),
    objects: [
      obj({ type: "desert", position: [0, 0, 0], scale: [180, 5, 180], color: sandColor,
        desert: { ...desertDefaults, resolution: 192 }, physics: "static" }),
      obj({ type: "playerStart", position: [3, 0, -6], scale: [1, 1, 1], physics: "none" }),
      obj({ type: "enemy", enemyKind: kind, name, position: [-1.5, 1, 7],
        rotation: [0, Math.atan2(4.5, -13), 0], scale: [1, 1, 1], physics: "none" }),
    ],
  };
}
