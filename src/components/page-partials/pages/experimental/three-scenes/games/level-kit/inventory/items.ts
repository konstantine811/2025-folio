import type { FieldOutfit, FieldPiece } from "../../arah/field-armor";

/** Places on the body, in the order of the screen: down the left side of the hero, then down the right. */
export const SLOTS = ["head", "neck", "chest", "body", "waist", "hands", "hip", "legs", "shins"] as const;
export const RONIN_SLOTS = ["coat", "legs", "feet", "chest", "back"] as const;
export const VITER_SLOTS = ["head", "neck", "body", "hands", "waist", "hip", "back", "legs", "feet"] as const;
export const wardrobeSlots = { field: SLOTS, ronin: RONIN_SLOTS, viter: VITER_SLOTS } as const;
export type Wardrobe = keyof typeof wardrobeSlots;
export type Slot = typeof SLOTS[number] | typeof RONIN_SLOTS[number];
/** The field pilot lacks body panels under these clothes. Human has its own complete body. */
export const NEEDED: readonly Slot[] = ["body", "hands", "legs", "shins"];

const PIECES: Record<typeof SLOTS[number], readonly FieldPiece[]> = {
  head: ["Hood"], neck: ["Scarf"], chest: ["Harness"], body: ["Tunic", "Sleeves"], waist: ["Belt"],
  hands: ["Bracers"], hip: ["Drape"], legs: ["Trousers"], shins: ["Greaves"],
};

/** `tint` multiplies the colour of the cloth. `heal`: health it gives back. */
type Clothing = { kind: "clothes"; slot: Slot; tint?: string };
type Supply = { kind: "medicine" | "herb"; heal: number; stack: number };
export type Item = Clothing | Supply;

export const ITEMS = {
  "viter-headset": { kind: "clothes", slot: "head" },
  "viter-vest": { kind: "clothes", slot: "body" },
  "viter-cuffs": { kind: "clothes", slot: "hands" },
  "viter-field-belt": { kind: "clothes", slot: "waist" },
  "viter-field-legs": { kind: "clothes", slot: "legs" },
  "viter-scarf": { kind: "clothes", slot: "neck" },
  "viter-tunic": { kind: "clothes", slot: "body" },
  "viter-gloves": { kind: "clothes", slot: "hands" },
  "viter-belt": { kind: "clothes", slot: "waist" },
  "viter-cape": { kind: "clothes", slot: "hip" },
  "viter-pack": { kind: "clothes", slot: "back" },
  "viter-trousers": { kind: "clothes", slot: "legs" },
  "viter-boots": { kind: "clothes", slot: "feet" },
  "viter-tunic-night": { kind: "clothes", slot: "body", tint: "#739bcb" },
  "viter-cape-rust": { kind: "clothes", slot: "hip", tint: "#ff563b" },
  "viter-trousers-ash": { kind: "clothes", slot: "legs", tint: "#8794aa" },
  "ronin-haori": { kind: "clothes", slot: "coat" },
  "ronin-haori-dusk": { kind: "clothes", slot: "coat", tint: "#997c80" },
  "ronin-cargo": { kind: "clothes", slot: "legs" },
  "ronin-cargo-ash": { kind: "clothes", slot: "legs", tint: "#667991" },
  "ronin-trainers": { kind: "clothes", slot: "feet" },
  "ronin-sling": { kind: "clothes", slot: "chest" },
  "ronin-rucksack": { kind: "clothes", slot: "back" },
  hood: { kind: "clothes", slot: "head" },
  "hood-ash": { kind: "clothes", slot: "head", tint: "#8fa3b8" },
  scarf: { kind: "clothes", slot: "neck" },
  "scarf-crimson": { kind: "clothes", slot: "neck", tint: "#ff4a38" },
  harness: { kind: "clothes", slot: "chest" },
  "harness-black": { kind: "clothes", slot: "chest", tint: "#5a6068" },
  tunic: { kind: "clothes", slot: "body" },
  "tunic-night": { kind: "clothes", slot: "body", tint: "#6f8dc4" },
  belt: { kind: "clothes", slot: "waist" },
  bracers: { kind: "clothes", slot: "hands" },
  "bracers-black": { kind: "clothes", slot: "hands", tint: "#5a6068" },
  drape: { kind: "clothes", slot: "hip" },
  "drape-rust": { kind: "clothes", slot: "hip", tint: "#ff7a45" },
  trousers: { kind: "clothes", slot: "legs" },
  "trousers-olive": { kind: "clothes", slot: "legs", tint: "#9db26a" },
  greaves: { kind: "clothes", slot: "shins" },
  "greaves-black": { kind: "clothes", slot: "shins", tint: "#5a6068" },
  medkit: { kind: "medicine", heal: 60, stack: 3 },
  bandage: { kind: "medicine", heal: 25, stack: 5 },
  yarrow: { kind: "herb", heal: 10, stack: 10 },
  hypericum: { kind: "herb", heal: 15, stack: 10 },
} as const satisfies Record<string, Item>;
export type ItemId = keyof typeof ITEMS;
export const itemOf = (id: ItemId): Item => ITEMS[id];
export const isItem = (id: unknown): id is ItemId => typeof id === "string" && Object.prototype.hasOwnProperty.call(ITEMS, id);
export const clothesIcon = (id: ItemId) => `/images/clothes/${id}.webp`;

/** Worn when a needed place is empty. */
export const BASE: Partial<Record<Slot, ItemId>> = { body: "tunic", hands: "bracers", legs: "trousers", shins: "greaves" };
export type Worn = Partial<Record<Slot, ItemId>>;
/** What the model has to show for the clothes that are worn. */
export function outfitOf(worn: Worn): FieldOutfit {
  const pieces: FieldPiece[] = [], tints: FieldOutfit["tints"] = {};
  for (const slot of SLOTS) {
    const id = worn[slot] ?? BASE[slot], item = id && itemOf(id);
    if (!item || item.kind !== "clothes") continue;
    pieces.push(...PIECES[slot]);
    if (item.tint) for (const piece of PIECES[slot]) tints[piece] = item.tint;
  }
  const equipment = (["Scarf", "Hood", "Harness", "Belt", "Bracers", "Greaves"] as const).filter(p => pieces.includes(p));
  return { equipment, drape: pieces.includes("Drape"), pack: true, tints };
}
