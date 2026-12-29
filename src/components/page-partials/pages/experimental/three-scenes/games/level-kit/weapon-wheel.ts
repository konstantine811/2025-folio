import { WEAPONS, weaponLabel, type Loadout, type SwordLook, type Weapon } from "../../character-controller/rifle/weapons";
import { gunSlots, type WheelSlot } from "./player-loadout";

/** Clockwise from the bottom. Every kind keeps its place, so the hand learns the way to it. */
export const WHEEL: WheelSlot[] = ["none", "sword", "gun", "side", "torch", "dual"];
export const SECTOR = 360 / WHEEL.length;
/** Degrees clockwise from the top. */
export const sectorAngle = (index: number) => (180 + index * SECTOR) % 360;
/** Pixels from the middle where nothing is meant yet, and how far the pointer goes. */
export const DEAD = 34, REACH = 130;
/** A press shorter than this leaves the wheel open for a click. */
export const TAP_MS = 220;

/** The sector a pointer looks at, in pixels right and down of the middle. */
export function sectorAt(x: number, y: number): number | undefined {
  if (Math.hypot(x, y) < DEAD) return;
  const angle = Math.atan2(x, -y) * 180 / Math.PI - 180;
  return Math.round(((angle % 360) + 360) % 360 / SECTOR) % WHEEL.length;
}

const icon = (label: string) => `/images/weapons/${label}.webp`;
/** Drawn from the models by scripts/level-kit-weapon-icons.mjs. */
export const ICONS = [...Object.keys(WEAPONS).filter(w => w !== "sword"), "flat", "medieval", "torch"].map(icon);

export type WheelItem = { slot: WheelSlot; weapon?: Weapon; ammo?: number; label: string; icon?: string; inHands: boolean };
type Stock = Parameters<typeof gunSlots>[1];

export function wheelItems(rifle: Loadout & { armed: boolean; look: SwordLook }, stock: Stock, torch: { has: boolean; wanted: boolean }): WheelItem[] {
  const guns = gunSlots(rifle, stock);
  return WHEEL.map(slot => {
    if (slot === "none") return { slot, label: "emptyHands", inHands: !rifle.armed && !torch.wanted };
    if (slot === "torch") return torch.has ? { slot, label: slot, icon: icon(slot), inHands: !rifle.armed && torch.wanted } : { slot, label: "empty", inHands: false };
    const load = slot === "gun" || slot === "side" ? guns[slot] : { weapon: slot, ammo: 0 };
    if (!load) return { slot, label: "empty", inHands: false };
    const label = weaponLabel(load.weapon, rifle.look);
    return { slot, ...load, label, icon: icon(label), inHands: rifle.armed && rifle.weapon === load.weapon };
  });
}
