import { glacierHeight as ground } from "./landscape/glacier-height";
import { rockSettings, type RockSettings } from "./landscape/rocks";
import { presetEnvironment } from "./level-environment";
import { contentItemByKey, createObject, SPAWN_CAPSULE_LIFT } from "./level-objects";
import type { LevelDocument, LevelGroup, LevelObject, Vec3 } from "./level.types";

const { cos, sin, PI } = Math;
const steel = "#334354", copper = "#c46232", chalk = "#bdccd2";

/** Looking north from the gorge (-Z). A west ridge, lake bed and east
 * gallery converge at the broken observatory on the opposite rim. */
export function glacier(): LevelDocument {
  const groups: LevelGroup[] = [];
  const objects: LevelObject[] = [
    createObject(contentItemByKey("glacier")!.make(), [0, 0, 0]),
    { id: "glacier-start", type: "playerStart", name: "PlayerStart", position: [0, ground(0, 169), 169],
      rotation: [0, PI, 0], scale: [1, 1, 1], physics: "none" },
  ];
  function group(name: string, position: Vec3) {
    const id = crypto.randomUUID();
    groups.push({ id, name, position, rotation: [0, 0, 0], scale: [1, 1, 1] });
    return id;
  }
  function part(groupId: string, name: string, color: string, pos: Vec3, scale: Vec3, rotation: Vec3 = [0, 0, 0]) {
    objects.push(createObject({ ...contentItemByKey("cube")!.make(), groupId, name, color, scale, rotation,
      gridTexture: false, breakable: false }, pos));
  }
  function signal(name: string, x: number, z: number, note: string) {
    objects.push(createObject({ ...contentItemByKey("beacon")!.make(), name, note }, [x, ground(x, z) - .06, z]));
  }
  function rock(shape: RockSettings["shape"], x: number, z: number, scale: Vec3, yaw = 0, tilt = 0,
    y = ground(x, z) - .2, ice = false) {
    const seed = Math.abs(Math.round(x * 381.9 + z * 724.7 + scale[1] * 1693));
    const boulder = shape === "boulder";
    const obj = createObject({ ...contentItemByKey("rocks-" + shape)!.make(), scale, rotation: [0, yaw, 0],
      rock: rockSettings({ shape, seed, biome: ice ? "ice" : "winter", tilt, erosion: 85,
        debris: boulder && !ice ? 24 : 0, coverage: ice ? 46 : boulder ? 73 : 53 }) }, [x, y, z]);
    objects.push(obj);
    return obj;
  }
  function cliff(x: number, z: number, w: number, d: number, h: number, tilt = 0, yaw = 0, ice = false) {
    const base = Math.min(ground(x, z), z > 100 ? 3 : 16) - 3;
    return rock("cliff", x, z, [w / 7, h / 36, d / 7], yaw, tilt, base, ice);
  }

  // The throat frames the three spires. Give the two faces different profiles.
  for (const [x,z,w,d,h,t,a] of [
    [-21,180,11,20,122,1,.06], [-21,151,12,20,135,0,-.07], [-21,126,12,16,108,-2,.1],
    [-29,110,14,13,92,2,-.2], [-46,115,11,16,77,-4,.3],
    [19,178,11,16,84,0,-.05], [22,154,13,16,115,-2,.07], [18,133,9,14,87,0,.17],
    [27,118,12,15,132,1,-.25], [44,110,13,10,75,4,.08],
    [-16,13,8,12,57,3,.15], [12,1,8,12,65,-4,-.16], [27,-9,11,13,52,-2,.2],
    [-29,-6,9,14,43,6,.3], [19,17,7,9,37,-4,.4], [31,5,9,8,46,1,.4],
    [-52,37,11,12,43,-5,.4], [-35,31,9,10,35,-7,.2], [44,41,10,12,52,5,.25],
    [-119,63,13,18,74,5,.35], [-106,80,9,9,51,-6,.4], [-127,25,12,12,58,4,-.45],
    [-134,-2,7,11,39,-2,.1], [-62,-11,10,9,31,0,-.5], [-120,-71,12,13,73,4,.6],
    [-59,-67,9,11,37,-6,.4], [-44,-105,7,10,48,-2,-.6], [-62,-115,11,12,66,3,.2],
    [-111,-139,11,18,75,-4,.3], [-90,-156,12,14,57,2,.4], [-40,-171,9,11,46,6,.7],
    [42,-155,11,15,59,-5,.1], [71,-148,13,11,39,-6,.4], [123,-119,14,15,75,4,.6],
    [71,-87,9,11,49,5,.2], [65,-71,7,8,26,0,.3], [121,-50,13,9,42,-5,.4],
    [63,-23,10,17,54,3,.4], [67,12,9,13,66,1,.2], [129,40,11,20,71,-4,.6],
    [116,79,15,15,58,5,.2], [84,92,10,11,36,-5,-.5], [-75,102,14,11,43,0,.4],
  ]) cliff(x,z,w,d,h,t,a);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 11; i++) {
      const a = i * 8.3 + side;
      cliff(side * (169 + 6 * sin(a)), 134 - i * 31, 17, 20, 112 + 43 * cos(a), 6 * sin(a), .38 * cos(a));
    }
    for (let i = 0; i < 5; i++) {
      cliff(side * (19 + i * 32), -204, 24, 17, 123 + 39 * sin(3.6 * i + side), i - 3, .21 * i);
    }
  }
  // Close rubble gives a human scale to the walls, with a clear central track.
  for (let i = 0; i < 32; i++) {
    const x = (i % 2 ? -1 : 1) * (4.2 + 3.8 * (.5 + .5 * sin(i * 2.36)));
    const z = 173 - i * 1.86, r = .19 + (Math.abs(x) - 4) ** 2 * .093;
    rock("boulder", x, z, [r, r * .67, r * 1.4], i * 3.7, 0, ground(x, z) - r * .18);
  }
  signal("Південна брама", 2, 107, "Тут ми розділилися. Двоє пішли ліворуч до мосту. Решта зникли за блакитною аркою.");
  for (const [x,z,r] of [[-19,75,3],[22,80,2],[-60,69,2],[-103,44,4],[-80,26,2],
    [-98,-26,2],[-74,-52,3],[-73,-99,2],[-108,-104,4],[-83,-130,2],[-31,-135,3],
    [27,-122,3],[102,-108,4],[81,-54,2],[123,-82,3],[46,-34,2],[43,13,3],[110,58,3],
    [5,49,1.7],[-21,47,2],[-35,-14,3],[-11,-24,1.4],[26,-31,2],[-37,-87,1.6]]) {
    rock("boulder", x, z, [r * 1.3, r, r], .14 * z);
  }

  // The span has a continuous deck. A catenary made of short straight lengths
  // is visible against the sky from the meltwater passage directly below.
  const bridge = group("Переправа", [-88, 17, -39]);
  part(bridge, "Настил", steel, [-88, 16.84, -39], [4.8, .54, 29]);
  for (const x of [-90.3, -85.7]) {
    part(bridge, "Край настилу", copper, [x, 17.14, -39], [.17, .14, 29]);
    part(bridge, "Поручень", steel, [x, 18.12, -39], [.12, .12, 29]);
    for (const z of [-53, -25]) {
      part(bridge, "Пілон", steel, [x, 17, z], [.67, 11, .82]);
      part(bridge, "Оголовок", copper, [x, 22.25, z], [.78, .87, .94]);
    }
    const sag = (dz: number) => 19.04 + .016 * dz ** 2;
    for (let dz = -14; dz < 14; dz += 4) {
      const y = sag(dz), dy = sag(dz + 4) - y;
      part(bridge, "Трос", steel, [x, y + dy / 2, dz - 37], [.13, .13, Math.hypot(4, dy) + .07],
        [Math.atan2(-dy, 4) || 0, 0, 0]);
      if (dz > -14) part(bridge, "Підвіс", steel, [x, (y + 17) / 2, dz - 39], [.09, y - 17, .09]);
    }
  }
  signal("Верхній пост", -87, 2, "У просвіті між шпилями видно кільце. Під мостом теж є шлях до озера.");
  signal("Під переправою", -90, -39, "Перший сигнал прийшов з-під криги. Ми виставили антени просто на озері.");
  // Thin orange survey poles are visible over the next snow crest.
  for (const [x,z] of [[-15,88],[-44,80],[-77,68],[-93,29],[-104,20],[-114,1],
    [-123,-23],[-109,-37],[-62,-37],[-90,-76],[-80,-100],[-76,-134],
    [19,92],[49,86],[94,43],[102,-33],[90,-66],[87,-98],[61,-102],[34,-113]]) {
    const y = ground(x,z), stake = group("Віха", [x, y, z]);
    part(stake, "Віха", steel, [x, y + .86, z], [.073, 2.42, .073]);
    part(stake, "Сигнальна стрічка", copper, [x, y + 1.83, z], [.119, .57, .119]);
  }

  // A glacier cave, with a slit between the overhanging ice roofs.
  rock("arch", 77, 60, [2.6, 2.7, 2.6], -.57, 0, ground(77,60) - 1, true);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      cliff(99 + side * (13 + i % 2), 29 - i * 14, 8, 9, 27 + 6 * cos(i + side), -side * 3, i * .07, true);
    }
  }
  for (const [z,y,angle] of [[28,8,-.2],[16,9,.17],[-1,11,.29],[-12,7,-.1]]) {
    const roof = rock("slabs", 99, z, [4.4, 3.1, 3.3], .05, 0, y, true);
    roof.rotation[2] = angle;
  }
  for (const [x,z,h] of [[83,39,9],[111,47,7],[103,23,4],[95,15,6],[104,2,5],
    [93,-14,8],[108,-22,8],[87,-26,11],[45,-66,7],[37,-54,3],[24,-94,5],[-18,-92,3],[-26,-59,6]]) {
    cliff(x,z,h * .23,h * .3,h + 4,16 * sin(z),z,true);
    rock("boulder", x, z, [h * .44, h * .26, h * .32], z, 0, ground(x,z) - .5, true);
  }
  signal("Блакитний грот", 101, 8, "Під склепінням сніг не тане. Сьогодні крізь лід уперше побачили зорі. Був полудень.");

  const array = group("Станція на льоду", [8, -3.6, -76]);
  for (let i = 0; i < 5; i++) {
    const a = .85 * i - .1, x = 8 + 10 * cos(a), z = -76 - 10 * sin(a);
    const h = i === 2 ? 14 : i % 2 ? 8 : 4;
    part(array, "Радіощогла", steel, [x, h / 2 - 4, z], [.31, h, .31]);
    part(array, "Маркування", copper, [x, h - 4.8, z], [.35, 1.3, .35]);
    for (let j = 0; j < 3; j++) part(array, "Диполь", steel, [x, h - 4.3 - j * .55, z],
      [2.4 + j * .65, .12, .14], [0, a, 0]);
  }
  signal("Мертва частота", 8, -76, "Ми записали власні голоси. У записі йдеться про тріщину в кільці. Завтра підемо на північ і перевіримо.");

  // The buried lower arc leaves a wide walk-through opening at the summit.
  const ring = group("Розколоте кільце", [0, 31, -165]);
  const step = PI / 20;
  for (let i = -5; i <= 25; i++) {
    if (i >= 6 && i <= 9) continue;
    const a = i * step;
    const arc = (r: number, z: number): Vec3 => [r * cos(a), 31 + r * sin(a), z];
    part(ring, "Обід", steel, arc(18, -165), [2.7, 2.91, 3.9], [0, 0, a]);
    part(ring, "Внутрішня дуга", i % 5 === 0 ? copper : chalk, arc(16.48, -165), [.55, 2.5, 2.4], [0, 0, a]);
    if (i % 4 === 0) part(ring, "Ребро", copper, arc(18.3, -165), [3.7, .52, 4.3], [0, 0, a]);
  }
  for (const x of [-13, 13]) part(ring, "Устій", steel, [x, 19, -165], [6.4, 9, 7], [0, 0, -.35 * Math.sign(x)]);
  part(ring, "Уламок", steel, [7, 21, -153], [3.3, 8, 3.9], [0, -.4, .98]);
  for (const [x,z,w,h,lean] of [[-15,-179,4,22,-8],[-9,-187,2,15,13],[-3,-183,2,10,20],
    [5,-188,3,19,8],[11,-181,4,23,-6],[18,-187,6,36,-5]]) {
    rock("cliff", x,z,[w/7,h/36,w/6],x*.3,lean,ground(x,z)-3,true);
  }
  rock("slabs", -7,-178,[1.4,1.6,1.7],.32,0,ground(-7,-178)-1,true);
  rock("boulder", 6,-179,[3.2,2.4,3],-.47,0,ground(6,-179)-1,true);
  signal("Радіотиша", -2, -165, "Тріщина точно на місці. З цього боку кільця видно нашу долину. З іншого — той самий ранок, коли ми прийшли.");

  const environment = presetEnvironment("overcast");
  Object.assign(environment, { skyColor: "#e4e9ea", fogDensity: .0069, sunAzimuth: 171, sunElevation: 23,
    sunColor: "#fff1da", sunIntensity: 2, ambientSky: "#d1dff6", ambientGround: "#8796b1",
    ambientIntensity: .97, envIntensity: .41, exposure: 1.04 });
  Object.assign(environment.particles, { enabled: true, color: "#ffffff", count: 1850, size: 21, opacity: .72 });
  return { version: 1, id: "glacier-preview", name: "Білий розлом", updatedAt: new Date().toISOString(),
    hero: "arah", spawn: [0, ground(0,169) + SPAWN_CAPSULE_LIFT, 169], objects, groups, environment };
}
