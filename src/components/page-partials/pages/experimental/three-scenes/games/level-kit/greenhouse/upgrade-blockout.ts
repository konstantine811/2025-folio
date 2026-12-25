import { BLOCKOUT } from "../blockout";
import type { LevelObject } from "../level.types";

// Similar brightness with less colour cast on the grey walls.
export const lampTints = { room: "#d7d9de", hall: "#ccc6bf", centre: "#c0d2e8" };
const originalLamps: [string, string][] = [
  ["#ffc98a", lampTints.room], ["#ffb070", lampTints.hall], ["#9fd0ff", lampTints.centre], ["#ffb070", lampTints.hall],
];

// Frozen revision 1–4 template IDs. Each pair ends a run of identical stock
// tints. Match the original object AND finish so re-painted blocks survive.
// Water, the key and the medkit have their own materials.
type Run = [lastId: number, color: string | null];
const steel = "#294349";
const surface: Run[] = [
  [2, "#64afa0"], [3, "#bca789"], [6, "#608fac"], [8, "#cb9160"],
  [12, "#95a6a2"], [13, "#649e84"], [14, "#7f9697"], [57, steel],
  [60, "#284e46"], [63, steel], [64, "#836547"], [65, "#24443c"],
  [66, "#196889"], [72, steel], [73, "#e3ad45"], [74, null],
  [75, "#e7a037"], [76, "#218576"], [77, "#c87836"], [78, "#416677"],
  [79, "#8f9384"], [80, "#6c7c7a"], [81, "#b59a6c"], [98, steel],
  [103, "#4d5b57"], [112, "#8a6c48"], [113, "#6f5a40"], [114, null],
  [115, steel], [116, null], [117, steel], [118, "#c87836"],
];
const bunker: Run[] = [
  [0, "#6e6a5c"], [1, "#4c5957"], [2, "#4c5856"], [3, "#e3ad45"],
  [13, "#7c8780"], [21, "#4c5856"], [22, "#c87836"], [23, steel],
  [25, "#1d2625"], [30, "#7a6a4e"], [35, steel],
];

export function upgradeBlockout(object: LevelObject): LevelObject {
  // Older upgrades suffixed IDs on collision with the original start and enemies.
  const id = /^gh9-(bunker-)?(\d+)(?:-station|-b)*$/.exec(object.id);
  if (!id) return object;
  if (object.type === "pointLight" && id[1]) {
    const lamp = originalLamps[+id[2] - 36];
    return lamp && lamp[0] === object.color ? { ...object, color: lamp[1] } : object;
  }
  if (object.gridTexture !== false || (object.type !== "box" && object.type !== "ramp")) return object;
  const old = (id[1] ? bunker : surface).find(([last]) => +id[2] <= last)?.[1];
  return old && object.color === old ? { ...object, ...BLOCKOUT } : object;
}
