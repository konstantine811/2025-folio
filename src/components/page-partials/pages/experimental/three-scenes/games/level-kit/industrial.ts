import { presetEnvironment } from "./level-environment";
import { contentItemByKey, createObject, SPAWN_CAPSULE_LIFT } from "./level-objects";
import type { LevelDocument, LevelGroup, LevelObject, Vec3 } from "./level.types";

const cube = contentItemByKey("cube")!.make();
const stairs = contentItemByKey("stairs")!.make();
const startId = "industrial-start";
const bearing = .455;

export function industrialView(level: LevelDocument) {
  if (level.objects.some(o => o.id === startId)) {
    return { position: [10, 5.7, 12.5] as Vec3, yaw: bearing, pitch: -.135 };
  }
}

/** The front edge of the raised roof is z = 0. Heights are measured from
 * the service walkway. Every part stays a regular, editable kit primitive. */
export function industrial(): LevelDocument {
  const objects: LevelObject[] = [], groups: LevelGroup[] = [];
  function group(name: string, position: Vec3) {
    const id = crypto.randomUUID();
    groups.push({ id, name, position, rotation: [0, 0, 0], scale: [1, 1, 1] });
    return id;
  }
  function block(name: string, x: number, bottom: number, z: number, w: number, h: number, d: number,
    groupId?: string, rotation: Vec3 = [0, 0, 0]) {
    const part = createObject({ ...cube, name, scale: [w, h, d], rotation, breakable: false }, [x, bottom + h / 2, z]);
    if (groupId) part.groupId = groupId;
    objects.push(part);
    return part;
  }
  // Use the kit's box treads with one smooth walking hull per flight.
  function flight(name: string, x: number, bottom: number, z: number, w: number, h: number, d: number, yaw = 0) {
    objects.push(createObject({ ...stairs, name, scale: [w, h, d], rotation: [0, yaw, 0],
      steps: Math.round(h / .2) }, [x, bottom + h / 2, z]));
  }

  // A continuous lower yard catches a jump from either side of the gantry.
  block("Нижній двір", -5, -4, -5, 56, .6, 60);
  block("Південна огорожа", -5, -3.4, 24.5, 56, 6, 1);
  block("Східна огорожа", 22.5, -3.4, -5, 1, 8, 58);
  block("Західна огорожа", -32.5, -3.4, -5, 1, 10, 58);
  block("Північна огорожа", -5, -3.4, -34.5, 56, 9, 1);
  block("Основа цеху", -2.5, -3.4, -12, 41, 3.4, 24);
  block("Задній проїзд", -2.5, -3.4, -29, 41, 3.4, 10);
  block("Центральний майданчик", -.2, 0, -12, 26.4, 1.6, 24);
  block("Західний майданчик", -18.2, 0, -14, 9.6, 1.6, 20);
  flight("Сходи на майданчик", -3.6, 0, 1.6, 2, 1.6, 3.2);
  flight("Сходи до проїзду", 11.1, 0, -25.6, 2.2, 1.6, 3.2, Math.PI);
  block("Бічний майданчик", 19.5, -3.4, -28, 3, 3.4, 4);
  flight("Сходи з двору", 19.5, -3.4, -22.5, 2.4, 3.4, 7);

  const walk = group("Естакада", [-2.5, 0, 3.9]);
  block("Настил", -2.5, -.28, 3.9, 41, .28, 7.8, walk);
  for (const z of [.65, 7.15]) {
    block("Балка", -2.5, -.58, z, 41, .3, .38, walk);
    for (let x = -22; x < 18; x += 4) block("Опора", x, -3.4, z, .46, 2.82, .46, walk);
  }
  flight("Сходи під естакаду", -16, -3.4, 11.3, 3, 3.4, 7);

  // Enter from a raised landing. The view and the downhill flight share a bearing.
  const along = (n: number) => [7.65 + n * Math.sin(bearing), 8.65 + n * Math.cos(bearing)];
  const [bx, bz] = along(4.1), [lx, lz] = along(11.2);
  block("Винос настилу", 7.65, -.28, 8.8, 5.4, .28, 2);
  block("Опора спуску", bx, -3.4, bz, 2.6, 3.4, .5, undefined, [0, bearing, 0]);
  flight("Спуск з галереї", bx, 0, bz, 3.6, 3.6, 8.2, bearing - Math.PI);
  const landing = group("Оглядова галерея", [lx, 3.6, lz]);
  block("Галерея", lx, 3.2, lz, 8, .4, 6, landing, [0, bearing, 0]);
  for (const side of [-1, 1]) {
    const x = lx + 3.55 * side * Math.cos(bearing), z = lz - 3.55 * side * Math.sin(bearing);
    block("Пілон", x, -3.4, z, .6, 6.6, 5, landing, [0, bearing, 0]);
  }
  const [sx, sz] = along(10.3);
  const start: LevelObject = { id: startId, type: "playerStart", name: "PlayerStart", position: [sx, 3.6, sz],
    scale: [1, 1, 1], rotation: [0, bearing - Math.PI, 0], physics: "none" };
  objects.push(start);

  // Tangents to a quarter-circle. Extend each box to the outside of its mitre.
  function pipe(id: string, x: number, y: number, front: number, rear: number, h: number, width: number, radius: number) {
    const turns = width > .5 ? 4 : 3;
    const angle = Math.PI / (2 * turns);
    const half = (radius + width / 2) * Math.tan(angle / 2);
    const length = front - rear - 2 * radius + 2 * half;
    const slabs = width > .9 ? 4 : 1;
    const thickness = slabs === 1 ? width : width * Math.tan(Math.PI / 8);
    for (let i = 0; i < slabs; i++) {
      block("Канал", x, y + h - thickness / 2, (front + rear) / 2, width, thickness, length, id, [0, 0, i * Math.PI / slabs]);
    }
    for (const side of [-1, 1]) {
      const z = side > 0 ? front : rear;
      block("Ввід", x, y, z, width, h - radius + half, width, id);
      for (let i = 1; i < turns; i++) {
        const a = i * angle;
        block("Коліно", x, y + h - radius * (1 - Math.cos(a)) - width / 2, z - side * radius * (1 - Math.sin(a)),
          width, width, 2 * half, id, [side * a, 0, 0]);
      }
    }
  }
  for (const [i, x] of [-11.4, -6.6, 1, 5.5, 9.8].entries()) {
    const pair = group("Пара труб " + (i + 1), [x, 0, .72]);
    for (const offset of [-.39, .39]) pipe(pair, x + offset, 0, 1.45, .16, .63, .31, .38);
  }

  // Keep clear lanes between the two rows and along both edges of the roof.
  for (const [i, [x, z]] of [[1.1, -2.4], [7, -2.4], [1.1, -9], [7.55, -14.8]].entries()) {
    const unit = group("Вентблок " + (i + 1), [x, 1.6, z]);
    for (const dx of [-.95, .95]) block("Полоз", x + dx, 1.6, z, .2, .15, 2.84, unit);
    block("Кожух", x, 1.75, z, 2.25, 2.12, 3, unit).breakable = true;
  }
  const lines = group("Теплотраса", [3.35, 1.6, -18.1]);
  for (const x of [2.9, 3.8]) pipe(lines, x, 1.6, -16, -20.2, 2.95, .62, .55);
  block("Технічний корпус", 5.7, 1.6, -22.4, 8.5, 2, 3.2);
  block("Машинне відділення", 7.1, 3.6, -22.7, 5.6, 2.9, 2.6);
  block("Люк", 8, 3.6, -21.33, 1.1, 1.55, .14);
  block("Карниз", 7.1, 6.5, -22.7, 5.8, .16, 2.8);

  // West-side roofs with a second, higher route past the tanks.
  const pump = group("Передня насосна", [-18.2, 0, -.25]);
  block("Корпус", -18.2, 0, -.25, 9.6, 6.4, 7.5, pump);
  // Inspection port in the end wall.
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 6;
    block("Люк", -13.31, 3.8, -1.55, .18, 1.4, 1.4 * Math.tan(Math.PI / 12), pump, [a, 0, 0]);
  }
  block("Середня насосна", -17.25, 1.6, -9.5, 11.5, 4.8, 8);
  block("Дальня насосна", -16.7, 1.6, -20, 12.6, 4.8, 8);
  for (const [i, x] of [-15.6, -14.1].entries()) {
    const id = group("Магістраль " + (i + 1), [x, 6.4, -6]);
    pipe(id, x, 6.4, -1.8, i ? -18 : -10.7, 1.15, .94, .79);
  }
  block("Сервісна тераса", -6.8, 1.6, -21.5, 7.2, 2.4, 5);
  block("Поворот тераси", -8.9, 1.6, -17.5, 3, 2.4, 3);
  flight("Сходи на терасу", -5, 1.6, -17.5, 1.85, 2.4, 4.8, Math.PI / 2);
  flight("Сходи до баків", -8, 4, -21, 1.85, 2.4, 4.8, Math.PI / 2);

  // Four crossed slabs form the eight flat faces of each reservoir.
  for (const [i, z] of [-19.1, -22.9].entries()) {
    const x = -11.97, tank = group("Резервуар " + (i + 1), [x, 6.4, z]);
    for (const dx of [-.57, .57]) for (const dz of [-.57, .57])
      block("Стійка", x + dx, 6.4, z + dz, .14, .85, .14, tank);
    for (const [y, h, d] of [[7.24, 3.68, 1.94], [8.49, .15, 2.14], [10.92, .2, 1.6], [11.12, .1, 1.2]]) {
      for (let i = 0; i < 4; i++) block("Секція бака", x, y, z, d, h, d * Math.tan(Math.PI / 8), tank, [0, i * Math.PI / 4, 0]);
    }
  }

  const hall = group("Східний цех", [12, -3.4, -37]);
  block("Фасад", 19, -3.4, -37, 34, 15, 11, hall);
  block("Верхній поверх", 21, 11.6, -38, 30, 3.4, 10, hall);
  block("Карниз", 19, 10.85, -31.32, 34, .8, .36, hall);
  for (let x = 2.2; x < 36; x += 2.2) block("Ребро", x, 0, -31.37, .35, 10.85, .26, hall);

  for (const [i, [x, z, w, d, h]] of [[-36, -39, 16, 14, 20.8], [-15, -42, 17, 22, 21.8]].entries()) {
    const id = group("Висотний корпус " + (i + 1), [x, 0, z]);
    block("Корпус", x, -3.4, z, w, h + 3.4, d, id);
    for (let j = 1; j < 7; j++) block("Шов панелей", x - w / 2 + j * w / 7, 0, z + d / 2 + .06, .085, h, .12, id);
    for (let y = 3; y < h; y += 3) block("Пояс", x, y, z + d / 2 + .08, w, .085, .16, id);
  }
  const plant = group("Котельня", [-30, 0, -23.5]);
  block("Котельня", -30, -3.4, -23.5, 14, 14.5, 8, plant);
  block("Парапет", -30, 11.1, -23.5, 14.4, .35, 8.4, plant);
  for (const x of [-36, -32, -28, -24]) {
    block("Кронштейн", x, 11.45, -19.45, .09, .6, .09, plant);
    block("Ліхтар", x, 12.01, -18.85, .19, .12, 1.29, plant);
  }
  block("Сервісна башта", -20.5, 0, -26, 5, 9.65, 4, plant);
  block("Козирок", -20.5, 9.65, -26, 5.4, .25, 4.4, plant);
  const mast = group("Радіощогла", [-16, 0, -25.7]);
  for (const dx of [-.42, .42]) block("Щогла", -16 + dx, 0, -25.7, .09, 17.2, .09, mast);
  for (let j = 0; j < 14; j++) block("Розкіс", -16, j * 1.2 + .56, -25.7, 1.47, .08, .08, mast,
    [0, 0, (j % 2 ? 1 : -1) * .96]);
  block("Траверса", -16, 16.8, -25.7, 1.3, .12, .14, mast);
  block("Антена", -16, 16.92, -25.7, .06, 2, .06, mast);
  const wind = group("Вітряк", [-24, 11.45, -21]);
  block("Опора", -24, 11.45, -21, .12, 4.1, .12, wind);
  block("Маточина", -24, 15.4, -20.65, .36, .36, .92, wind);
  for (let i = 0; i < 3; i++) {
    const a = 1.38 + i * 2 * Math.PI / 3;
    block("Лопать", -24 + .97 * Math.cos(a), 15.5 + .97 * Math.sin(a), -20.16, 1.94, .16, .09, wind, [0, 0, a]);
  }

  const environment = presetEnvironment("day");
  Object.assign(environment, {
    skyColor: "#7898b6", fogDensity: .006, sunAzimuth: 328, sunElevation: 32, sunColor: "#fff1d9",
    sunIntensity: 4.65, ambientSky: "#e3eaff", ambientGround: "#afa895", ambientIntensity: .65,
    envIntensity: .46, exposure: 1.04,
  });
  environment.particles.enabled = false;
  return { version: 1, id: "industrial-preview", name: "Промзона", updatedAt: new Date().toISOString(),
    hero: "arah", spawn: [sx, 3.6 + SPAWN_CAPSULE_LIFT, sz], objects, groups, environment };
}
