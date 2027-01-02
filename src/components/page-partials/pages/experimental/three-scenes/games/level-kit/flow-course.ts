import { yawOf } from "./yaw";
import type { Vector3Like } from "three";
import { presetEnvironment } from "./level-environment";
import { contentItemByKey, createObject, spawnFromLevel } from "./level-objects";
import type { LevelDocument, Vec3 } from "./level.types";

const TILE = "#bfcede", WALL = "#7194ba", ACCENT = "#ff7024", EDGE = "#164975", GOAL = "#24ecc7";
const HIGH = 2.3, QUARTER = Math.PI / 2;
const track = "flow-deck-";
export const isFlowCourse = (level: LevelDocument) => level.objects.some(o => o.id === "flow-start");

/** Each platform is an ordinary editable box. Its local +Z points down the runway. */
export function flowCourse(): LevelDocument {
  const start = createObject({ type: "playerStart", name: "Вітер · Старт", rotation: [0, 0, 0], scale: [1, 1, 1], physics: "none" }, [0, 0, 0]);
  start.id = "flow-start";
  const objects = [start];
  const box = (name: string, position: Vec3, scale: Vec3, color: string, yaw = 0, solid = true) => {
    const made = createObject({ ...contentItemByKey("cube")!.make(), name, scale, color, gridTexture: solid,
      physics: solid ? "static" : "none" }, position);
    made.rotation[1] = yaw;
    objects.push(made);
    return made;
  };
  const trim = (position: Vec3, scale: Vec3, color = ACCENT, yaw = 0) =>
    box("Розмітка", position, scale, color, yaw, false);
  const deck = (index: number, name: string, x: number, z: number, length: number, y = HIGH, yaw = 0, width = 6) => {
    const depth = index === 3 ? 5.2 : 2.4;
    box(name, [x, y - depth / 2, z], [width, depth, length], TILE, yaw).id = track + index;
    for (const sign of [-1, 1]) {
      const side = sign * (width / 2 - .15);
      trim([x + side * Math.cos(yaw), y + .006, z - side * Math.sin(yaw)], [.095, .014, length], EDGE, yaw);
    }
  };
  const cue = (x: number, z: number, y = HIGH, yaw = 0, color = ACCENT) => {
    for (const sign of [-1, 1]) {
      const u = sign * .43;
      trim([x + u * Math.cos(yaw), y + .012, z - u * Math.sin(yaw)], [1.08, .021, .21], color, yaw + sign * .58);
    }
  };
  const wall = (name: string, face: number, z: number, length: number, y: number, side = 1) => {
    box(name, [face + side * .5, y, z], [1, 8, length], WALL);
    trim([face - side * .012, y + 1.12, z], [.04, .16, length]);
    trim([face + side * .5, y + 4, z], [1.02, .18, length], EDGE);
  };

  deck(1, "01 · Розгін", 0, 8, 28, 0);
  cue(0, 2, 0, 0, GOAL);
  cue(0, 6.8, 0);
  box("Прохід · 1,12 м", [0, 2.02, 11.4], [6, 1.8, 2.8], WALL);
  trim([0, 1.2, 9.98], [6, .17, .06]);
  for (const x of [-2.75, 2.75]) box("Опора", [x, .56, 11.4], [.5, 1.12, 2.8], EDGE);
  // A reachable upper edge and an optional high route above the ordinary run.
  box("02 · Ліва стіна", [1.7, -.73, 23.9], [2, 6.54, 13.8], WALL);
  trim([.687, 1.12, 23.9], [.04, .16, 13.8]);
  trim([.687, 2.43, 23.9], [.04, .12, 13.8], GOAL);
  box("Верхній маршрут", [1.7, 2.32, 35.9], [2, .44, 10.2], TILE);
  cue(1.7, 36, 2.54);
  cue(1.4, 43.3, HIGH, -.72);
  cue(0, 19.5, 0);
  deck(2, "Після прірви", 0, 35.5, 11, 0);
  cue(-.4, 38.6, 0);
  deck(3, "03 · Високий уступ", 0, 46.5, 11);
  trim([0, HIGH - .12, 40.986], [6, .16, .04]);
  cue(-.4, 50.9);
  deck(4, "04 · Стрибок через розрив", -.55, 60.5, 11);
  wall("05 · Відштовхування", .48, 66, 11, HIGH);
  wall("Зустрічна стіна", -3.32, 74.5, 13, HIGH, -1);
  cue(-.52, 63.8);
  trim([.458, HIGH + 1.12, 68.2], [.05, 2.6, .35], GOAL);
  deck(5, "06 · Вхід у віраж", -2.2, 87.5, 15);
  cue(-2.2, 92.6);
  // Facing +Z to facing -X. Each chord overlaps the next only on the outside.
  const cx = -10.68, cz = 95, radius = 9.14, count = 16, step = QUARTER / count;
  wall("Вхід на дугу", cx + radius, cz - 2.3, 4.6, HIGH);
  for (let i = 0; i < count; i++) {
    const a = (i + .5) * step;
    const point = (r: number, y: number): Vec3 => [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
    const length = 2 * radius * Math.tan(step / 2) + .015;
    box("Віраж · " + (i + 1), point(radius + .5, HIGH), [1, 8, length], WALL, -a);
    trim(point(radius - .014, HIGH + 1.12), [.04, .16, length], ACCENT, -a);
  }
  deck(6, "07 · Фінішна пряма", -23.25, 103.5, 25.5, HIGH, -QUARTER, 7);
  cue(-17.8, 103.15, HIGH, -QUARTER);
  box("Бар’єр", [-19.6, HIGH + .47, 103.5], [.55, .94, 6.9], WALL);
  trim([-19.6, HIGH + .94, 103.5], [.56, .04, 6.9]);
  const finish = -30;
  for (const z of [100.5, 106.5]) box("Фінішна стійка", [finish, HIGH + 2.1, z], [.45, 4.2, .45], EDGE);
  trim([finish, HIGH + 4.2, 103.5], [.48, .22, 6.5], GOAL);
  trim([finish, HIGH + .012, 103.5], [.35, .02, 6.5], GOAL);
  cue(-26, 103.5, HIGH, -QUARTER, GOAL);

  // Freestanding towers below the route give the drops depth and parallax.
  for (let i = 0; i < 22; i++) {
    const sign = i % 2 ? 1 : -1, h = 7 + (i * 11 % 23);
    const x = sign * (14 + i * 17 % 29), z = i * 5.1 + 2;
    if (x < 0 && z > 94) continue;
    trim([x, -26 + h / 2, z], [4 + i % 4, h, 5], i % 3 ? WALL : TILE);
  }
  const environment = presetEnvironment("day");
  Object.assign(environment, { skyColor: "#91c6f0", fogDensity: .013, sunAzimuth: 224, sunElevation: 32,
    sunIntensity: 2.35, ambientIntensity: .79, ambientGround: "#859dc2" });
  environment.particles.enabled = false;
  return { version: 1, id: "flow-preview", name: "Вітер · Висотний паркур", hero: "viter",
    updatedAt: new Date().toISOString(), spawn: [0, 1.3, 0], environment, objects };
}

/** Remember only a deck actually landed on. Recalculate retries from the edited boxes. */
export function courseRetries(level: LevelDocument, support: number) {
  const decks = level.objects.filter(o => o.id.startsWith(track) && o.physics === "static");
  const [x, y, z] = spawnFromLevel(level);
  const spawn = { x, y, z, yaw: yawOf(level.objects.find(o => o.id === "flow-start")?.rotation ?? [0, 0, 0]) };
  let last = spawn;
  const bottom = Math.min(y, ...decks.map(o => o.position[1] + o.scale[1] / 2)) - 4;
  return (at: Vector3Like, grounded: boolean, requested = false) => {
    if (requested && at.x <= -30 && at.z > 99) last = spawn;
    if (requested || at.y < bottom) return last;
    if (!grounded) return;
    for (const o of decks) {
      const [cx, cy, cz] = o.position, [w, h, d] = o.scale, yaw = o.rotation[1], top = cy + h / 2;
      if (Math.abs(at.y - top - support) > .14) continue;
      const dx = Math.sin(yaw), dz = Math.cos(yaw);
      const u = (at.x - cx) * dz - (at.z - cz) * dx, s = (at.x - cx) * dx + (at.z - cz) * dz;
      if (Math.abs(u) >= w / 2 - .1 || Math.abs(s) >= d / 2 - .1) continue;
      if (o.id === track + 1) { last = spawn; return; }
      const start = Math.min(0, 2.3 - d / 2);
      last = { x: cx + start * dx, y: top + support + .04, z: cz + start * dz, yaw };
      return;
    }
  };
}
