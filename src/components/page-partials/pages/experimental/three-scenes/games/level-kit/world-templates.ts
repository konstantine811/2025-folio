import { createDefaultLevel } from "./default-level";
import { industrialView } from "./industrial";
import { REDWALL_VIEW } from "./redwall";
import { rockSettings } from "./landscape/rocks";
import { LEVEL_DEMOS } from "./level-demos";
import { presetEnvironment } from "./level-environment";
import { contentItemByKey, createObject, spawnFromLevel } from "./level-objects";
import type { LevelDocument, LevelHero, Vec3 } from "./level.types";
import type { World } from "./worlds";

export const templates = {
  flow: ["Вітер · Висотний паркур", "Біг по стінах, сальто й підкати"],
  greenhouse: ["Теплиця №9", "Обрій · Перегін до станції"],
  industrial: ["Промзона", "Дахи, труби й естакада"],
  glacier: ["Білий розлом", "Льодовик і загублена експедиція"],
  redwall: ["Червона стіна", "Велика долина, сірий макет"],
  winter: ["Сніговий перевал", "Сніг і скеляста брама"],
  basalt: ["Нічний маяк", "Базальт і сигнальні вогні"],
  arah: ["Долина кілець", "Арах без сюжетної місії"],
  viter: ["Вітер · Два сонця", "Мальована пустеля без ворогів"],
  rocks: ["Кам’яний перевал", "Каньйон серед дюн"],
  foundry: ["Фабрика роботів", "Цех із хвилями ворогів"],
  stalker: ["Піщаний Сталкер", "Ближній бій"],
  robot: ["Робот-скелет", "Сутичка в пустелі"],
  weapons: ["Озброєння роботів", "Пила та кулемет"],
  parkour: ["Смуга перешкод", "Перелази, вис, лазіння по скелі"],
  blank: ["Чистий майданчик", "Підлога й точка старту"],
} as const;
export type TemplateId = keyof typeof templates;

function plateau(kind: "winter" | "basalt" | "blank") {
  const level = createDefaultLevel();
  const floor = level.objects[0];
  const start = level.objects.find(o => o.type === "playerStart")!;
  level.objects = [floor, start];
  if (kind === "blank") return level;
  const snow = kind === "winter";
  const env = level.environment = presetEnvironment(snow ? "overcast" : "night");
  floor.scale = [84, .4, 84];
  floor.position[1] = -.2;
  floor.gridTexture = false;
  floor.color = snow ? "#d7e2ee" : "#333144";
  const place = (key: string, at: Vec3) => {
    const object = createObject(contentItemByKey(key)!.make(), at);
    level.objects.push(object);
    return object;
  };
  if (snow) {
    place("snow", [0, 0, 8]).scale = [28, .19, 38];
    Object.assign(env.particles, { enabled: true, color: "#ffffff", count: 950, size: 32 });
    env.fogDensity = .034;
  } else {
    for (const x of [-3.2, 3.2]) {
      for (const z of [1, 10, 19]) {
        const color = z === 19 ? "#ffa25d" : "#55ccff";
        Object.assign(place("cylinder", [x, 1, z]), { scale: [.24, 2, .24], color });
        Object.assign(place("point-light", [x, 2.1, z]), { color, intensity: 20, distance: 8 });
      }
    }
  }
  for (let i = 0; i < 12; ++i) {
    const shape = i % 4 === 0 ? "slabs" : i % 3 === 0 ? "pillar" : "ridge";
    const large = i === 5 || i === 8 || i === 11;
    const x = (i % 2 ? 1 : -1) * (large ? 19 : 10.5 + 1.2 * Math.cos(i * 2));
    const rock = place("rocks-" + shape, [x, -.06, -3 + Math.floor(i / 2) * 6.8]);
    rock.rock = rockSettings({ shape, biome: kind, seed: 373 + 17 * i, size: large ? "L" : "M" });
    rock.rotation[1] = i * .73;
  }
  place("rocks-arch", [0, 0, 15]).rock = rockSettings({ shape: "arch", biome: kind, size: "L", seed: 173 });
  start.position = [0, 0, -4];
  return level;
}

// Copies get an independent identity. The scripted Arah mission has absolute
// coordinates and belongs only to the unmodified valley.
export function fromTemplate(id: TemplateId, hero: LevelHero): LevelDocument {
  const level = id === "winter" || id === "basalt" || id === "blank" ? plateau(id) : LEVEL_DEMOS[id]();
  return { ...level, id: crypto.randomUUID(), name: templates[id][0], hero,
    ...(id === "arah" ? { scenery: "arah" as const } : {}), spawn: spawnFromLevel(level) };
}

export function openingCamera(level: LevelDocument): NonNullable<World["camera"]> {
  if (level.scenery === "greenhouse") return { position: [0, 76, 43], yaw: 0, pitch: -1.12 };
  const view = industrialView(level);
  if (view) return view;
  const [x, y, z] = level.spawn;
  if (level.objects.some(o => o.id === "flow-start")) {
    return { position: [x + 3, y + 4, z - 7], yaw: Math.PI - .21, pitch: -.23 };
  }
  if (level.desertStyle === "twin-suns") {
    return { position: [x + 1.5, y + 2.5, z - 5], yaw: Math.PI - .23, pitch: -.12 };
  }
  if (level.objects.some(o => o.id === "redwall-start")) return REDWALL_VIEW;
  if (level.objects.some(o => o.id === "glacier-start")) {
    return { position: [x, y + 1.2, z + 4], yaw: 0, pitch: .12 };
  }
  // Behind the start, down the whole course.
  if (level.objects.some(o => o.id === "parkour-start")) {
    return { position: [x + 6, y + 6, z - 9], yaw: Math.PI - .25, pitch: -.27 };
  }
  const desert = level.objects.some(o => o.type === "desert" || o.type === "rocks");
  return desert
    ? { position: [x + 2, y + 4.3, z - 8], yaw: 3.03, pitch: -.23 }
    : { position: [x + 9, y + 6, z + 9], yaw: .68, pitch: -.45 };
}
