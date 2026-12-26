import { MathUtils, Vector3 } from "three";
import { RIFLE, RIFLE_MODEL, RIFLE_POINTS } from "./rifle-config";

type WeaponSpec = {
  name: string;
  url: string | null;
  /** Rounds per magazine. Zero for a weapon without ammo. */
  magazine: number;
  /** Rounds, or melee swings, per second. */
  fireRate: number;
  damage: number;
  /** Swings instead of firing: both hands on the saw grip, no aim, ammo or reload. */
  melee: boolean;
  /** The arms brace a heavier firearm. */
  heavy: boolean;
};

export const SAW_PERIOD = 1.12;
export const CUT_TIME = 0.46;
export const SAW_BITE = 0.105;

// Thirty-fps source ranges. Only the last, descending cut of slash (4)
// belongs to the overhead attack. Each contact key maps to CUT_TIME.
export const SAW_ATTACKS = [
  { kind: "diagonal", clip: "Slash (1)", start: 0, hit: 20, end: 38, rate: 0.86, arc: 0.54 },
  { kind: "reverse", clip: "Slash", start: 0, hit: 28.5, end: 55, rate: 0.74, arc: 0.54 },
  { kind: "thrust", clip: "attack", start: 0, hit: 16, end: 36, rate: 1.04, arc: 0.18 },
  { kind: "overhead", clip: "slash (4)", start: 24, hit: 41, end: 54, rate: 0.8, arc: 0.27 },
  { kind: "spin", clip: "High Spin Attack", start: 0, hit: 34.3, end: 56, rate: 0.68, arc: 0.65 },
] as const;

export const KICK = { start: 2, hit: 24, end: 50, rate: 1.08 };
export type GroundCut = { target: string; point: Vector3 };
export type SawPose = { attack: number; guard: number; deflect: number; groundCut?: GroundCut; kick?: string };
export const READY_SAW: SawPose = { attack: 0, guard: 0, deflect: 0, groundCut: undefined, kick: undefined };

/** The imported slashes and kick supply the actual weapon path. */
export function swordWeight(t: number, action: SawPose) {
  const kind = SAW_ATTACKS[action.attack].kind;
  if (action.groundCut || (!action.kick && (kind === "thrust" || kind === "overhead"))) return 0;
  return MathUtils.smoothstep(t, 0, 0.105) * (1 - MathUtils.smoothstep(t, 0.9, SAW_PERIOD));
}

/** The models in the hands. Each GLB comes from scripts/level-kit-blade.py: tip
 * along +Z, the middle of the handle at the origin. A new model needs only its
 * own row. `scale` shortens the blade for one hand; `roll` turns the edge about
 * the handle; `trail` is the lit part of the edge, from and to. */
export const BLADES = {
  sword: { url: "/3d-models/props/sword-flat.glb", scale: 1, roll: Math.PI, trail: [[0, .16, .42], [0, .17, .93]] },
  dual: { url: "/3d-models/props/sword-flat.glb", scale: .66, roll: Math.PI, trail: [[0, .1, .26], [0, .11, .61]] },
} as const;

/** Code that asks about a trait (`melee`, `heavy`) works for a new weapon too.
 * Only the AK's magazine drop and the saw's chain depend on their models. */
export const WEAPONS = {
  ak: { name: "AK", url: RIFLE_MODEL, magazine: RIFLE.magazine, fireRate: RIFLE.fireRate, damage: 10, melee: false, heavy: false },
  sword: { name: "Клинок", url: BLADES.sword.url, magazine: 0, fireRate: 1.55, damage: 32, melee: true, heavy: false },
  dual: { name: "Парні клинки", url: BLADES.dual.url, magazine: 0, fireRate: 2.3, damage: 20, melee: true, heavy: false },
  saw: { name: "Ланцюгова пила", url: "/3d-models/props/chainsword.glb", magazine: 0, fireRate: 1 / SAW_PERIOD, damage: 45, melee: true, heavy: false },
  machineGun: { name: "Кулемет", url: "/3d-models/props/machine-gun.glb", magazine: 60, fireRate: 12, damage: 14, melee: false, heavy: true },
  flamethrower: { name: "Вогнемет", url: null, magazine: 80, fireRate: 10, damage: 2, melee: false, heavy: true },
  pistol: { name: "Пістолет", url: null, magazine: 12, fireRate: 5, damage: 18, melee: false, heavy: false },
} as const satisfies Record<string, WeaponSpec>;
export type Weapon = keyof typeof WEAPONS;
export type Blade = "sword" | "dual";
export const isBlade = (weapon: unknown): weapon is Blade => weapon === "sword" || weapon === "dual";
const pistolTip = new Vector3(.0015, .19, .045);
export const muzzleOf = (weapon: Weapon) => weapon === "pistol" ? pistolTip : RIFLE_POINTS.muzzle;
/** Robots carry these. PlayerStart can start with one instead of the AK. */
export type RobotWeapon = "saw" | "machineGun";
export const ROBOT_WEAPONS: RobotWeapon[] = ["saw", "machineGun"];
export type Loadout = { weapon: Weapon; ammo: number };

export function isRobotWeapon(value: unknown): value is RobotWeapon {
  return ROBOT_WEAPONS.includes(value as RobotWeapon);
}

export function loaded(weapon: Weapon): Loadout {
  return { weapon, ammo: WEAPONS[weapon].magazine };
}
