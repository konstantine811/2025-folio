import { MathUtils } from "three";
import type { LevelObject, Vec3 } from "../level.types";
import type { BunkerParts } from "./horde";
import { crawlway, TUNNEL } from "./crawlway";
import { lampTints } from "./upgrade-blockout";

// Slot 36 belongs to the room with the window. Migrated levels can have -b suffixes.
export function hallCircuit(id: string) {
  const match = /^gh9-bunker-(37|38|39)(?:-b)*$/.exec(id);
  return match ? Number(match[1]) - 37 : undefined;
}

export type Fixture = {
  id: string; position: Vec3; circuit: number; intensity: number; reach: number; tint: string;
  bracket?: Vec3;
};

export function fixtures(objects: LevelObject[], site: BunkerParts) {
  const lamps: Fixture[] = [];
  for (const o of objects) {
    if (o.type !== "pointLight") continue;
    const circuit = hallCircuit(o.id);
    if (circuit === undefined) continue;
    const tint = o.color && o.color !== lampTints.hall && o.color !== lampTints.centre ? o.color : "#ffbf79";
    lamps.push({ id:o.id, position:o.position, circuit, intensity:(o.intensity ?? 95)*.46,
      reach:Math.min(15, o.distance || 15), tint });
  }
  // Keep the fitting outside the lintel and above the full crawl animation, even after a yaw edit.
  for (const [i,vent] of site.vents.entries()) {
    const { x,z,dx,dz } = crawlway(vent,site.vault);
    const y = vent.position[1]+vent.scale[1]/2;
    lamps.push({ id:vent.id, circuit:3+i, intensity:7.5, reach:5.2, tint:"#ffb86b",
      position:[x+dx*(TUNNEL+.44),y+.72,z+dz*(TUNNEL+.44)], bracket:[x,y+.28,z] });
  }
  return lamps;
}

// Uneven contact: a short cut, a weak restart, then a longer brownout.
// Keyframes in seconds. Keep the rapid filament flutter confined to the glass.
const voltage = [
  [0,1],[.31,1],[.36,.16],[.55,.16],[.62,.97],[1.18,.97],
  [1.24,.12],[1.55,.12],[1.61,.48],[1.69,.2],[1.78,.24],[1.85,.91],
  [2.3,.91],[2.37,.29],[2.52,.29],[2.58,.99],[2.92,.99],
  [2.98,.09],[3.19,.09],[3.24,.58],[3.35,.58],[3.41,.13],[3.86,.13],
  [3.94,.76],[4.22,.76],[4.29,.25],[4.47,.25],[4.54,1],[5,1],
  [5.06,.14],[5.45,.14],[5.51,.85],[5.7,.85],[5.78,.36],[6.04,.36],
  [6.12,.93],[6.55,.93],[6.61,.17],[6.94,.17],[7.04,1],[7.45,1],
] as const;

export function hallPower(circuit: number, seconds: number, lift: number, reduceMotion: boolean) {
  const live = MathUtils.smoothstep(seconds,0,.55) * (1 - MathUtils.smoothstep(lift,1,7));
  if (!live || reduceMotion) return live;
  const t = (seconds * (1 + .037*(circuit%5)) + circuit*1.73) % 7.45;
  for (let i=1; i<voltage.length; i++) {
    const [end,to] = voltage[i];
    if (t > end) continue;
    const [start,from] = voltage[i-1];
    return live * MathUtils.lerp(from,to,MathUtils.smoothstep(t,start,end));
  }
  return live;
}
