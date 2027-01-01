import { loadArah } from "../arah/level";
import { greenhouse } from "./greenhouse/layout";
import { industrial } from "./industrial";
import { glacier } from "./glacier";
import { redwall } from "./redwall";
import { presetEnvironment } from "./level-environment";
import { contentItemByKey, createObject } from "./level-objects";
import { createStalkerPreview } from "./default-level";
import { desertSettings, duneSampler } from "./landscape/desert";
import { rockSettings, type RockSettings } from "./landscape/rocks";
import { parkourYard } from "./parkour-yard";
import { flowCourse } from "./flow-course";
import type { DummyRole } from "./enemies/dummy-settings";
import type { LevelDocument, LevelObject } from "./level.types";

/** Two robots at 40 HP: a saw in melee range and a machine gunner behind it. */
function robotWeapons(): LevelDocument {
  const preview = createStalkerPreview("robot");
  preview.id = "robot-weapons-preview";
  preview.name = "Озброєння роботів";
  preview.enemyHealth = 40;
  const robot = preview.objects.find(o => o.type === "enemy")!;
  robot.weapon = "saw";
  robot.position = [1, 1, 2];
  preview.objects.push({ ...robot, id: crypto.randomUUID(), weapon: "machineGun",
    position: [7, 1, 8], rotation: [0, Math.atan2(-4, -14), 0] });
  return preview;
}

function rockPass(): LevelDocument {
  const level = createStalkerPreview("robot");
  level.id = "rock-pass-preview";
  level.name = "Кам’яний перевал";
  level.objects = level.objects.filter(o => o.type !== "enemy");
  const sand = level.objects.find(o => o.type === "desert")!;
  sand.scale[1] = 1.35;
  sand.position[1] = -.16;
  const dunes = duneSampler(desertSettings(sand.desert));
  const ground = (x: number, z: number) => sand.position[1] + dunes(x,z)*sand.scale[1];
  const start = level.objects.find(o => o.type === "playerStart")!;
  start.position = [0, ground(0,-12), -12];
  level.spawn = [0, start.position[1]+1.3, -12];
  Object.assign(level.environment!, {
    fogDensity: .009, skyColor: "#eca478", sunColor: "#ffd0a0", sunAzimuth: 230, sunElevation: 22,
  });
  const add = (shape: RockSettings["shape"], x: number, z: number, seed: number, yaw = 0, size: RockSettings["size"] = "M") => {
    const stone = createObject(contentItemByKey("rocks-" + shape)!.make(), [x, ground(x,z)-.06, z]);
    stone.rock = rockSettings({ shape, size, seed });
    stone.rotation[1] = yaw;
    level.objects.push(stone);
  };
  add("arch", 0, 2, 173);
  add("boulder", -4, -8, 341, .5);
  add("cluster", 5, -7, 923, -.8);
  add("slabs", -10, -4, 127, -.45);
  add("ridge", 12, -2, 312, .67);
  add("pillar", -14, 11, 846, .8);
  add("pillar", 12, 18, 235, -.4, "L");
  add("slabs", 7, 13, 342, .25);
  add("boulder", -4, 10, 735, .7, "L");
  add("ridge", -8, 24, 109, .15, "L");
  add("pillar", -15, 32, 383, .6, "L");
  add("ridge", 14, 39, 285, 2.8, "L");
  for (let i=0; i<18; i++) {
    add(i%3 ? "boulder" : "cluster", (i%2 ? 1 : -1)*(2.8 + i%5), -10+i*1.47, i*145, i*2.4, "S");
  }
  return level;
}

/** A flat field of knee-deep snow under a low sun, for judging the trail a walk leaves. */
function snowField(): LevelDocument {
  const level = createStalkerPreview("robot");
  level.id = "snow-field-preview";
  level.name = "Снігове поле";
  level.objects = level.objects.filter(o => o.type !== "enemy" && o.type !== "desert");
  level.objects.push(
    createObject({ ...contentItemByKey("cube")!.make(), name: "Ground", scale: [80, 1, 80], color: "#8a8f98" }, [0, -.5, 0]),
    createObject({ ...contentItemByKey("snow")!.make(), scale: [60, .4, 60] }, [0, 0, 0]),
  );
  const start = level.objects.find(o => o.type === "playerStart")!;
  start.position = [0, 0, -6];
  delete start.weapon;
  level.spawn = [0, 1.3, -6];
  level.hero = "arah";
  Object.assign(level.environment!, {
    fogDensity: .006, skyColor: "#c9d3e0", sunColor: "#fff1dc", sunAzimuth: 230, sunElevation: 24,
  });
  return level;
}

function weaponRack(position: LevelObject["position"], yaw: number) {
  const rack = createObject(contentItemByKey("weapon-rack")!.make(), position);
  rack.rotation = [0, yaw, 0];
  return rack;
}

/** One dummy per enemy, and one that stands still, among concrete blocks that crumble. */
function trainingYard(crowd = false): LevelDocument {
  const block = (name: string, x: number, z: number, scale: [number, number, number]) =>
    createObject({ ...contentItemByKey("cube")!.make(), name, scale }, [x, scale[1] / 2, z]);
  const dummy = (name: string, x: number, z: number, role: DummyRole) => {
    const made = createObject({ ...contentItemByKey("dummy")!.make(), name, dummy: { role } }, [x, 0, z]);
    made.rotation = [0, Math.PI, 0];
    return made;
  };
  const start = createObject({ type: "playerStart", name: "PlayerStart", rotation: [0, 0, 0], scale: [1, 1, 1], physics: "none" }, [0, 0, -5]);
  start.blade = "sword";
  start.weapon = "machineGun";
  const group = crowd ? Array.from({ length: 14 }, (_, i) => {
    const row = Math.floor(i / 7);
    const actor = dummy("Манекен", (i % 7 - 3) * 1.35 + row * .6, row * 1.6, i % 3 ? "stalker" : "robot");
    actor.id = "crowd-" + i;
    return actor;
  }) : [
    dummy("Манекен", 0, 0, "none"),
    dummy("Манекен", -5, 11, "guard"),
    dummy("Манекен", 2.5, 14, "stalker"),
    dummy("Манекен", 7, 11, "robot"),
  ];
  return {
    version: 1, id: crowd ? "crowd-preview" : "dummy-preview", name: crowd ? "Полігон · Натовп" : "Полігон", updatedAt: new Date().toISOString(),
    hero: "arah", spawn: [0, 1.3, -5], environment: presetEnvironment("day"),
    objects: [
      createObject({ ...contentItemByKey("cube")!.make(), name: "Підлога", scale: [40, 0.2, 40] }, [0, -0.1, 0]),
      start,
      ...group,
      block("Колона", 9, 1, [1, 4, 1]),
      block("Стіна", -9, 2, [0.6, 3, 5]),
      block("Колона", 9, 5, [1, 4, 1]),
      weaponRack([-4.2, 0, -3.4], Math.PI / 2 + .35),
    ],
  };
}

/**
 * Encounters `/three-level-kit?demo=<name>` opens straight into Play. They
 * never enter the editor's draft, history or JSON export. Add a level here
 * to give it a link.
 */
export const LEVEL_DEMOS = {
  greenhouse,
  industrial,
  glacier,
  redwall,
  stalker: () => createStalkerPreview("stalker"),
  robot: () => createStalkerPreview("robot"),
  weapons: robotWeapons,
  swords: (): LevelDocument => {
    const level = createStalkerPreview("robot");
    level.hero = "arah";
    level.id = "swords-preview";
    level.name = "Ближній бій";
    level.enemyHealth = 60;
    level.objects.find(o=>o.type==="desert")!.scale[1] = .8;
    const start = level.objects.find(o=>o.type==="playerStart")!;
    start.blade = "sword";
    const robot = level.objects.find(o=>o.type==="enemy")!;
    robot.position = [3,1,3];
    robot.weapon = "saw";
    robot.rotation[1] = Math.PI;
    for (const side of [-1,1]) level.objects.push({...robot,id:crypto.randomUUID(),
      position:[3+side*3,1,side>0 ? 9 : 11],rotation:[0,Math.atan2(-side*3,-16),0]});
    level.objects.push(weaponRack([-1.4, start.position[1] + .2, -5.6], Math.PI / 2 + .3));
    return level;
  },
  dummy: trainingYard,
  crowd: () => trainingYard(true),
  flow: flowCourse,
  parkour: parkourYard,
  ronin: (): LevelDocument => ({ ...parkourYard(), id: "ronin-preview", name: "Ронін-07 · Смуга перешкод", hero: "ronin" }),
  viter: (): LevelDocument => {
    const valley = loadArah();
    const start = valley.objects.find(o => o.type === "playerStart")!;
    delete start.weapon;
    start.rotation[1] = -.32;
    return {
      ...valley, id: "viter-preview", name: "Вітер · Два сонця", hero: "viter", scenery: "arah",
      desertStyle: "twin-suns",
      objects: valley.objects.filter(o => o.type !== "foundry"),
      environment: {
        ...valley.environment!, skyColor: "#ffad8b", fogDensity: .0084,
        ambientSky: "#ffe6de", ambientGround: "#ebb9be", ambientIntensity: 1.62, envIntensity: .22,
        sunColor: "#ffd29b", sunIntensity: 4.05, sunAzimuth: 5, sunElevation: 13,
      },
    };
  },
  rocks: rockPass,
  snow: snowField,
  arah: loadArah,
  foundry: (): LevelDocument => {
    const preview = createStalkerPreview("robot");
    preview.id = "foundry-preview";
    preview.name = "Фабрика роботів";
    preview.enemyHealth = 40;
    preview.spawn = [0, 1.3, -29];
    preview.objects = preview.objects.filter(o => o.type !== "enemy");
    const start = preview.objects.find(o => o.type === "playerStart")!;
    start.position = [0, 0, -29];
    start.weapon = "machineGun";
    const sand = preview.objects.find(o => o.type === "desert")!;
    sand.scale[1] = 1.28;
    sand.position[1] = -0.16;
    Object.assign(preview.environment!, {
      fogDensity: 0.0045, skyColor: "#e99e75", sunColor: "#ffba7c", sunAzimuth: 255, sunElevation: 14,
    });
    const foundry = createObject(contentItemByKey("foundry")!.make(), [0, 0, 0]);
    foundry.rotation[1] = Math.PI;
    preview.objects.push(foundry);
    return preview;
  },
} satisfies Record<string, () => LevelDocument>;

type DemoName = keyof typeof LEVEL_DEMOS;

export function levelDemo(name: string | null): LevelDocument | null {
  if (name === "wall") {
    // A separate, lit copy of the 10 m airlock. No mission triggers or saved draft.
    const environment = presetEnvironment("night");
    Object.assign(environment, {
      sunIntensity: 0, ambientSky: "#96bbc0", ambientGround: "#676460", ambientIntensity: .16,
      skyColor: "#1b2729", envIntensity: .17, fogDensity: .055, exposure: .92,
    });
    environment.particles.enabled = false;
    return {
      version: 1, id: "gh9-wall-review", name: "Теплиця №9 · Шлюз Б-1",
      hero: "arah", updatedAt: new Date().toISOString(), environment, spawn: [0, 1.3, 5.78],
      objects: [{ id: "start", type: "playerStart", weapon: "machineGun", position: [0, 0, 5.78], rotation: [0, 0, 0],
        scale: [1,1,1], physics: "none" }],
    };
  }
  // Review both versions from the same spot without touching a saved world.
  if (name === "pump" || name === "pump-base") {
    const level = greenhouse();
    const pump = level.objects.find(o => o.greenhouse === "pump")!;
    const start = level.objects.find(o => o.type === "playerStart")!;
    const [x,,z] = pump.position;
    start.position = [x, 0, z + 7];
    start.rotation[1] = Math.PI;
    level.spawn = [x, 1.3, z + 7];
    if (name === "pump") pump.asset = "/3d-models/greenhouse-9/pump.glb";
    return level;
  }
  const known = (Object.keys(LEVEL_DEMOS) as DemoName[]).find(demo => demo === name);
  return known ? LEVEL_DEMOS[known]() : null;
}
