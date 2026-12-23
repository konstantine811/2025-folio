import { presetEnvironment } from "../level-environment";
import { spawnFromLevel } from "../level-objects";
import type { LevelDocument, LevelObject, Vec3 } from "../level.types";

export type GreenhousePart =
  | "lookout" | "walk" | "depot" | "gallery" | "slope" | "service" | "shortcut" | "exit"
  | "wall" | "fence" | "garden" | "pipes" | "mira" | "switch" | "pump" | "release"
  | "water" | "lift" | "module" | "gate" | "shutter" | "cart" | "gardener" | "infected";

// Plan in metres, southwest corner (0,0), north towards -Z. Heights are deck tops.
export const at = (x: number, y: number, h = 0): Vec3 => [x - 48, h, 36 - y];
export const gardenerRoute = [at(57,56.5,2), at(72,56.5,2), at(72,46,4/3), at(72,56.5,2)];
const steel = "#294349", mint = "#64afa0", blue = "#608fac", sand = "#cb9160";
const halfTurn = Math.PI / 2;

export function greenhouse(): LevelDocument {
  const environment = presetEnvironment("day");
  Object.assign(environment, {
    skyColor: "#b6dcde", fogDensity: .006, sunColor: "#ffdfa4", sunIntensity: 2.35, sunAzimuth: 224,
    sunElevation: 32, ambientSky: "#d0f2ff", ambientGround: "#718584", ambientIntensity: .76, envIntensity: .5,
    particles: { ...environment.particles, color: "#f4ffbf", count: 380, size: 21, opacity: .55 },
  });
  const objects: LevelObject[] = [];
  const level: LevelDocument = {
    version: 1, id: "greenhouse-9", name: "Теплиця №9", updatedAt: new Date().toISOString(),
    scenery: "greenhouse", hero: "arah", spawn: at(11, 10, 1.3), objects, environment, enemyHealth: 65,
  };
  function place(name: string, position: Vec3, scale: Vec3, color: string, part?: GreenhousePart) {
    const item: LevelObject = {
      id: "gh9-" + objects.length, name, type: "box", position, scale, rotation: [0, 0, 0],
      physics: "static", gridTexture: false, color, ...(part && { greenhouse: part }),
    };
    objects.push(item);
    return item;
  }
  function floor(name: string, x: number, y: number, w: number, d: number, color: string, part?: GreenhousePart, top = 0) {
    return place(name, at(x + w/2, y + d/2, top - .22), [w, .44, d], color, part);
  }

  // Only coloured areas have supporting collision. Cut a real opening in the pump floor.
  floor("01 · Оглядовий майданчик", 4, 4, 14, 12, mint, "lookout");
  floor("01 · Перехід", 10, 16, 4, 2, mint);
  floor("01 · Міст у депо", 10, 18, 12, 4, mint, "walk");
  floor("02 · Депо", 22, 12, 24, 18, "#bca789", "depot");
  floor("03 · Верхня галерея", 28, 50, 48, 8, blue, "gallery", 2);
  for (const [x, y, length] of [[28, 30, 20], [68, 38, 12]]) {
    const ramp = place("03 · Рампа " + length + " м", at(x + 4, y + length/2, 1), [8, 2, length], blue, "slope");
    ramp.type = "ramp";
  }
  floor("04 · Сервісний обхід", 38, 4, 48, 8, sand, "service");
  floor("04 · До насосної", 78, 12, 8, 6, sand);
  floor("05 · Насосна / захід", 64, 18, 8, 20, "#95a6a2");
  floor("05 · Насосна / схід", 80, 18, 8, 20, "#95a6a2");
  floor("05 · Насосна / північ", 72, 28, 8, 10, "#95a6a2");
  floor("05 · Насосна / південь", 72, 18, 8, 2, "#95a6a2");
  floor("05 · Короткий шлях", 46, 22, 18, 4, "#649e84", "shortcut");
  floor("06 · Виїзд", 88, 20, 8, 8, "#7f9697", "exit");

  // The plan gives outside dimensions. The 0.5 m walls sit inside each footprint.
  function wall(name: string, x: number, y: number, w: number, d: number) {
    place(name, at(x + w/2, y + d/2, 2), [w, 4, d], steel, "wall");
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
      [Math.hypot(run, high - low), .14, .12], steel, "fence");
    sill.rotation = [0, Math.atan2(endY-y, endX-x), Math.atan2(high-low, run)];
  }
  rail(4,4,18,4); rail(4,4,4,16); rail(18,4,18,16); rail(4,16,10,16); rail(14,16,18,16);
  rail(10,16,10,22); rail(14,16,14,18); rail(10,22,22,22); rail(14,18,22,18);
  for (const x of [28,36,68,76]) rail(x, x < 40 ? 30 : 38, x, 50, 0, 2);
  rail(28,58,76,58,2); rail(36,50,68,50,2); rail(28,50,28,58,2); rail(76,50,76,58,2);
  rail(38,4,38,12); rail(38,4,86,4); rail(86,4,86,18); rail(46,12,78,12); rail(78,12,78,18);
  for (const y of [22,26]) rail(46,y,64,y);
  rail(88,20,96,20); rail(88,28,96,28); rail(96,20,96,28);

  for (const x of [42.5,51.5,60.5]) {
    place("03 · Гідропоніка", at(x, x === 51.5 ? 41 : 40, -.56), [5, 1.3, 10], "#284e46", "garden").physics = "none";
  }
  for (const x of [51.5,60.5,69.5]) place("04 · Труби", at(x, 5.75, .29), [5, .58, 1.5], steel, "pipes");
  place("02 · Верстак", at(28,14.75,.55), [8,1.1,2.5], "#836547", "pipes");
  place("02 · Міра", at(27.5,25.5,.13), [1.65,.26,1.65], "#24443c", "mira");
  place("05 · Щит живлення", at(68,33.5,1.15), [4,2.3,3], "#196889", "switch");
  place("05 · Насос", at(82.5,33.5,.39), [5,.78,3], steel, "pump");
  place("05 · Пульт воріт", at(65.2,26.9,.68), [.85,1.36,.8], steel, "release");
  for (const x of [72.125,79.875]) place("05 · Шахта", at(x,24,-2.3), [.25,4.4,8], steel);
  for (const y of [20.125,27.875]) place("05 · Шахта", at(76,y,-2.3), [7.5,4.4,.25], steel);
  floor("05 · Ліфт", 72,20,8,8, "#e3ad45", "lift", -4);
  place("05 · Вода", at(76,24,-.27), [7.49,.04,7.49], "#247f83", "water").physics = "none";
  place("05 · Модуль", at(76,24,-3.18), [4,1.64,4], "#e7a037", "module");
  place("05 · Ворота в депо", at(49,24,2), [.44,4,4], "#218576", "gate");
  place("06 · Ворота виїзду", at(87.75,24,2), [.44,4,4], "#c87836", "shutter");
  place("02 · Дрезина", at(39,24,.115), [6,.23,3], "#416677", "cart");

  const start = place("01 · Старт", at(11,10), [1,1,1], mint);
  start.type = "playerStart";
  start.physics = "none";
  start.rotation[1] = Math.PI;
  level.spawn = spawnFromLevel(level);
  for (const kind of ["gardener", "infected"] as const) {
    const guard = kind === "gardener";
    // Stand just off the stripe so the sleeping guard doesn't block the first pass.
    const actor = place(guard ? "03 · Садівник" : "04 · Заражений", guard ? at(55,55.15,2) : at(60,8), [1,1,1], steel, kind);
    actor.type = "enemy";
    actor.physics = "none";
    actor.enemyKind = guard ? "guard" : "stalker";
    actor.rotation[1] = guard ? halfTurn : -halfTurn;
  }
  return level;
}
