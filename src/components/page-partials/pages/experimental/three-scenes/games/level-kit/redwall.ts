import { Euler, Quaternion, Vector3 } from "three";
import { alongWall, atWall, brink, fromRoad, fromWall, redwallHeight as ground, REDWALL_SIZE, ROAD, WALL } from "./landscape/redwall-height";
import { inPost, post, POST_AT, POST_YAW } from "./redwall-post";
import { presetEnvironment } from "./level-environment";
import { contentItemByKey, createObject, SPAWN_CAPSULE_LIFT } from "./level-objects";
import type { LevelDocument, LevelGroup, LevelObject, Vec3 } from "./level.types";

const { sin, cos, abs, hypot, atan2, min, PI } = Math;
/** Turn about the vertical after tipping about X, in the order level objects store. */
function turned(yaw: number, pitch: number): Vec3 {
  const { x, y, z } = new Euler(pitch, yaw, 0, "YXZ").reorder("XYZ");
  return [x, y, z];
}
const RED = ["#5f1d14", "#531811", "#6b2418"], DEEP = "#56190f", DARK = "#1d1f22";
const STEEL = "#4b5156", LAMP = "#ff2014";
/** Height of the wall and of the gate in it, in metres. */
const HIGH = 140, GATE_HIGH = 72;
/** The 4x4, and where the hull of its grey-box stood. */
const TRUCK_AT = [64, 101], HULL_AT = [64 - .9 * cos(.5), 101 + .9 * sin(.5)];

/** The 4x4 on the road to the gate. It stands on its four wheels, so it lies as the ground does. */
function truck() {
  const yaw = .5, [x, z] = TRUCK_AT, under = (side: number, ahead: number) =>
    ground(x + side * cos(yaw) + ahead * sin(yaw), z - side * sin(yaw) + ahead * cos(yaw));
  const corners = [under(.84, 1.77), under(-.84, 1.77), under(.84, -1.26), under(-.84, -1.26)], [fl, fr, rl, rr] = corners;
  const nose = atan2(rl + rr - fl - fr, 2 * 3.03), lean = atan2(fl + rl - fr - rr, 2 * 1.68);
  const turn = new Euler(nose, yaw, lean, "YXZ").reorder("XYZ");
  return createObject({ ...contentItemByKey("truck")!.make(), rotation: [turn.x, turn.y, turn.z] },
    [x, corners.reduce((sum, y) => sum + y) / 4 - .25 * sin(nose), z]);
}

/** Saved copies from before the 4x4 have a grey-box one of eight blocks. Put the real one in its place, wherever the author moved it. */
export function upgradeRedwall(level: LevelDocument): LevelDocument {
  const BLOCKS = new Set(["Кузов", "Кабіна", "Капот", "Скло", "Колесо"]);
  const old = new Map((level.groups ?? []).filter(g => g.name === "Всюдихід").flatMap(({ id }) => {
    const hull = level.objects.find(o => o.groupId === id && o.type === "box" && o.name === "Кузов");
    return hull ? [[id, hull] as const] : [];
  }));
  if (!old.size) return level;
  const objects = level.objects.flatMap(o => {
    const hull = o.groupId && old.get(o.groupId);
    if (!hull || !BLOCKS.has(o.name ?? "")) return [o];
    if (o !== hull) return [];
    const real = { ...truck(), id: o.id, ...(o.hidden && { hidden: true }), ...(o.locked && { locked: true }) };
    if (hypot(o.position[0] - HULL_AT[0], o.position[2] - HULL_AT[1]) < .05) return [real];
    // The blocks pointed along +X and the hull sat behind and above their origin. The model points along +Z.
    const turn = new Quaternion().setFromEuler(new Euler(...o.rotation));
    const at = new Vector3(.9, -1.75, 0).applyQuaternion(turn).add(new Vector3(...o.position));
    const { x, y, z } = new Euler().setFromQuaternion(turn.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), PI / 2)));
    return [{ ...real, position: at.toArray() as Vec3, rotation: [x, y, z] as Vec3 }];
  });
  const used = new Set(objects.map(o => o.groupId));
  return { ...level, objects, groups: level.groups!.filter(g => !old.has(g.id) || used.has(g.id)) };
}

/** Blockout of the valley under the red wall: only scale, light and the way
 * through. Everything but the ground is an object of its own. */
export function redwall(): LevelDocument {
  const groups: LevelGroup[] = [];
  const start: Vec3 = [0, ground(0, 276), 276];
  const objects: LevelObject[] = [
    createObject({ ...contentItemByKey("glacier")!.make(), name: "Долина під стіною", relief: "redwall",
      scale: [...REDWALL_SIZE] }, [0, 0, 0]),
    { id: "redwall-start", type: "playerStart", name: "PlayerStart", position: start,
      rotation: [0, PI, 0], scale: [1, 1, 1], physics: "none" },
  ];
  function group(name: string, position: Vec3) {
    const id = crypto.randomUUID();
    groups.push({ id, name, position, rotation: [0, 0, 0], scale: [1, 1, 1] });
    return id;
  }
  function part(groupId: string | undefined, name: string, color: string, at: Vec3, scale: Vec3, rotation: Vec3 = [0, 0, 0],
    key: "cube" | "cylinder" | "ramp" = "cube", solid = true) {
    const made = createObject({ ...contentItemByKey(key)!.make(), name, color, scale, rotation,
      gridTexture: false, breakable: false, ...(groupId && { groupId }), ...(!solid && { physics: "none" as const }) }, at);
    objects.push(made);
    return made;
  }
  function lamp(groupId: string | undefined, name: string, at: Vec3, halo: number, intensity: number, distance: number, color = LAMP) {
    objects.push(createObject({ ...contentItemByKey("point-light")!.make(), name, color, intensity, distance, halo,
      ...(groupId && { groupId }) }, at));
  }
  /** The lamp itself. `kind` 0 hangs on a wall 1.5 m behind its glass, 1 stands on a post of 2 m. */
  function fixture(groupId: string | undefined, kind: 0 | 1, at: Vec3, size: number, yaw = 0, color = LAMP) {
    const item = contentItemByKey("lamp-" + kind)!.make();
    objects.push(createObject({ ...item, color, scale: [size, size, size], rotation: [0, yaw, 0], ...(groupId && { groupId }) }, at));
  }

  // The wall runs past the player and 900 m into the haze. Local X of a part
  // lies along it, local Z points to the valley.
  const face = WALL.yaw - PI / 2;
  const onWall = (groupId: string, name: string, color: string, along: number, out: number, y: number, scale: Vec3, solid = true) => {
    const [x, z] = atWall(along, out);
    return Object.assign(part(groupId, name, color, [x, y, z], scale, [0, face, 0], "cube", solid), { finish: "rust" as const });
  };
  const BAY = 60, FOOT = -14;
  for (let bay = -5; bay <= 15; bay++) {
    const s = bay * BAY, near = bay < 7, [x, z] = atWall(s, 0);
    const wall = group("Стіна · секція " + (bay + 6), [x, 0, z]);
    const top = HIGH + 3 * sin(bay * 2.3), tone = RED[(bay * 7 + 35) % 3];
    const slab = (along: number, width: number, low: number, high: number, out: number, color: string) =>
      onWall(wall, "Плита", color, s + along, out - 13, (low + high) / 2, [width, high - low, 26], near);
    if (bay === 0) {
      for (const side of [-1, 1]) slab(side * 24, 12, FOOT, top, 0, tone);
      slab(0, 36, GATE_HIGH, top, 0, tone);
    } else {
      // Two tiers of plates that do not line up, as if the wall grew for decades.
      const split = 52 + 26 * abs(sin(bay * 1.7)), cut = 12 * sin(bay * 3.1);
      slab(0, BAY, FOOT, split, 0, tone);
      slab(-BAY / 4 + cut / 2, BAY / 2 + cut, split, top, .9, RED[(bay * 5 + 31) % 3]);
      slab(BAY / 4 + cut / 2, BAY / 2 - cut, split, top, -.9, RED[(bay * 3 + 32) % 3]);
      onWall(wall, "Карниз", DEEP, s, 1.1, split, [BAY, 2.4, 3.4], false);
      onWall(wall, "Вентиляція", DARK, s + 14 * cos(bay * 2), 1.4, split + 31, [6.5, 12, 1.2], false);
    }
    onWall(wall, "Ребро", DEEP, s + BAY / 2, 1.6, (top + FOOT) / 2 + 2, [5, top - FOOT + 4, 6], near);
    onWall(wall, "Парапет", DEEP, s, -6, top + 2, [BAY, 4, 16], false);
    const [lx, lz] = atWall(s + BAY / 2, 2);
    fixture(wall, 1, [lx, top + 7, lz], 1.5);
    lamp(wall, "Вогонь парапету", [lx, top + 7, lz], 9, 0, 1);
  }

  const [gx, gz] = atWall(0, 0), sill = ground(...atWall(0, 4));
  const gate = group("Ворота", [gx, sill, gz]);
  for (const side of [-1, 1]) {
    onWall(gate, "Стояк", RED[2], side * 15, 1, GATE_HIGH / 2 + 2, [8, GATE_HIGH + 32, 18]);
    onWall(gate, "Ребро стояка", DEEP, side * 11.6, 8, GATE_HIGH / 2, [1.6, GATE_HIGH + 8, 7]);
    for (const y of [GATE_HIGH * .7, GATE_HIGH * .94]) {
      // The pillar ends ten metres out. The glass is as far from it as the bracket is long.
      const [x, z] = atWall(side * 15, 10 + 1.5 * 2), [ax, az] = atWall(side * 15, 13.7);
      fixture(gate, 0, [x, y, z], 2, face);
      lamp(gate, "Прожектор воріт", [ax, y, az], 13, 520, 80);
    }
  }
  onWall(gate, "Перемичка", RED[1], 0, 1, GATE_HIGH + 6, [38, 14, 17]);
  onWall(gate, "Стулка", "#332c2a", 0, -9, GATE_HIGH / 2 - 4, [24, GATE_HIGH + 8, 4]);
  for (let y = 8; y < GATE_HIGH - 6; y += 9) onWall(gate, "Смуга стулки", DARK, 0, -6.6, y, [22.4, .7, 1.4], false);
  // A door for people, to compare the big one with.
  onWall(gate, "Двері для людей", DARK, 24, .5, sill + 1.2, [1.3, 2.4, 1.2], false);
  const [dx, dz] = atWall(24, 1.1);
  fixture(gate, 0, [dx - .1 * WALL.n[0], sill + 3.2, dz - .1 * WALL.n[1]], .45, face, "#ffb35c");
  lamp(gate, "Лампа над дверима", [dx, sill + 3.2, dz], 1.6, 60, 14, "#ffb35c");

  // The post of the gate guard. Its rooms can be walked through, see redwall-post.ts.
  const [hx, , hz] = POST_AT, hut = group("Застава", POST_AT);
  objects.push(...post(hut, (name, at, halo, intensity, distance, color) => lamp(hut, name, at, halo, intensity, distance, color)));
  part(hut, "Щогла", STEEL, inPost(7.9, 8.6, -6.6), [.22, 19, .22], [0, POST_YAW, 0], "cube", false);
  lamp(hut, "Вогонь щогли", inPost(7.9, 18.2, -6.6), 3, 0, 1);

  objects.push(truck());

  // Poles lead the eye along the road and shrink with the distance.
  let previous: Vec3 | undefined, left = 12, count = 0;
  for (let i = 3; i < ROAD.length; i++) {
    const [ax, az] = ROAD[i - 1], [bx, bz] = ROAD[i], length = hypot(bx - ax, bz - az);
    const ux = (bx - ax) / length, uz = (bz - az) / length;
    for (; left < length; left += 31) {
      const x = ax + ux * left - uz * 9, z = az + uz * left + ux * 9, y = ground(x, z), a = atan2(-ux, -uz);
      if (z < -296) break;
      const pole = group("Стовп " + ++count, [x, y, z]);
      part(pole, "Стовп", "#3b302a", [x, y + 3.9, z], [.34, 8.8, .34], [0, a, 0], "cylinder");
      for (const h of [7.1, 7.9]) part(pole, "Траверса", "#3b302a", [x, y + h, z], [2.3, .15, .15], [0, a, 0], "cube", false);
      const tip: Vec3 = [x, y + 7.95, z];
      if (previous) {
        const last = previous;
        const sag = (t: number): Vec3 => [last[0] + (tip[0] - last[0]) * t, last[1] + (tip[1] - last[1]) * t - 4.4 * t * (1 - t), last[2] + (tip[2] - last[2]) * t];
        for (let k = 0; k < 4; k++) {
          const from = sag(k / 4), to = sag((k + 1) / 4);
          const wx = to[0] - from[0], wy = to[1] - from[1], wz = to[2] - from[2], flat = hypot(wx, wz);
          part(pole, "Дріт", DARK, [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2],
            [.05, .05, hypot(flat, wy)], turned(atan2(wx, wz), -atan2(wy, flat)), "cube", false);
        }
      }
      previous = tip;
    }
    left -= length;
  }

  function crag(name: string, variant: number, x: number, y: number, z: number, scale: Vec3, rotation: Vec3, solid: boolean) {
    objects.push(createObject({ ...contentItemByKey("cliff-" + variant)!.make(), name, scale, rotation: rotation.map(v => v + 0) as Vec3, // no -0: a saved file has none
      ...(!solid && { physics: "none" as const }) }, [x, y, z]));
  }
  /** Width, depth and height in metres. */
  let carved = 0;
  const cliff = (name: string, x: number, y: number, z: number, w: number, d: number, h: number, yaw = 0, tilt = 0, solid = true) =>
    crag(name, carved++ % 2, x, y, z, [w / 42, h / 100, d / 34], turned(yaw, tilt * PI / 180), solid);
  const boulder = (name: string, x: number, y: number, z: number, scale: Vec3, yaw: number) => crag(name, 2, x, y, z, scale, [0, yaw, 0], true);

  // The throat: two faces that hide the wall until the crest.
  for (const [x, z, w, d, h, a, t] of [[-27, 284, 26, 30, 74, .2, 2], [-31, 252, 24, 26, 58, -.3, -2], [-50, 268, 34, 40, 96, .5, 3],
    [28, 286, 26, 32, 82, -.2, -3], [33, 256, 22, 24, 51, .4, 2], [54, 272, 34, 40, 88, -.5, -2], [0, 318, 60, 24, 70, 0, 0]])
    cliff("Скеля проходу", x, ground(0, min(z, 288)) - 6, z, w, d, h, a, t);
  // Dark mass on the right edge of the view, where the wall comes out of the rock.
  for (const [x, z, w, d, h, a] of [[104, 212, 44, 52, 92, .3], [132, 186, 40, 46, 124, -.4], [90, 242, 40, 36, 70, .6], [150, 236, 60, 60, 150, .1]])
    cliff("Скеля праворуч", x, ground(x, z) - 12, z, w, d, h, a, -3);
  // The mountain the wall is pressed against. Out of reach, so not solid.
  for (let i = 0; i < 9; i++) {
    const [x, z] = atWall(20 + i * 112, -180 - 22 * sin(i * 2.1));
    cliff("Гора за стіною", x, -20, z, 150 + 30 * sin(i * 1.3), 130, 215 + 26 * i + 42 * sin(i * 2.7), i * .4, 5 * sin(i * 1.9), false);
  }
  for (const [along, out, w, h] of [[300, -8, 120, 250], [430, 6, 140, 300], [590, 30, 170, 350], [780, 60, 220, 400]]) {
    const [x, z] = atWall(along, out - w * .8 - 50);
    cliff("Скеля над стіною", x, -20, z, w, 120, h, .2 + along * .01, -8, false);
  }
  // Across the ravine: pale giants that only the mist separates.
  for (const [x, z, w, h] of [[-330, 150, 130, 150], [-345, -20, 150, 210], [-330, -190, 140, 180], [-400, -340, 190, 310],
    [-300, -450, 150, 240], [-520, -520, 260, 430], [-360, -700, 240, 380], [-620, -260, 240, 360], [-180, -560, 130, 110]])
    cliff("Гора за проваллям", x, -70, z, w, w * .8, h, x * .7, 4 * sin(z), false);
  // An avalanche closes the road on the saddle. The way on is for a later stage.
  for (let i = 0; i < 9; i++) {
    const x = -160 + (i - 4) * 5.4, z = -296 - 3 * abs(sin(i * 2)), r = 3.2 + 1.5 * sin(i * 1.7);
    boulder("Завал", x, ground(x, z) - .8, z, [r, r * 1.1, r], i * 1.3);
  }
  // Rubble at the foot of the wall and on the brink.
  for (let i = 0; i < 34; i++) {
    const wall = i < 20, q = sin(i * 12.9) * .5 + .5, r = .7 + 2.6 * q * q;
    const z0 = 170 - i * 21;
    const [x, z] = wall ? atWall(-110 + i * 21, 9 + 26 * q) : [brink(z0 + 260) + 9 + 7 * q, z0 + 260];
    if (fromRoad(x, z) < 9 || (wall && abs(alongWall(x, z)) < 26) || hypot(x - hx, z - hz) < 24 || z > 225) continue;
    boulder("Брила", x, ground(x, z) - r * .25, z, [r, r * .8, r * 1.1], i * 2.1);
  }

  // Spruces give the eye a known height at every distance.
  const grow = (x: number, z: number, size: number) => {
    if (fromRoad(x, z) < 8 || fromWall(x, z) < 12 || abs(x) > 250 || abs(z) > 312) return;
    objects.push(createObject({ ...contentItemByKey("spruce")!.make(), physics: "static", scale: [size, size * (1 + .2 * sin(x)), size],
      variant: Math.floor(abs(x * 7.3 + z * 3.1)) % 3, rotation: [0, x * 3, 0] }, [x, ground(x, z) - .25, z]));
  };
  for (const [x, z, n, spread] of [[-46, 168, 5, 11], [-82, 66, 4, 8], [-20, 140, 4, 9], [-104, -30, 5, 10], [-70, -120, 6, 18],
    [-132, -170, 9, 15], [-120, -246, 14, 26], [-178, -262, 13, 20], [-64, -232, 8, 22], [70, 168, 4, 9], [-6, 20, 3, 12]]) {
    for (let i = 0; i < n; i++) {
      const a = i * 2.4, r = spread * Math.sqrt((i + .4) / n);
      grow(x + r * cos(a), z + r * sin(a), .62 + .5 * abs(sin(i * 5.3 + x)));
    }
  }

  const environment = presetEnvironment("overcast");
  Object.assign(environment, { skyColor: "#8fa9aa", fogDensity: .0014, sunColor: "#ffe2bd", sunIntensity: 3.4,
    sunAzimuth: 292, sunElevation: 25, ambientSky: "#a3b6c6", ambientGround: "#5f7079", ambientIntensity: .8,
    envIntensity: .3, exposure: 1.02,
    storm: { power: 80, from: 200 },
    vista: { range: 2400, mist: 11, level: -30, depth: 12, shade: [-40, -120, 620] } });
  Object.assign(environment.particles, { enabled: true, color: "#ffffff", count: 5200, size: 18, opacity: .6 });
  return { version: 1, id: "redwall-preview", name: "Червона стіна", updatedAt: new Date().toISOString(),
    hero: "arah", spawn: [start[0], start[1] + SPAWN_CAPSULE_LIFT, start[2]], objects, groups, environment };
}

/** Where the whole composition opens, for the editor camera and for screenshots. */
export const REDWALL_VIEW = { position: [4, ground(4, 206) + 7, 206] as Vec3, yaw: -.02, pitch: -.03 };
