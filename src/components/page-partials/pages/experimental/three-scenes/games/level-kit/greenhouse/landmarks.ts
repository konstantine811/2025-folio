import type { LevelObject, Vec3 } from "../level.types";
import type { Route } from "./route";

/** Pieces of the gorge around the lift and the drums of the hall. Each is an
 * object of its own: the editor picks and copies them one by one. */
export type Carved = `gate-${number}` | `bridge-${number}` | `fin-${number}` | `cable-${number}`;
export type Scan = "blocks" | "crag";
export type Figure = "hanged" | "slumped" | "caught";
export type Prop = Carved | Scan | Figure | "waterfall" | "barrel";
export const isCarved = (kind?: string): kind is Carved => /^(gate|bridge|fin|cable)-\d+$/.test(kind ?? "");
export const isScan = (kind?: string): kind is Scan => kind === "blocks" || kind === "crag";
export const isFigure = (kind?: string): kind is Figure => kind === "hanged" || kind === "slumped" || kind === "caught";
export const isProp = (kind?: string): kind is Prop =>
  kind === "barrel" || kind === "waterfall" || isScan(kind) || isFigure(kind) || isCarved(kind);

export type Landmark = "arch" | "tower" | "gantry" | "portal" | "cutting" | "dome"
  | "spruce" | "cliff" | "lamp" | "truck" | "shaft" | "fossil" | "hull" | "crystals" | "roots"
  | `grove-${number}` | `wreck-${number}` | Prop;

/** The bunker floor lies this far below the decks. Its lift rises beside the lookout. */
export const DEPTH = 72, SHAFT: [x: number, z: number] = [-47, 26];
/** Solid parts and lamps of the bunker. Landmarks draw themselves. */
export const isBunkerPart = (o: LevelObject) => o.position[1] < 12 - DEPTH
  && (o.type === "pointLight" || o.type === "box" || o.type === "cylinder" || o.type === "sphere" || o.type === "ramp" || o.type === "stairs");
/** What the lift passes on its way up, with the height of each above the bunker floor. */
export const DEPTH_LANDMARKS: Landmark[] = ["shaft", "fossil", "hull", "crystals", "roots"];
export const STRATA = { fossil: 20, hull: 36, crystals: 51, roots: 63 };

export const SHORE = 123, YARD = 62, GROUND = -1.1, GROVE_LENGTH = 90;

export function roadOffset(s: number) {
  return s < 250 ? -11 - (s - SHORE) * .02 : -13.5 + Math.min(1, (s - 250) / 40) * 27;
}

/** Store only each prop's identity and transform. Geometry is rebuilt in its local frame. */
export function landmarks(route: Route, gateAt: number) {
  const items: LevelObject[] = [];
  const add = (landmark: Landmark, name: string, position: Vec3, yaw = 0) =>
    items.push({ type: "landmark", landmark, id: "gh9-" + landmark, name, position,
      rotation: [0, yaw, 0], scale: [1,1,1], physics: "none" });
  const point = (s: number, h = 0, side = 0): Vec3 => {
    const [x, z] = route.beside(s, side);
    return [x, h, z];
  };
  add("arch", "06 · Заросла арка", point(44));
  for (let s = SHORE, i = 0; s < gateAt + 210; s += GROVE_LENGTH, i++) {
    add(`grove-${i}`, "06 · Ліс " + (i + 1), point(s + GROVE_LENGTH/2, GROUND));
  }
  for (const [i, s] of [150,176,183,214,246,262,300,338,352,410,468,476,520].entries()) {
    const [x, z] = route.beside(s, roadOffset(s));
    const [nx, nz] = route.beside(s + 2, roadOffset(s + 2));
    const turn = Math.atan2(z - nz, nx - x) + .4 * Math.sin(i * 4) + (i % 5 === 3 ? .9 : 0);
    add(`wreck-${i}`, "06 · Покинуте авто " + (i + 1), point(s, GROUND + .06, roadOffset(s) + Math.cos(i * 3)), turn);
  }
  add("gantry", "07 · Рама воріт", point(gateAt));
  add("tower", "07 · Водонапірна вежа", point(gateAt + 26, GROUND, -19));
  add("portal", "10 · В’їзд у скелі", point(gateAt + 52));
  add("cutting", "10 · Скельна виїмка", point(gateAt + 127, GROUND));
  add("dome", "10 · Купол і дерево", point(route.length + 235, -2));
  const under = (landmark: Landmark, name: string, rise: number) => add(landmark, name, [SHAFT[0], rise - DEPTH, SHAFT[1]]);
  under("shaft", "00 · Шахта ліфта", 0);
  under("fossil", "00 · Скелет у породі", STRATA.fossil);
  under("hull", "00 · Корпус корабля", STRATA.hull);
  under("crystals", "00 · Кристалева печера", STRATA.crystals);
  under("roots", "00 · Коріння теплиці", STRATA.roots);
  return items;
}
