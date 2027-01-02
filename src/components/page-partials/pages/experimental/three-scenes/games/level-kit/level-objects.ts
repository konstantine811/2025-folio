import { BLOCKOUT } from "./blockout";
import { readPoses } from "../../character-controller/character-animation/pose-corrections";
import { FLASHLIGHT_HEAD_RADIUS, FLASHLIGHT_SCALE, FLASHLIGHT_URL } from "../../character-controller/character-attachment/flashlight-model";
import { isBlade, isRobotWeapon } from "../../character-controller/rifle/weapons";
import { ENEMY_KIND_LIST, ENEMY_KINDS } from "./enemies/enemy-kinds";
import { newRockSeed, rockSettings, rockShapeKeys, rockShapes } from "./landscape/rocks";
import { desertDefaults, desertScale, glacierDefaults, sandColor } from "./landscape/desert";
import { GLACIER_SIZE } from "./landscape/glacier-height";
import { upgradeGreenhouse } from "./greenhouse/layout";
import { upgradeParkour } from "./parkour-yard";
import { upgradeRedwall } from "./redwall";
import type { LevelDocument, LevelObject, LevelObjectType, Vec3 } from "./level.types";

/** Capsule center sits this far above the PlayerStart marker (feet). */
export const SPAWN_CAPSULE_LIFT = 1.3;

export const PLAYER_START_TYPE: LevelObjectType = "playerStart";

/** The hand flashlight's model: centred on its barrel, which is this thick (m). */
export const FLASHLIGHT_ASSET = FLASHLIGHT_URL;
/** lying on its side, on the head */
const FLASHLIGHT_REST = FLASHLIGHT_HEAD_RADIUS;

export const TYPE_ICON: Record<LevelObjectType, string> = {
  box: "◼",
  cylinder: "⬤",
  sphere: "●",
  ramp: "◢",
  stairs: "▟",
  pointLight: "✦",
  glb: "▲",
  desert: "◒",
  glacier: "❄",
  beacon: "◈",
  rocks: "⛰",
  deformable: "❄",
  foundry: "◉",
  banner: "⚐",
  weaponRack: "⚔",
  landmark: "♧",
  enemy: "☠",
  playerStart: "⚑",
};

export type ContentItem = {
  key: string;
  label: string;
  category: "Shapes" | "Building" | "Landscape" | "Surfaces" | "Lights" | "Models" | "Items";
  icon: string;
  thumbnail?: string;
  make: () => Omit<LevelObject, "id" | "position">;
};

const base = {
  rotation: [0, 0, 0] as Vec3,
  physics: "static" as const,
};

export const CONTENT_ITEMS: ContentItem[] = [
  { key: "cube", label: "Cube", category: "Shapes", icon: "◼", make: () => ({ ...base, type: "box", name: "Cube", scale: [1, 1, 1], ...BLOCKOUT }) },
  { key: "cylinder", label: "Cylinder", category: "Shapes", icon: "⬤", make: () => ({ ...base, type: "cylinder", name: "Cylinder", scale: [1, 1, 1], ...BLOCKOUT }) },
  { key: "sphere", label: "Sphere", category: "Shapes", icon: "●", make: () => ({ ...base, type: "sphere", name: "Sphere", scale: [1, 1, 1], ...BLOCKOUT }) },
  { key: "ramp", label: "Ramp", category: "Shapes", icon: "◢", make: () => ({ ...base, type: "ramp", name: "Ramp", scale: [2, 1, 3], ...BLOCKOUT }) },

  { key: "foundry", label: "Фабрика роботів", category: "Building", icon: "◉",
    make: () => ({ ...base, type: "foundry", name: "Фабрика роботів", scale: [1, 1, 1], banners: true, robotLimit: 12, waveSeconds: 4 }) },
  { key: "banner", label: "Прапор", category: "Building", icon: "⚐",
    make: () => ({ ...base, type: "banner", name: "Прапор", scale: [1, 1, 1], physics: "none" }) },
  { key: "weapon-rack", label: "Стійка зі зброєю", category: "Items", icon: "⚔",
    make: () => ({ ...base, type: "weaponRack", name: "Стійка зі зброєю", scale: [1, 1, 1] }) },
  { key: "floor", label: "Floor 4×4", category: "Building", icon: "▭", make: () => ({ ...base, type: "box", name: "Floor", scale: [4, 0.2, 4], ...BLOCKOUT }) },
  { key: "wall", label: "Wall 4×3", category: "Building", icon: "▯", make: () => ({ ...base, type: "box", name: "Wall", scale: [4, 3, 0.2], ...BLOCKOUT }) },
  { key: "pillar", label: "Pillar", category: "Building", icon: "▮", make: () => ({ ...base, type: "box", name: "Pillar", scale: [0.5, 3, 0.5], ...BLOCKOUT }) },
  { key: "stairs", label: "Stairs", category: "Building", icon: "▟", make: () => ({ ...base, type: "stairs", name: "Stairs", scale: [2, 2, 4], steps: 8, ...BLOCKOUT }) },
  { key: "platform", label: "Platform", category: "Building", icon: "▬", make: () => ({ ...base, type: "box", name: "Platform", scale: [3, 0.4, 3], ...BLOCKOUT }) },
  { key: "crate", label: "Physics crate", category: "Building", icon: "▣", make: () => ({ ...base, type: "box", name: "Crate", scale: [0.8, 0.8, 0.8], ...BLOCKOUT, physics: "dynamic" }) },

  {
    key: "desert", label: "Desert", category: "Landscape", icon: "◒",
    make: () => ({ ...base, type: "desert", name: "Desert", scale: [...desertScale], color: sandColor, desert: { ...desertDefaults } }),
  },

  { key: "glacier", label: "Льодовик", category: "Landscape", icon: "❄",
    make: () => ({ ...base, type: "glacier", name: "Льодовик", scale: [...GLACIER_SIZE], color: "#e1eaf5",
      desert: { ...glacierDefaults } }) },
  ...["Скеля з ребрами", "Скеля навхрест", "Уламок скелі"].map((label, variant): ContentItem => ({
    key: "cliff-" + variant, label, category: "Landscape", icon: "⛰",
    make: () => ({ ...base, type: "landmark", landmark: "cliff", variant, name: label, scale: [1, 1, 1], physics: "static" }) })),
  ...["Прожектор на кронштейні", "Сигнальний вогонь", "Підвісна лампа"].map((label, variant): ContentItem => ({
    key: "lamp-" + variant, label, category: "Lights", icon: "💡",
    make: () => ({ ...base, type: "landmark", landmark: "lamp", variant, name: label, color: "#ff2a1c", scale: [1, 1, 1], physics: "none" }) })),
  ...[["post-shell", "Будівля застави"], ["post-trim", "Вікна застави"]].map(([key, label]): ContentItem => ({
    key, label, category: "Shapes", icon: "⌂",
    make: () => ({ ...base, type: "glb", name: label, scale: [1, 1, 1], asset: `/3d-models/redwall/${key}.glb` }) })),
  ...[
    ["metal_tool_chest", "Скриня з інструментом"],
    ["steel_frame_shelves_01", "Сталевий стелаж"],
    ["steel_frame_shelves_03", "Широкий стелаж"],
    ["portable_generator", "Генератор"],
    ["tool_cart", "Візок з інструментом"],
    ["vintage_radio_transceiver", "Рація"],
    ["old_bed_frame", "Залізне ліжко"],
    ["metal_office_desk", "Сталевий стіл"],
    ["utility_box_02", "Електрошафа"],
    ["power_box_01", "Блок живлення"],
    ["metal_jerrycan", "Каністра"],
    ["old_tyre", "Стара шина"],
    ["korean_fire_extinguisher_01", "Вогнегасник"],
    ["wooden_crate_02", "Дерев’яний ящик"],
    ["barrel_03", "Бочка"],
    ["barrel_stove", "Піч із бочки"],
    ["metal_stool_02", "Табурет"],
    ["old_military_crate", "Військовий ящик"],
    ["propane_tank", "Газовий балон"],
    ["vintage_electric_kettle", "Чайник"],
    ["russian_food_cans_01", "Консерви"],
    ["rubber_boots", "Гумові чоботи"],
    ["painted_wooden_cabinet", "Дерев’яна шафа"],
    ["bench_vice_01", "Лещата"],
    ["woodentable_01", "Дерев’яний стіл"],
    ["metal_toolbox", "Ящик для інструменту"]
  ].map(([key, label]): ContentItem => ({
    key: "prop-" + key, label, category: "Items", icon: "▣",
    make: () => ({ ...base, type: "glb", name: label, scale: [1, 1, 1], asset: `/3d-models/redwall/props/${key}.glb` }) })),
  { key: "truck", label: "Всюдихід", category: "Items", icon: "🚙",
    make: () => ({ ...base, type: "landmark", landmark: "truck", name: "Всюдихід", scale: [1, 1, 1], physics: "static" }) },
  { key: "spruce", label: "Ялинка", category: "Landscape", icon: "🌲",
    make: () => ({ ...base, type: "landmark", landmark: "spruce", name: "Ялинка", scale: [1, 1, 1], physics: "static" }) },
  { key: "beacon", label: "Маяк експедиції", category: "Items", icon: "◈",
    make: () => ({ ...base, type: "beacon", name: "Маяк експедиції", scale: [1, 1, 1] }) },
  ...rockShapeKeys.map((shape): ContentItem => ({
    key: "rocks-" + shape, label: rockShapes[shape], category: "Landscape",
    thumbnail: shape === "cliff" || shape === "crag" ? undefined : "/textures/rocks/" + shape + ".png",
    icon: { boulder: "⬟", slabs: "▰", pillar: "▟", ridge: "◢", arch: "∩", cluster: "⛰", cliff: "◭", crag: "◮" }[shape],
    make: () => ({ ...base, type: "rocks", name: rockShapes[shape], scale: [1, 1, 1],
      rock: rockSettings({ shape, seed: newRockSeed() }) }),
  })),

  // origin at the bottom of the layer; scale X/Z = area, Y = layer depth
  { key: "snow", label: "Snow field", category: "Surfaces", icon: "❄", make: () => ({ ...base, type: "deformable", name: "Snow", surface: "snow", scale: [12, 0.3, 12], color: "#f4f7fb", physics: "none" }) },
  { key: "sand", label: "Sand field", category: "Surfaces", icon: "≋", make: () => ({ ...base, type: "deformable", name: "Sand", surface: "sand", scale: [12, 0.15, 12], color: "#dcbb84", physics: "none" }) },

  // One tile per enemy kind. The rifleman keeps no `enemyKind`, as in older saves.
  ...ENEMY_KIND_LIST.map((kind): ContentItem => {
    const { name, content } = ENEMY_KINDS[kind];
    return {
      key: content.key, label: name, category: "Items", icon: content.icon,
      make: () => ({ ...base, type: "enemy", ...(kind !== "guard" && { enemyKind: kind }), name, scale: [1, 1, 1], physics: "none" }),
    };
  }),
  { key: "civilian", label: "Мирний житель", category: "Items", icon: "☺",
    make: () => ({ ...base, type: "enemy", enemyKind: "dummy", name: "Мирний житель", scale: [1, 1, 1], physics: "none", dummy: { role: "stroll" } }) },
  // Props: a table and the flashlight the player picks up from it (E).
  { key: "scifi-table", label: "Sci-fi table", category: "Items", icon: "▭", make: () => ({ ...base, type: "glb", name: "Table", scale: [1, 1, 1], asset: "/3d-models/props/scifi-table.glb" }) },
  { key: "flashlight-pickup", label: "Flashlight", category: "Items", icon: "🔦", make: () => ({ ...base, type: "glb", name: "Flashlight", scale: [FLASHLIGHT_SCALE, FLASHLIGHT_SCALE, FLASHLIGHT_SCALE], asset: FLASHLIGHT_ASSET, pickup: "flashlight", physics: "none" }) },

  { key: "point-light", label: "Point light", category: "Lights", icon: "✦", make: () => ({ ...base, type: "pointLight", name: "Point light", scale: [1, 1, 1], color: "#ffe9b0", intensity: 8, distance: 12, physics: "none" }) },

  ...(
    [
      ["tree", "Tree", "/3d-models/cubic-worlds-model/tree.glb", "🌲"],
      ["rock-m", "Rock", "/3d-models/cubic-worlds-model/rock_middle.glb", "🪨"],
      ["rock-s", "Small rock", "/3d-models/cubic-worlds-model/rock_small.glb", "🪨"],
      ["tent", "Tent", "/3d-models/cubic-worlds-model/tent.glb", "⛺"],
      ["campfire", "Campfire", "/3d-models/cubic-worlds-model/campfire.glb", "🔥"],
      ["house", "House", "/3d-models/cubic-worlds-model/house.glb", "🏠"],
      ["box-glb", "Wood box", "/3d-models/cubic-worlds-model/simple_box.glb", "📦"],
      ["plank", "Plank", "/3d-models/cubic-worlds-model/plank.glb", "🪵"],
      ["lamp", "Lamp", "/3d-models/cubic-worlds-model/propeller-lamp.glb", "💡"],
      ["bedroll", "Bedroll", "/3d-models/cubic-worlds-model/bedroll.glb", "🛏"],
      ["stall-fruit", "Ятка з фруктами", "/3d-models/market/stall-fruit.glb", "🍎"],
      ["stall-cloth", "Ятка з тканинами", "/3d-models/market/stall-cloth.glb", "🧵"],
      ["stall-pots", "Ятка з горщиками", "/3d-models/market/stall-pots.glb", "🏺"],
      ["stall-bread", "Ятка з хлібом", "/3d-models/market/stall-bread.glb", "🥖"],
      ["market-goods", "Крам: ящики й бочка", "/3d-models/market/goods.glb", "📦"],
      ["dune-tower", "Dune tower", "/3d-models/dune/tower.glb", "🗼"],
      ["dirty-room", "Dirty room", "/3d-models/dirty-room/room.glb", "🏚"],
    ] as const
  ).map(
    ([key, label, asset, icon]): ContentItem => ({
      key,
      label,
      category: "Models",
      icon,
      make: () => ({ ...base, type: "glb", name: label, scale: [1, 1, 1], asset }),
    }),
  ),
];

export function contentItemByKey(key: string) {
  return CONTENT_ITEMS.find((item) => item.key === key) ?? null;
}

/** Distance from object origin down to its lowest point (local origin conventions). */
export function bottomOffset(object: Pick<LevelObject, "type" | "scale" | "pickup">): number {
  // the flashlight lies on its side: its origin is on the barrel axis
  if (object.pickup === "flashlight") return FLASHLIGHT_REST * object.scale[1];
  switch (object.type) {
    case "foundry":
    case "banner":
    case "weaponRack":
    case "landmark":
    case "glb":
    case "rocks":
    case "desert":
    case "glacier":
    case "beacon":
    case "deformable":
    case "enemy":
    case "playerStart":
      return 0; // origin at the feet / model bottom
    case "pointLight":
      return -2; // float lights 2 m above the hit point
    default:
      return object.scale[1] / 2;
  }
}

export function createObject(
  partial: Omit<LevelObject, "id" | "position">,
  position: Vec3,
): LevelObject {
  // Content templates share a default rotation. Each placement owns its transform.
  return { ...partial, id: crypto.randomUUID(), position: [...position],
    rotation: [...partial.rotation], scale: [...partial.scale] };
}

export function cloneObject(source: LevelObject, offset: Vec3 = [0, 0, 0]): LevelObject {
  return {
    ...source,
    id: crypto.randomUUID(),
    position: [
      source.position[0] + offset[0],
      source.position[1] + offset[1],
      source.position[2] + offset[2],
    ],
    rotation: [...source.rotation],
    scale: [...source.scale],
  };
}

export function isPlayerStart(object: LevelObject) {
  return object.type === "playerStart";
}

export function spawnFromLevel(level: LevelDocument): Vec3 {
  const start = level.objects.find(isPlayerStart);
  if (!start) return level.spawn;
  return [start.position[0], start.position[1] + SPAWN_CAPSULE_LIFT, start.position[2]];
}

/** Old drafts had no PlayerStart object — create one from `spawn`. */
export function migrateLevel(level: LevelDocument): LevelDocument {
  level = upgradeRedwall(upgradeParkour(upgradeGreenhouse(level)));
  const validBlade = (o:LevelObject) => o.blade === undefined || (o.type === "playerStart" && isBlade(o.blade));
  if (level.objects.some(o => !validBlade(o))) {
    level = {...level,objects:level.objects.map(o=>validBlade(o) ? o : {...o,blade:undefined})};
  }
  // Drop weapons this build no longer knows.
  if (level.objects.some(o => o.weapon !== undefined && !isRobotWeapon(o.weapon))) {
    level = { ...level, objects: level.objects.map(o =>
      o.weapon === undefined || isRobotWeapon(o.weapon) ? o : { ...o, weapon: undefined }) };
  }
  if (level.poses) level = { ...level, poses: readPoses(level.poses) };
  if (level.objects.some(isPlayerStart)) return level;
  const [x, y, z] = level.spawn ?? [0, 1.3, 0];
  return {
    ...level,
    objects: [
      ...level.objects,
      {
        id: crypto.randomUUID(),
        type: "playerStart",
        name: "PlayerStart",
        position: [x, Math.max(0, y - SPAWN_CAPSULE_LIFT), z],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        physics: "none",
      },
    ],
  };
}
