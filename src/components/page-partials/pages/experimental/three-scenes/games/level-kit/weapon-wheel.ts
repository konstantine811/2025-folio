import { WEAPONS, weaponLabel, type Loadout, type SwordLook, type Weapon } from "../../character-controller/rifle/weapons";
import { gunSlots, type WheelSlot } from "./player-loadout";

/** Clockwise from the bottom, always in this order. What the hero does not have takes no sector. */
export const WHEEL: WheelSlot[] = ["none", "sword", "gun", "side", "torch", "dual"];
/** Degrees clockwise from the top, of `count` sectors. */
export const sectorAngle = (index: number, count: number) => (180 + index * 360 / count) % 360;
/** Pixels from the middle where nothing is meant yet, and how far the pointer goes. */
export const DEAD = 34, REACH = 130;
/** A press shorter than this leaves the wheel open for a click. */
export const TAP_MS = 220;

/** The sector a pointer looks at, in pixels right and down of the middle. */
export function sectorAt(x: number, y: number, count: number): number | undefined {
  if (Math.hypot(x, y) < DEAD) return;
  const angle = Math.atan2(x, -y) * 180 / Math.PI - 180;
  return Math.round(((angle % 360) + 360) % 360 * count / 360) % count;
}

const icon = (label: string) => `/images/weapons/${label}.webp`;
/** Drawn from the models by scripts/level-kit-weapon-icons.mjs. */
export const ICONS = [...Object.keys(WEAPONS).filter(w => w !== "sword"), "flat", "medieval", "torch"].map(icon);

export type WheelItem = { slot: WheelSlot; weapon?: Weapon; ammo?: number; label: string; icon?: string; inHands: boolean };
type Stock = Parameters<typeof gunSlots>[1];

export function wheelItems(rifle: Loadout & { armed: boolean; look: SwordLook }, stock: Stock, torch: { has: boolean; wanted: boolean }): WheelItem[] {
  const guns = gunSlots(rifle, stock);
  return WHEEL.flatMap((slot): WheelItem[] => {
    if (slot === "none") return [{ slot, label: "emptyHands", inHands: !rifle.armed && !torch.wanted }];
    if (slot === "torch") return torch.has ? [{ slot, label: slot, icon: icon(slot), inHands: !rifle.armed && torch.wanted }] : [];
    const load = slot === "gun" || slot === "side" ? guns[slot] : { weapon: slot, ammo: 0 };
    if (!load) return [];
    const label = weaponLabel(load.weapon, rifle.look);
    return [{ slot, ...load, label, icon: icon(label), inHands: rifle.armed && rifle.weapon === load.weapon }];
  });
}
