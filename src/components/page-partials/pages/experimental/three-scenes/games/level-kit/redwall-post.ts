import { contentItemByKey, createObject } from "./level-objects";
import type { LevelObject, Vec3 } from "./level.types";

/** Made by scripts/redwall-post.py. The middle of each model over the floor of the garage, from post.json. */
export const POST_SHELL = "/3d-models/redwall/post-shell.glb";
const SHELL: Vec3 = [-6.825, -.9, .77], TRIM: Vec3 = [-5.3912, -.9, .45];
/** Rooms of the post over that floor: middle, then half of the size. No snow falls in them. */
export const POST_ROOMS: [Vec3, Vec3][] = [[[0, 3.1, 0], [8.4, 3.8, 5.45]], [[-14, 2.7, 0], [5.5, 2.95, 4.1]]];
/** Where the floor of the garage is, and which way the post looks. The front is local +Z. */
export const POST_AT: Vec3 = [41, -.48, 89], POST_YAW = -.16;
const c = Math.cos(POST_YAW), s = Math.sin(POST_YAW);
/** A place of the post in the world. */
export const inPost = (x: number, y: number, z: number): Vec3 => [POST_AT[0] + x * c + z * s, POST_AT[1] + y, POST_AT[2] - x * s + z * c];

const H = Math.PI / 2, UP = 2.85, DESK = UP + .79;
/** Things in the rooms: model, x, y, z, turn. */
const THINGS: [string, number, number, number, number?][] = [
  // Garage: a bench and stores along the walls, the middle is free for a truck.
  ["steel_frame_shelves_03", 7.72, 0, -3.7, -H], ["metal_tool_chest", 7.75, 0, .3, -H], ["metal_office_desk", 7.55, 0, 2.6, -H], ["bench_vice_01", 7.5, .79, 3.3, -H],
  ["metal_toolbox", 7.6, .79, 2.3, -1.3], ["tool_cart", 5.4, 0, 3.9, .3], ["korean_fire_extinguisher_01", 2.75, 0, 4.95, Math.PI], ["propane_tank", 3.3, 0, 4.9, .4],
  ["barrel_03", -7.7, 0, 4.7], ["barrel_03", -6.95, 0, 4.8, 2], ["barrel_03", -7.75, 0, 3.95, 4], ["metal_jerrycan", -6.9, 0, 4.1, .5], ["metal_jerrycan", -6.5, 0, 4.25, 1.1],
  ["old_tyre", -7.95, 0, 2.6, H], ["old_tyre", -7.72, 0, 2.55, H + .08], ["old_tyre", -7.5, 0, 2.65, H - .1], ["wooden_crate_02", -6.9, 0, -4.5, .1], ["wooden_crate_02", -6.8, .46, -4.5, -.15],
  ["old_military_crate", -4.9, 0, -4.5, .05], ["steel_frame_shelves_01", -2.6, 0, -4.9], ["steel_frame_shelves_01", -1.3, 0, -4.9], ["old_military_crate", 2, 0, -4.4, -.2], ["portable_generator", 4.1, 0, -4.4, .2],
  // Gallery.
  ["steel_frame_shelves_01", 2.2, UP, -4.9], ["steel_frame_shelves_01", 3.5, UP, -4.9], ["wooden_crate_02", -2.5, UP, -4.75, .2], ["barrel_03", -3.9, UP, -4.7], ["old_tyre", .6, UP, -5, .05],
  // Kitchen, then the bunks by the stove.
  ["WoodenTable_01", -11.4, 0, -2.2, .05], ["metal_stool_02", -12.1, 0, -1.3], ["metal_stool_02", -10.9, 0, -1.2, 1], ["vintage_electric_kettle", -11.9, .55, -2.2, 1], ["russian_food_cans_01", -11.1, .55, -2.25, .4],
  ["painted_wooden_cabinet", -13.6, 0, 2.5, H], ["rubber_boots", -10.2, 0, 3.6, 2.9], ["metal_jerrycan", -9, 0, -3.5, .3],
  ["old_bed_frame", -18.6, 0, -2.6], ["old_bed_frame", -18.6, 0, 1.6], ["barrel_stove", -15.9, 0, -3.2], ["metal_stool_02", -16.9, 0, -2.2, .5], ["old_military_crate", -15, 0, 3.3, Math.PI],
  // Radio room upstairs.
  ["metal_office_desk", -14.9, UP, 3.3, Math.PI], ["vintage_radio_transceiver", -15.2, DESK, 3.4, Math.PI - .15], ["power_box_01", -14.2, DESK, 3.45, Math.PI + .1], ["metal_stool_02", -14.9, UP, 2.3, .3],
  ["steel_frame_shelves_01", -17.5, UP, -3.5], ["steel_frame_shelves_01", -16.2, UP, -3.5], ["painted_wooden_cabinet", -13.7, UP, -3.6], ["wooden_crate_02", -9.4, UP, 3.3, .2],
  // Yard.
  ["utility_box_02", 7.6, -.2, 6.05], ["portable_generator", 6.2, -.2, 6.3, .15], ["barrel_03", 5.2, -.2, 6.1], ["barrel_03", -21.9, -.35, 2.1], ["barrel_03", -21.2, -.35, 2.3, 1], ["wooden_crate_02", -21.6, -.35, 3.6, .3], ["metal_jerrycan", -3.6, -.3, 5.95, .4],
];

/** The post of the gate guard: the building, its stairs, lights and everything in the rooms. Each is an object of its own. */
export function post(groupId: string, light: (name: string, at: Vec3, halo: number, intensity: number, distance: number, color: string) => void): LevelObject[] {
  const put = (key: string, name: string | undefined, at: Vec3, turn = 0, more: Partial<LevelObject> = {}) => {
    const item = contentItemByKey(key)!.make();
    return createObject({ ...item, ...(name && { name }), rotation: [0, POST_YAW + turn, 0], groupId, ...more }, at);
  };
  const STEEL = "#3c4247";
  const out = [
    put("post-shell", "Будівля застави", inPost(...SHELL)),
    put("post-trim", "Вікна, труби, антени", inPost(...TRIM), 0, { physics: "none" }),
    put("stairs", "Сходи на антресоль", inPost(4, UP / 2, -1.6), -H, { scale: [1.1, UP, 4.4], steps: 15, color: STEEL, breakable: false, gridTexture: false }),
    put("stairs", "Зовнішні сходи", inPost(-20.3, (UP - .4) / 2, 5.6), 0, { scale: [1.3, UP + .4, 4.8], steps: 17, color: STEEL, breakable: false, gridTexture: false }),
    ...THINGS.map(([key, x, y, z, turn]) => put("prop-" + key.toLowerCase(), undefined, inPost(x, y, z), turn)),
  ];
  const WARM = "#ffb469";
  const hang = (x: number, y: number, z: number, scale = 1) => out.push(put("lamp-2", undefined, inPost(x, y, z), 0, { color: WARM, scale: [scale, scale, scale] }));
  for (const x of [-4.5, 0, 4.5]) hang(x, 4.9, 0, 1.15);
  hang(-11.3, 2.05, 0, .7);
  hang(-14, 4.35, .5);
  hang(-16.4, 2.05, .4, .7);
  out.push(put("lamp-0", "Ліхтар над брамою", inPost(0, 4.05, 6.15), 0, { color: WARM, scale: [.42, .42, .42] }));
  light("Світло гаража", inPost(0, 4.85, 0), 1.1, 95, 17, WARM);
  light("Світло над брамою", inPost(0, 4.05, 6.35), .9, 45, 15, WARM);
  light("Світло кухні", inPost(-11.3, 2, 0), .6, 16, 8, WARM);
  light("Жар печі", inPost(-15.9, .7, -2.6), .5, 9, 6, "#ff7a2a");
  light("Світло радіорубки", inPost(-14, 4.3, .5), .7, 22, 10, WARM);
  light("Світло під навісом", inPost(-20.6, 4.7, 2.4), .8, 20, 10, "#ff8d4a");
  return out;
}
