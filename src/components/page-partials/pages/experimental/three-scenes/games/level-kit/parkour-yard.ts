import { rockSettings, type RockSettings } from "./landscape/rocks";
import { presetEnvironment } from "./level-environment";
import { contentItemByKey, createObject } from "./level-objects";
import type { LevelDocument, LevelObject } from "./level.types";

/** Raise it for a new entry in `stations` and give the entry that number: saved copies get it too. */
const REVISION = 5;
const FLOOR = "Підлога";

const floor = () => createObject({ ...contentItemByKey("cube")!.make(), name: FLOOR, scale: [68, 0.2, 90] }, [9, -0.1, 8]);
type Station = { name: string; since: number; objects: LevelObject[] };

const block = (name: string, x: number, z: number, scale: [number, number, number], yaw = 0) => {
  const made = createObject({ ...contentItemByKey("cube")!.make(), name, scale }, [x, scale[1] / 2, z]);
  made.rotation = [0, yaw, 0];
  return made;
};
/** A block in the air, by the height of its top. */
const high = (name: string, x: number, z: number, scale: [number, number, number], top: number) =>
  Object.assign(block(name, x, z, scale), { position: [x, top - scale[1] / 2, z] as LevelObject["position"] });
const roof = (name: string, x: number, z: number, clear: number) => [
  ...[-1.7, 1.7].map(side => block("Опора", x + side, z, [.4, clear, 3])),
  Object.assign(block(name, x, z, [3.8, .3, 3]), { position: [x, clear + .15, z] as LevelObject["position"] }),
];
/** Holds in rows like bricks: from any of them the hands reach the next row,
 * and a leap to the side crosses the gaps. Ends on a flat top. */
const climbingWall = (x: number, z: number) => [
  block("Стіна для лазіння", x, z + 1.5, [10, 6.5, 3]),
  ...[
    [2, [-3.4, 0, 3.4], 2.3], [2.75, [-1.8, 1.7], 2.2], [3.45, [-3.6, 0, 3.5], 2], [4.15, [-1.9, 1.8], 2.2], [4.9, [-3.5, -.2, 3.4], 1.8], [5.65, [-1.8, 1.6], 2.4],
  ].flatMap(([top, spots, width], row) => (spots as number[]).map((spot, i) =>
    Object.assign(high("Зачіп", x + spot, z - .07, [width as number, .14, .14], (top as number) + (i % 2 ? .08 : 0)), { color: row % 2 ? "#d8873c" : "#c4532f" }))),
];
/** Natural rock with broken lips to hold on to. Its face looks at the start. */
const crag = (name: string, x: number, z: number, size: RockSettings["size"], seed: number) => {
  const stone = createObject({ ...contentItemByKey("rocks-crag")!.make(), name }, [x, -.05, z]);
  stone.rock = rockSettings({ shape: "crag", size, seed, debris: 20 });
  stone.rotation[1] = Math.PI;
  return stone;
};

const item = (key: string, name: string, x: number, z: number, yaw: number, more: Partial<LevelObject> = {}) => {
  const made = createObject({ ...contentItemByKey(key)!.make(), name, ...more }, [x, 0, z]);
  made.rotation = [0, yaw, 0];
  return made;
};
/** Peaceful people get a hand or a shoulder in passing. These keep to their place, */
const bystander = (x: number, z: number, yaw: number, name = "Перехожий") => item("civilian", name, x, z, yaw, { dummy: { role: "stay" } });
/** and these walk about. */
const stroller = (x: number, z: number) => item("civilian", "Покупець", x, z, x * 2.1 + z);

/** A street of stalls behind the start, with sellers, buyers and people who stopped to talk. */
const market = (): LevelObject[] => {
  const out = [
    block("Стовп ринку", -3.3, -11, [.3, 3.3, .3]), block("Стовп ринку", 3.3, -11, [.3, 3.3, .3]),
    Object.assign(high("Ринок", 0, -11, [7.4, .6, .22], 3.7), { color: "#b8392e", gridTexture: false }),
  ];
  const kinds = ["fruit", "cloth", "pots", "bread"];
  for (const side of [-1, 1]) kinds.forEach((_, i) => {
    const kind = kinds[(i + (side > 0 ? 2 : 0)) % 4], z = -14.5 - i * 4.3, yaw = -side * Math.PI / 2;
    out.push(item("stall-" + kind, "Ятка", side * 4.4, z, yaw), bystander(side * 4.72, z + .25 * side, yaw, "Продавець"));
  });
  out.push(item("market-goods", "Крам", -4.6, -11.9, .5), item("market-goods", "Крам", 4.7, -30.2, 2.4), item("market-goods", "Крам", -4.5, -30.3, -.7));
  // Two who talk in the middle, three at the far end.
  out.push(bystander(-.5, -20.6, Math.PI / 2, "Співрозмовник"), bystander(.5, -20.5, -Math.PI / 2, "Співрозмовник"),
    bystander(.2, -30.4, 0, "Співрозмовник"), bystander(-.45, -29.3, 2.2, "Співрозмовник"), bystander(.95, -29.4, -2.2, "Співрозмовник"));
  for (const [x, z] of [[-1.6, -13], [1.4, -14.6], [-2.2, -16.8], [2.1, -18.2], [-1.2, -18.6], [1.8, -22.4], [-2, -23.2], [.2, -24.8], [2.2, -26.8], [-1.8, -27.4]]) out.push(stroller(x, z));
  return out;
};

/** What came after the first yard, in the order it was built. A saved copy lacks a station
 * when it has nothing of the name the station goes by. */
const stations = (): Station[] => [
  // On the right: a roof for a knee, one for a crawl and a slope to lie on.
  { name: "Низький прохід", since: 1, objects: roof("Низький прохід", 8, 11, 1.45) },
  { name: "Лаз", since: 1, objects: roof("Лаз", 8, 18, .85) },
  { name: "Схил", since: 1, objects: [Object.assign(block("Схил", 8, 27, [5, .3, 7]), { position: [8, .75, 27], rotation: [-.3, 0, 0] })] },
  // Further right: everything for the hands. A fence to get over,
  { name: "Паркан", since: 1, objects: [block("Паркан", 17, 0, [6, 2.2, .3])] },
  // walls to leap between while hanging, each at a height of its own,
  { name: "Стіна для стрибків на руках", since: 1, objects: [
    block("Стіна для стрибків на руках", 16, 8, [2.2, 2.4, 1.2]),
    block("Стіна для стрибків на руках", 19.4, 8, [2.2, 2.4, 1.2]),
    block("Стіна для стрибків на руках", 22.9, 8, [2.2, 2.7, 1.2]),
  ] },
  // an edge that goes from a wall to a beam with nothing for the feet,
  { name: "Балка для вису", since: 1, objects: [
    block("Стіна під карнизом", 15, 16, [2.4, 2.5, 1.2]),
    high("Балка для вису", 18.6, 16, [4.8, .35, 1.2], 2.5),
    block("Стіна під карнизом", 22.2, 16, [2.4, 2.5, 1.2]),
  ] },
  // a pit to jump and catch the far side,
  { name: "Край, за який хапаються в стрибку", since: 1, objects: [
    block("Розгін", 17, 25, [4, 1.3, 5]),
    block("Край, за який хапаються в стрибку", 17, 31.6, [4, 2.9, 2]),
  ] },
  // and a tower: climb it in three steps, jump off on the run or on the spot.
  { name: "Вежа, перший ярус", since: 1, objects: [
    block("Вежа, перший ярус", 25.5, 22, [4, 2.1, 3]),
    block("Вежа, другий ярус", 25.5, 25.5, [4, 4.2, 4]),
    block("Вежа, третій ярус", 25.5, 29.5, [4, 6.2, 4]),
  ] },
  { name: "Стіна для лазіння", since: 1, objects: climbingWall(31, 4) },
  // Behind it real rock: a low one to learn on and a high one.
  { name: "Скеля для лазіння", since: 1, objects: [crag("Скеля для лазіння", 35.5, 21, "M", 173)] },
  { name: "Висока скеля для лазіння", since: 1, objects: [crag("Висока скеля для лазіння", 28, 45, "L", 312)] },
  // On the left: blocks to leap between, each gap wider than the last. The end takes a sprint.
  { name: "Ящик для стрибків", since: 2, objects: ([
    // near face, depth, height of the top
    [2, 2.4, 1], [5.6, 2.2, 1], [9.2, 2.2, 1.4], [13, 2.2, .8], [17, 2.4, 1.3], [22, 3, 1.3], [28.2, 3, 1.6],
  ] as const).map(([near, depth, top]) => block("Ящик для стрибків", -17, near + depth / 2, [2.2, top, depth])) },
  // Beside them: a corridor within reach of both hands, and people in the way behind it.
  { name: "Вузький коридор", since: 3, objects: [
    ...[-.7, .7].map(side => block("Вузький коридор", -12.8 + side, 4, [.3, 2.6, 8])),
    bystander(-13.3, 11, Math.PI), bystander(-12.1, 12.6, 2.4), bystander(-13, 14.2, -2.2), bystander(-11.9, 15.2, Math.PI), bystander(-13.9, 15.6, 1.2),
  ] },
  { name: "Ринок", since: 4, objects: market() },
  // From a low box over a gap to one the hands have to catch.
  { name: "Ящик перед високим", since: 5, objects: [
    block("Ящик перед високим", 24, -2, [2.2, 1, 2.2]),
    block("Високий ящик через проміжок", 24, 2.2, [4, 3, 3]),
  ] },
];

/** Bars, walls and blocks of every size the pilot hurdles, vaults or climbs on Space,
 * and roofs to pass under on a knee (C) or crawling (Z). */
export function parkourYard(): LevelDocument {
  const start = createObject({ type: "playerStart", name: "PlayerStart", rotation: [0, 0, 0], scale: [1, 1, 1], physics: "none" }, [0, 0, -5]);
  start.id = "parkour-start";
  return {
    version: 1, parkourRevision: REVISION, id: "parkour-preview", name: "Смуга перешкод", updatedAt: new Date().toISOString(),
    hero: "arah", spawn: [0, 1.3, -5], environment: presetEnvironment("day"),
    objects: [
      floor(),
      start,
      // Straight ahead: every way over in one run.
      block("Стінка по пояс", 0, 0, [5, 1, .4]),
      block("Низький бар’єр", 0, 7, [5, .5, .3]),
      block("Товста перегорода", 0, 14, [5, 1.2, 1.6]),
      block("Платформа", 0, 22, [5, 1.1, 5]),
      block("Парапет", 0, 31, [5, 1.3, .6]),
      block("Висока стіна", 0, 40, [5, 3, .5]),
      // Beside it: a slanted wall, two walls too close together, a block under a low ceiling.
      block("Стінка навскоси", 8, 2, [5, 1, .5], .6),
      block("Подвійна стінка", -8, 0, [4, 1, .4]),
      block("Подвійна стінка", -8, 1.3, [4, 2.4, .4]),
      block("Блок під стелею", -8, 9, [4, 1.1, 4]),
      ...[-10.3, -5.7].map(x => block("Опора", x, 9, [.4, 2, 4])),
      Object.assign(block("Стеля", -8, 9, [5, .3, 4]), { position: [-8, 2.15, 9] }),
      ...stations().flatMap(s => s.objects),
    ],
  };
}

/** Old copies of the yard get the stations they lack. What the author built, moved or, since then, deleted stays so. */
export function upgradeParkour(level: LevelDocument): LevelDocument {
  const since = level.parkourRevision ?? 0;
  if (since >= REVISION || !level.objects.some(o => o.id === "parkour-start")) return level;
  const names = new Set(level.objects.map(o => o.name));
  const added = stations().filter(s => s.since > since && !names.has(s.name)).flatMap(s => s.objects);
  // The floor has to reach under them.
  const objects = level.objects.map(o => since < 4 && o.name === "Перехожий" && o.dummy?.role === "none" ? { ...o, dummy: { ...o.dummy, role: "stay" as const } }
    : o.name === FLOOR && o.type === "box" && !o.rotation.some(Boolean) && added.length ? { ...o, ...grown(o) } : o);
  return { ...level, objects: [...objects, ...added], parkourRevision: REVISION };
}

function grown({ position, scale }: LevelObject): Pick<LevelObject, "position" | "scale"> {
  const full = floor(), at: LevelObject["position"] = [...position], size: LevelObject["scale"] = [...scale];
  for (const axis of [0, 2]) {
    const low = Math.min(position[axis] - scale[axis] / 2, full.position[axis] - full.scale[axis] / 2);
    const high = Math.max(position[axis] + scale[axis] / 2, full.position[axis] + full.scale[axis] / 2);
    at[axis] = (low + high) / 2;
    size[axis] = high - low;
  }
  return { position: at, scale: size };
}
