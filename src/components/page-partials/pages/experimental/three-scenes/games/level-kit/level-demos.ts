import { contentItemByKey, createObject } from "./level-objects";
import { createStalkerPreview } from "./default-level";
import { desertSettings, duneSampler } from "./landscape/desert";
import { rockSettings, type RockSettings } from "./landscape/rocks";
import type { LevelDocument } from "./level.types";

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

/**
 * Encounters `/three-level-kit?demo=<name>` opens straight into Play. They
 * never enter the editor's draft, history or JSON export. Add a level here
 * to give it a link.
 */
export const LEVEL_DEMOS = {
  stalker: () => createStalkerPreview("stalker"),
  robot: () => createStalkerPreview("robot"),
  weapons: robotWeapons,
  rocks: rockPass,
  arah: (): LevelDocument => {
    const level = LEVEL_DEMOS.foundry();
    level.id = "arah";
    level.name = "Арах · Долина кілець";
    const sand = level.objects.find(o => o.type === "desert")!;
    sand.color = "#e4a56a";
    const dunes = duneSampler(desertSettings(sand.desert));
    const floor = (x: number, z: number) => sand.position[1] + dunes(x,z)*sand.scale[1];
    const start = level.objects.find(o => o.type === "playerStart")!;
    start.position = [0, floor(0,-34), -34];
    level.spawn = [0, start.position[1] + 1.3, -34];
    Object.assign(level.environment!, {
      skyColor: "#f7aa74", ambientSky: "#9794bc", ambientGround: "#b46543",
      fogDensity: .0073, sunColor: "#ffc185", sunElevation: 15, sunAzimuth: 331,
      sunIntensity: 4.1, ambientIntensity: .77, envIntensity: .46,
    });

    // The camera descends over the clear lane. Three robot columns can
    // leave the tunnel while either flank offers cover and a way around.
    function rock(shape: RockSettings["shape"], size: RockSettings["size"],
      x: number, z: number, yaw: number, seed: number) {
      const far = Math.hypot(x,z+20) > 43;
      const stone = createObject(contentItemByKey("rocks-" + shape)!.make(), [x, floor(x,z) - (far ? .32 : .08), z]);
      stone.rotation[1] = yaw;
      stone.rock = rockSettings({ shape, size, seed, erosion: 78, debris: far ? 0 : 58 });
      level.objects.push(stone);
    }
    rock("cluster", "M", 6, -29, .1, 723);
    rock("boulder", "M", -6, -26, .4, 417);
    rock("slabs", "M", 12, -22, -.55, 127);
    rock("ridge", "M", -15, -19, 2.6, 312);
    rock("boulder", "L", 9, -12, -.8, 572);
    rock("cluster", "M", -7, -10, .8, 282);
    rock("slabs", "M", -14, -6, .4, 233);
    rock("arch", "M", 19, -9, -.85, 173);
    rock("pillar", "M", 23, 1, .4, 222);
    rock("ridge", "L", -29, 4, 2.65, 382);
    rock("pillar", "L", 35, 24, .8, 334);
    rock("slabs", "L", 28, 22, -.6, 974);
    rock("pillar", "M", -29, 27, 2, 834);
    rock("ridge", "L", -36, 34, 2.8, 134);
    rock("arch", "L", 14, 60, .4, 811);
    rock("pillar", "L", -24, 68, .6, 448);
    rock("ridge", "L", -11, 62, 2.9, 724);
    rock("pillar", "L", -33, -43, -.1, 334);
    rock("arch", "L", 16, -56, -.28, 284);
    rock("ridge", "L", -9, -61, -.4, 148);
    for (let i=0; i<14; i++) {
      rock(i%3 ? "boulder" : "cluster", "S", (i%2 ? -1 : 1)*(4.3 + (i*7)%6),
        -32 + i*2.15, 2.4*i, 591 + i*47);
    }
    return level;
  },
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
  const known = (Object.keys(LEVEL_DEMOS) as DemoName[]).find(demo => demo === name);
  return known ? LEVEL_DEMOS[known]() : null;
}
