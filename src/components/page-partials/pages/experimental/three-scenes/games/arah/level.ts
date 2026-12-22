import type { LevelDocument } from "../level-kit/level.types";
import valley from "./valley.json";

// Each session owns its copy, including the mutable transform tuples.
export function loadArah(): LevelDocument {
  return structuredClone(valley) as LevelDocument;
}
