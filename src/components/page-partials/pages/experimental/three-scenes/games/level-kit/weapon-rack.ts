import type { SwordLook, Weapon } from "../../character-controller/rifle/weapons";

export type RackSlot = {
  weapon: Weapon;
  /** Which of the two long swords. */
  look?: SwordLook;
  /** Centre of the weapon on the panel, in metres from the middle of the base. */
  at: [number, number];
  /** Long guns lie across the panel; blades and the saw hang point down. */
  upright: boolean;
  /** The lit plate behind it. */
  plate: [number, number];
};

/** Guns on the left, blades on the right. Every weapon of the game has a slot. */
export const RACK_SLOTS: RackSlot[] = [
  { weapon: "machineGun", at: [-.8, 1.74], upright: false, plate: [1.28, .36] },
  { weapon: "ak", at: [-.8, 1.33], upright: false, plate: [1.28, .36] },
  { weapon: "flamethrower", at: [-.8, .92], upright: false, plate: [1.28, .36] },
  { weapon: "pistol", at: [-.8, .54], upright: false, plate: [.5, .3] },
  { weapon: "sword", look: "flat", at: [.04, 1.23], upright: true, plate: [.27, 1.36] },
  { weapon: "sword", look: "medieval", at: [.39, 1.23], upright: true, plate: [.32, 1.36] },
  { weapon: "dual", at: [.81, 1.43], upright: true, plate: [.42, .96] },
  { weapon: "saw", at: [1.22, 1.2], upright: true, plate: [.38, 1.42] },
];
export const RACK = { width: 3, height: 2.1, depth: .4 };

/** Player's feet in the rack's own space: in front of it, within an arm and a step. */
export const besideRack = (x: number, y: number, z: number) =>
  Math.abs(x) < RACK.width / 2 + .4 && Math.abs(y) < 1.2 && z > 0 && z < 1.9;

/** The weapon the player looks at. Without a point on the panel, the one they stand by. */
export function rackChoice(look: { x: number; y: number } | null, standing: number): RackSlot {
  const aimed = look && Math.abs(look.x) < RACK.width / 2 + .3 && look.y > -.2 && look.y < RACK.height + .4;
  const [x, y] = aimed ? [look.x, look.y] : [standing, 1.3];
  let best = RACK_SLOTS[0], nearest = Infinity;
  for (const slot of RACK_SLOTS) {
    // Distance to the plate, not to its centre: a long sword is easy to point at anywhere.
    const distance = Math.hypot(Math.max(0, Math.abs(x - slot.at[0]) - slot.plate[0] / 2),
      Math.max(0, Math.abs(y - slot.at[1]) - slot.plate[1] / 2)) + Math.hypot(x - slot.at[0], y - slot.at[1]) * .01;
    if (distance < nearest) [best, nearest] = [slot, distance];
  }
  return best;
}
