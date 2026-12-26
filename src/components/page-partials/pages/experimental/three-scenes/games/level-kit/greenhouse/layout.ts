import { BLOCKOUT } from "../blockout";
import { lampTints, upgradeBlockout } from "./upgrade-blockout";
import { presetEnvironment } from "../level-environment";
import { DEPTH, DEPTH_LANDMARKS, isProp, landmarks } from "./landmarks";
import type { LevelDocument, LevelObject, Vec3 } from "../level.types";
import { Route, type RailSection } from "./route";
import { panelPosition } from "./cabin";
import { depthProps } from "./props";

export type GreenhousePart =
  | "lookout" | "walk" | "depot" | "gallery" | "slope" | "service" | "shortcut" | "exit"
  | "wall" | "fence" | "garden" | "pipes" | "mira" | "switch" | "pump" | "release"
  | "water" | "lift" | "module" | "gate" | "shutter" | "cart" | "gardener" | "infected"
  | "cell" | "vault" | "pillar" | "hatch" | "hoist" | "cage" | "vent"
  | "yard" | "hall" | "office" | "rack" | "crate" | "grate" | "barrier" | "lock" | "key" | "medkit" | "log" | "raider";

// Plan in metres, southwest corner (0,0), north towards -Z. Heights are deck tops.
export const at = (x: number, y: number, h = 0): Vec3 => [x - 48, h, 36 - y];
export const gardenerRoute = [at(57,56.5,2), at(72,56.5,2), at(72,46,4/3), at(72,56.5,2)];

// The line beyond the lift: a causeway, an S-bend 28 m to the north, the straight
// to the junction gate, then a cutting that turns towards Greenhouse 10.
const swing = 20 * Math.PI / 180, bend = 14 / (1 - Math.cos(swing));
export const railStart = at(75.1, 24);
const gateX = 640;
const sections: RailSection[] = [200, [bend, 20], [bend, -20], gateX - railStart[0] - 200 - 2 * bend * Math.sin(swing)];
/** Distance from the lift to the junction gate. */
export const GATE_AT = 200 + 2 * bend * swing + (sections[3] as number);
sections.push(45, [115, 75], 110);
export const railway = (x = railStart[0], z = railStart[2]) => new Route(x, z, sections);
/** Station plan: u metres along the line from the gate, v metres to its left (north). */
export const junction = (u: number, v: number, h = 0): Vec3 => at(gateX + 48 + u, 52 + v, h);
const halfTurn = Math.PI / 2;

const REVISION = 7;

/** The bunker under the lookout: plan metres like `at`, heights above its floor. */
export const deep = (x: number, y: number, h = 0): Vec3 => at(x, y, h - DEPTH);
// The camera looks toward the high window, with the working hatch behind it.
const BUNKER_START = deep(-53.78, 10);

// Water and small pickups keep their gameplay cues. Every solid uses the same grid.
const accents: Partial<Record<GreenhousePart, string>> = {
  water: "#247f83", key: "#f4c542", medkit: "#d8493c",
  gardener: "#294349", infected: "#294349", raider: "#294349",
};

function placement(objects: LevelObject[], prefix: string) {
  return function place(name: string, position: Vec3, scale: Vec3, part?: GreenhousePart) {
    const color = part && accents[part];
    const item: LevelObject = {
      id: prefix + objects.length, name, type: "box", position, scale, rotation: [0, 0, 0],
      physics: "static", ...(color ? { gridTexture: false, color } : BLOCKOUT), ...(part && { greenhouse: part }),
    };
    objects.push(item);
    return item;
  };
}

// Appended after every numbered object, with ids of their own, so older
// copies keep the meaning of gh9-0…N.
function bunker() {
  const objects: LevelObject[] = [];
  const place = placement(objects, "gh9-bunker-");
  const slab = (name: string, x: number, y: number, w: number, d: number, part: GreenhousePart) =>
    place(name, deep(x + w/2, y + d/2, -.22), [w, .44, d], part);
  const block = (name: string, x: number, y: number, w: number, d: number, h: number, base = 0) =>
    place(name, deep(x + w/2, y + d/2, base + h/2), [w, h, d]);
  slab("00 · Кімната", -58, 5, 10, 10, "cell");
  slab("00 · Зала", -46, -6, 43.5, 32, "vault");
  slab("00 · Шлюз", -48, 8.5, 2, 3, "cell");
  const cage = place("00 · Платформа ліфта", deep(1, 10, -.22), [6, .44, 6], "cage");
  const room = "00 · Стіна кімнати", vault = "00 · Стіна зали";
  block(room, -58.6, 4.4, .6, 11.2, 5); block(room, -58, 4.4, 10, .6, 5); block(room, -58, 15, 10, .6, 5);
  block(vault, -48, -7, 2, 15.5, 8); block(vault, -48, 11.5, 2, 15.5, 8); block("00 · Перемичка", -48, 8.5, 2, 3, 4, 4);
  block(vault, -46, -7, 44, 1, 8); block(vault, -46, 26, 44, 1, 8);
  block(vault, -2.5, -6, .5, 13.5, 8); block(vault, -2.5, 12.5, .5, 13.5, 8);
  for (const x of [-38, -28, -18, -9]) for (const y of [2, 18]) {
    place("00 · Колона", deep(x, y, 4), [1.8, 8, 1.8], "pillar");
  }
  place("00 · Двері шлюзу", deep(-47, 10, 2), [.6, 4, 3], "hatch");
  place("00 · Пульт ліфта", panelPosition(cage), [.85, 1.36, .8], "hoist");
  for (const y of [25.6, -5.6]) place("00 · Лаз", deep(-12, y, .8), [3, 1.6, .8], "vent");
  for (const [x, y, w, h, d] of [[-56.6, 13.6, 2.2, .5, 1], [-57.4, 6.4, .9, 1.9, 1.6], [-50.4, 13.8, 1.4, 1.4, 1.4],
    [-43, 4, 2.4, 1.1, 1.2], [-41.6, 15.6, 1.4, 1.4, 1.4]]) {
    place(x < -55 ? "00 · Койка й шафа" : "00 · Ящик", deep(x, y, h/2), [w, h, d], "crate");
  }
  // The pit above the shaft: rails on three sides, and the two gaps the lookout rail leaves when it drops.
  const rail = (x: number, y: number, endX: number, endY: number) => {
    const sill = place("01 · Огорожа ліфта", at((x + endX)/2, (y + endY)/2, .07), [Math.hypot(endX - x, endY - y), .14, .12], "fence");
    sill.rotation = [0, Math.atan2(endY - y, endX - x), 0];
  };
  rail(-2, 7, 4, 7); rail(-2, 13, 4, 13); rail(-2, 7, -2, 13); rail(3.9, 4, 3.9, 7); rail(3.9, 13, 3.9, 16);
  for (const [x, y, h, color, intensity, distance] of [[-53, 10, 3.6, lampTints.room, 60, 16], [-38, 10, 6.6, lampTints.hall, 95, 28],
    [-23, 10, 6.6, lampTints.centre, 95, 28], [-8, 10, 6.6, lampTints.hall, 95, 28]] as const) {
    objects.push({ id: "gh9-bunker-" + objects.length, name: "00 · Лампа", type: "pointLight", position: deep(x, y, h),
      rotation: [0, 0, 0], scale: [1, 1, 1], physics: "none", color, intensity, distance });
  }
  return objects;
}

function plan() {
  const environment = presetEnvironment("day");
  Object.assign(environment, {
    skyColor: "#b6dcde", fogDensity: .006, sunColor: "#ffdfa4", sunIntensity: 2.35, sunAzimuth: 224,
    sunElevation: 32, ambientSky: "#d0f2ff", ambientGround: "#718584", ambientIntensity: .76, envIntensity: .5,
    particles: { ...environment.particles, color: "#f4ffbf", count: 380, size: 21, opacity: .55 },
  });
  const objects: LevelObject[] = [];
  const level: LevelDocument = {
    version: 1, id: "greenhouse-9", name: "Теплиця №9", updatedAt: new Date().toISOString(),
    scenery: "greenhouse", greenhouseRevision: REVISION, hero: "arah", spawn: at(11, 10, 1.3), objects, environment, enemyHealth: 65,
  };
  const place = placement(objects, "gh9-");
  function floor(name: string, x: number, y: number, w: number, d: number, part?: GreenhousePart, top = 0) {
    return place(name, at(x + w/2, y + d/2, top - .22), [w, .44, d], part);
  }

  // Only deck slabs have supporting collision. Cut a real opening in the pump floor.
  floor("01 · Оглядовий майданчик", 4, 4, 14, 12, "lookout");
  floor("01 · Перехід", 10, 16, 4, 2);
  floor("01 · Міст у депо", 10, 18, 12, 4, "walk");
  floor("02 · Депо", 22, 12, 24, 18, "depot");
  floor("03 · Верхня галерея", 28, 50, 48, 8, "gallery", 2);
  for (const [x, y, length] of [[28, 30, 20], [68, 38, 12]]) {
    const ramp = place("03 · Рампа " + length + " м", at(x + 4, y + length/2, 1), [8, 2, length], "slope");
    ramp.type = "ramp";
  }
  floor("04 · Сервісний обхід", 38, 4, 48, 8, "service");
  floor("04 · До насосної", 78, 12, 8, 6);
  floor("05 · Насосна / захід", 64, 18, 8, 20);
  floor("05 · Насосна / схід", 80, 18, 8, 20);
  floor("05 · Насосна / північ", 72, 28, 8, 10);
  floor("05 · Насосна / південь", 72, 18, 8, 2);
  floor("05 · Короткий шлях", 46, 22, 18, 4, "shortcut");
  floor("06 · Виїзд", 88, 20, 8, 8, "exit");

  // The plan gives outside dimensions. The 0.5 m walls sit inside each footprint.
  function wall(name: string, x: number, y: number, w: number, d: number) {
    place(name, at(x + w/2, y + d/2, 2), [w, 4, d], "wall");
  }
  const depot = "02 · Стіна депо", station = "05 · Стіна насосної";
  for (const [x, a, b] of [[22,18,22],[45.5,22,26],[64,22,26],[87.5,22,26]]) {
    const west = x < 46, name = west ? depot : station;
    wall(name, x, west ? 12 : 18, .5, a - (west ? 12 : 18));
    wall(name, x, b, .5, (west ? 30 : 38) - b);
  }
  for (const [y, doorway] of [[12,42],[29.5,32],[18,82],[37.5,72]]) {
    const west = y === 12 || y === 29.5, x = west ? 22.5 : 64.5, name = west ? depot : station;
    wall(name, x, y, doorway - 2 - x, .5);
    wall(name, doorway + 2, y, x + 23 - doorway - 2, .5);
  }
  // A rail stores its two endpoints as a rotated, editable sill. In Play a
  // full-height barrier follows it so a running jump cannot bypass the puzzle.
  function rail(x: number, y: number, endX: number, endY: number, low = 0, high = low) {
    const run = Math.hypot(endX - x, endY - y);
    const sill = place("Огорожа", at((x + endX)/2, (y + endY)/2, (low + high)/2 + .07),
      [Math.hypot(run, high - low), .14, .12], "fence");
    sill.rotation = [0, Math.atan2(endY-y, endX-x), Math.atan2(high-low, run)];
    return sill;
  }
  rail(4,4,18,4); rail(4,4,4,16); rail(18,4,18,16); rail(4,16,10,16); rail(14,16,18,16);
  rail(10,16,10,22); rail(14,16,14,18); rail(10,22,22,22); rail(14,18,22,18);
  for (const x of [28,36,68,76]) rail(x, x < 40 ? 30 : 38, x, 50, 0, 2);
  rail(28,58,76,58,2); rail(36,50,68,50,2); rail(28,50,28,58,2); rail(76,50,76,58,2);
  rail(38,4,38,12); rail(38,4,86,4); rail(86,4,86,18); rail(46,12,78,12); rail(78,12,78,18);
  for (const y of [22,26]) rail(46,y,64,y);
  rail(88,20,96,20); rail(88,28,96,28); rail(96,20,96,28);

  for (const x of [42.5,51.5,60.5]) {
    place("03 · Гідропоніка", at(x, x === 51.5 ? 41 : 40, -.56), [5, 1.3, 10], "garden").physics = "none";
  }
  for (const x of [51.5,60.5,69.5]) place("04 · Труби", at(x, 5.75, .29), [5, .58, 1.5], "pipes");
  place("02 · Верстак", at(28,14.75,.55), [8,1.1,2.5], "pipes");
  place("02 · Міра", at(27.5,25.5,.13), [1.65,.26,1.65], "mira");
  place("05 · Щит живлення", at(68,33.5,1.15), [4,2.3,3], "switch");
  place("05 · Насос", at(82.5,33.5,.39), [5,.78,3], "pump");
  place("05 · Пульт воріт", at(65.2,26.9,.68), [.85,1.36,.8], "release");
  for (const x of [72.125,79.875]) place("05 · Шахта", at(x,24,-2.3), [.25,4.4,8]);
  for (const y of [20.125,27.875]) place("05 · Шахта", at(76,y,-2.3), [7.5,4.4,.25]);
  floor("05 · Ліфт", 72,20,8,8, "lift", -4);
  place("05 · Вода", at(76,24,-.27), [7.49,.04,7.49], "water").physics = "none";
  place("05 · Модуль", at(76,24,-3.18), [4,1.64,4], "module");
  place("05 · Ворота в депо", at(49,24,2), [.44,4,4], "gate");
  place("06 · Ворота виїзду", at(87.75,24,2), [.44,4,4], "shutter");
  place("02 · Дрезина", at(39,24,.115), [6,.23,3], "cart");

  // 07–09: the junction. The yard is fenced, the hall is the only way to the dispatch office.
  const firstStationObject = objects.length;
  const U = (u: number) => gateX + 48 + u, V = (v: number) => 52 + v;
  floor("07 · Двір станції", U(-62), V(-46), 62, 56, "yard");
  floor("08 · Склад", U(-50), V(-42), 32, 28, "hall", .12);
  floor("09 · Диспетчерська", U(-28), V(-42), 10, 10, "office", .16);
  const line = "07 · Стіна перегону", hall = "08 · Стіна складу", office = "09 · Стіна диспетчерської";
  wall(line, U(-.25), V(-46), .5, 42.5); wall(line, U(-.25), V(3.5), .5, 6.5);
  wall(hall, U(-50), V(-14.5), .5, .5); wall(hall, U(-46.5), V(-14.5), 2.5, .5); wall(hall, U(-36), V(-14.5), 18, .5);
  wall(hall, U(-50), V(-42), 32, .5); wall(hall, U(-50), V(-41.5), .5, 27);
  wall(hall, U(-18.5), V(-41.5), .5, 21.5); wall(hall, U(-18.5), V(-17), .5, 2.5);
  wall(office, U(-28), V(-32), 9.5, .5); wall(office, U(-28), V(-41.5), .5, 3); wall(office, U(-28), V(-36), .5, 4);
  rail(U(-62),V(-46),U(-62),V(-3)); rail(U(-62),V(3),U(-62),V(10)); rail(U(-62),V(10),U(0),V(10)); rail(U(-62),V(-46),U(0),V(-46));
  // Bars to look through: the hall's tenants cannot see or be shot through them.
  rail(U(-44),V(-14.25),U(-36),V(-14.25), .12).greenhouse = "grate";
  for (const [u, v, length] of [[-44,-31,12],[-38,-31,12],[-32,-27,10],[-25,-24,8]]) {
    place("08 · Стелаж", junction(u, v, 1.42), [1.2, 2.6, length], "rack");
  }
  const fallen = place("08 · Стелаж", junction(-34.5, -38.6, .95), [1.2, 2.6, 6], "rack");
  fallen.rotation = [0, 1.25, 1.15];
  for (const [u, v, w, h, d] of [[-33,-17.5,1.4,1.4,1.4],[-22.5,-29.6,2.4,1.1,1.2],[-40.6,-21,1.4,1.4,1.4],[-47.5,-39,2.4,1.1,1.2],
    [-30.2,-40,1.4,1.4,1.4]]) place("08 · Ящик", junction(u, v, .12 + h/2), [w, h, d], "crate");
  for (const [u, v, w, h, d] of [[-23,-6.5,2.4,1.2,1.4],[-9,-9,1.4,1.4,1.4],[-41,-8,2.4,1.2,1.4],[-10.4,-9.6,1.4,.9,1.4]]) {
    place("07 · Ящик", junction(u, v, h/2), [w, h, d], "crate");
  }
  place("09 · Стіл", junction(-20.5, -39.6, .61), [3, .9, 1.2], "crate");
  place("09 · Ключ", junction(-20.5, -39.6, 1.15), [.5, .18, .3], "key").physics = "none";
  place("09 · Журнал зміни", junction(-26.6, -40.9, .91), [1.2, 1.5, .6], "log");
  place("09 · Аптечка", junction(-19.2, -33.2, .41), [.7, .5, .5], "medkit").physics = "none";
  place("07 · Замок воріт", junction(-2.6, -4.6, .68), [.85, 1.36, .8], "lock");
  place("07 · Ворота перегону", junction(0, 0, .3), [.4, .6, 7], "barrier");

  const stationObjects = objects.slice(firstStationObject);
  // The sortie begins in the bunker. Move this marker to the lookout to skip it.
  const start = place("01 · Старт", [...BUNKER_START], [1,1,1]);
  Object.assign(start, { type: "playerStart", physics: "none", gridTexture: false, color: "#64afa0" });
  start.rotation[1] = -halfTurn;
  for (const kind of ["gardener", "infected"] as const) {
    const guard = kind === "gardener";
    // Stand just off the stripe so the sleeping guard doesn't block the first pass.
    const actor = place(guard ? "03 · Садівник" : "04 · Заражений", guard ? at(55,55.15,2) : at(60,8), [1,1,1], kind);
    actor.type = "enemy";
    actor.physics = "none";
    actor.enemyKind = guard ? "guard" : "stalker";
    actor.rotation[1] = guard ? halfTurn : -halfTurn;
  }
  for (const [u, v, kind] of [[-41, -33, "stalker"], [-35, -36.5, "stalker"], [-30, -37.5, "robot"]] as const) {
    const actor = place(kind === "robot" ? "08 · Робот" : "08 · Сталкер", junction(u, v, .12), [1,1,1], "raider");
    actor.type = "enemy";
    actor.physics = "none";
    actor.enemyKind = kind;
    actor.rotation[1] = Math.PI;
    stationObjects.push(actor);
  }
  const bunkerObjects = bunker();
  objects.push(...bunkerObjects, ...landmarks(railway(), GATE_AT));
  objects.push(...depthProps(objects));
  level.spawn = [start.position[0], start.position[1] + 1.3, start.position[2]];
  return { level, stationObjects, bunkerObjects };
}

export function greenhouse(): LevelDocument {
  return plan().level;
}

/** Upgrade the working copy only. Never replace authored objects, group links or hero.
 * The first release used gh9-79…81 for the start and its two enemies, while the
 * first junction build reused those IDs for the three floors. */
export function upgradeGreenhouse(level: LevelDocument): LevelDocument {
  if (level.scenery !== "greenhouse" || (level.greenhouseRevision ?? 0) >= REVISION) return level;
  const upgraded = (level.greenhouseRevision ?? 0) >= 6 ? level : upgradePlan(level);
  // Revision 7 turned the gorge and the drums into objects of the level.
  const ids = new Set(upgraded.objects.map(o => o.id));
  return { ...upgraded, objects: [...upgraded.objects, ...depthProps(upgraded.objects).filter(o => !ids.has(o.id))], greenhouseRevision: REVISION };
}

function upgradePlan(level: LevelDocument): LevelDocument {
  const current = level.greenhouseRevision === 5 ? level.objects.slice() : level.objects.map(upgradeBlockout);
  const oldStart = deep(-51.4,10);
  const index = current.findIndex(o => o.type === "playerStart" && o.rotation[1] === halfTurn
    && oldStart.every((x,i)=>Math.abs(o.position[i]-x)<.001));
  if (index >= 0 && current.some(o=>o.greenhouse==="cell" && o.scale[0]===10)) {
    current[index] = {...current[index],position:[...BUNKER_START],rotation:[0,-halfTurn,0]};
    level = {...level,spawn:[BUNKER_START[0], BUNKER_START[1]+1.3, BUNKER_START[2]]};
  }
  if ((level.greenhouseRevision ?? 0) >= 4) return { ...level, objects: current, greenhouseRevision: REVISION };
  // Move only the original revision 3 console. Leave customised cabins and deletions intact.
  if (level.greenhouseRevision === 3) {
    const cage = level.objects.find(o => o.greenhouse === "cage"), old = deep(-3.7, 6.4, .68);
    const objects = current.map(o => cage && o.greenhouse === "hoist" &&
      old.every((v,i) => Math.abs(o.position[i] - v) < .001) ? { ...o, position: panelPosition(cage) } : o);
    return { ...level, objects, greenhouseRevision: REVISION };
  }
  const template = plan();
  const objects = current;
  const ids = new Set(objects.map(o => o.id));
  const parts = new Set(objects.map(o => o.greenhouse));
  const since = level.greenhouseRevision ?? 0;
  const hasStation = parts.has("yard") || parts.has("hall") || parts.has("office");
  // The start stays where the author has it: move it into the bunker room to begin below.
  if (!parts.has("vault") && !parts.has("cage")) for (const o of template.bunkerObjects) {
    while (ids.has(o.id)) o.id += "-b";
    ids.add(o.id);
    objects.push(o);
  }
  if (since < 2) for (const o of template.stationObjects) {
    const role = o.greenhouse;
    // A station already laid out by the author keeps its own walls, cover and spawns.
    if (role === "barrier" || role === "lock" || role === "key" || role === "medkit" || role === "log") {
      if (parts.has(role)) continue;
    } else if (hasStation) continue;
    while (ids.has(o.id)) o.id += "-station";
    ids.add(o.id);
    objects.push(o);
  }
  for (const o of template.level.objects) {
    // Landmarks deleted from a copy stay deleted. Add only the ones this revision introduced.
    if (o.type === "landmark" && !isProp(o.landmark) && !ids.has(o.id) && (since < 2 || DEPTH_LANDMARKS.includes(o.landmark!))) objects.push(o);
  }
  return { ...level, objects, greenhouseRevision: REVISION };
}
