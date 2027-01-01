import { BASE, isItem, itemOf, NEEDED, VITER_SLOTS, wardrobeSlots, type ItemId, type Wardrobe, type Worn } from "./items";

/** Places in the pack. A place holds one piece of clothing or a stack of the same supplies. */
export const CAPACITY = 20;
export type Stack = { id: ItemId; count: number };
export type Pack = (Stack | null)[];
export type Kit = { worn: Worn; pack: Pack };

export const inventoryKey = (wardrobe: Wardrobe) => wardrobe === "field" ? "level-kit-inventory" : "level-kit-inventory:" + wardrobe;
export function fits(id: ItemId, wardrobe: Wardrobe) {
  if (itemOf(id).kind !== "clothes") return true;
  const owner = id.startsWith("viter-") ? "viter" : id.startsWith("ronin-") ? "ronin" : "field";
  return owner === wardrobe;
}
const filled = (stacks: Stack[]): Pack => Array.from({ length: CAPACITY }, (_, i) => stacks[i] ?? null);
const shared = { head: "viter-headset", back: "viter-pack", feet: "viter-boots" } as const;
const scout = { body: "viter-vest", hands: "viter-cuffs", waist: "viter-field-belt", legs: "viter-field-legs" } as const;
const traveller = { neck: "viter-scarf", body: "viter-tunic", hands: "viter-gloves", waist: "viter-belt", hip: "viter-cape", legs: "viter-trousers" } as const;
export const viterOutfits: Record<"scout" | "traveller", Worn> = {
  scout: { ...shared, ...scout }, traveller: { ...shared, ...traveller },
};
export const wearingViterOutfit = (worn: Worn, outfit: keyof typeof viterOutfits) =>
  VITER_SLOTS.every(slot => worn[slot] === viterOutfits[outfit][slot]);

export const startingKit = (wardrobe: Wardrobe = "field"): Kit => wardrobe === "viter" ? {
  worn: { ...viterOutfits.traveller },
  pack: filled([
    ...Object.values(scout).map(id => ({ id, count: 1 })),
    { id: "viter-tunic-night", count: 1 }, { id: "viter-cape-rust", count: 1 }, { id: "viter-trousers-ash", count: 1 },
    { id: "medkit", count: 1 }, { id: "bandage", count: 3 }, { id: "yarrow", count: 4 }, { id: "hypericum", count: 2 },
  ]),
} : wardrobe === "ronin" ? {
  worn: { coat: "ronin-haori", legs: "ronin-cargo", feet: "ronin-trainers", chest: "ronin-sling", back: "ronin-rucksack" },
  pack: filled([
    { id: "ronin-haori-dusk", count: 1 }, { id: "ronin-cargo-ash", count: 1 },
    { id: "medkit", count: 1 }, { id: "bandage", count: 3 }, { id: "yarrow", count: 4 }, { id: "hypericum", count: 2 },
  ]),
} : {
  worn: { head: "hood", neck: "scarf", chest: "harness", body: "tunic", waist: "belt", hands: "bracers", hip: "drape", legs: "trousers", shins: "greaves" },
  pack: filled([
    { id: "medkit", count: 1 }, { id: "bandage", count: 3 }, { id: "yarrow", count: 4 }, { id: "hypericum", count: 2 },
    ...(["hood-ash", "scarf-crimson", "harness-black", "tunic-night", "drape-rust", "trousers-olive", "bracers-black", "greaves-black"] as const).map(id => ({ id, count: 1 })),
  ]),
};

/** Swap in place first, so even an initially full pack can supply an outfit. */
export function changeViterOutfit(kit: Kit, outfit: keyof typeof viterOutfits, without: string[] = []): Kit | "wrong" | "full" {
  const worn = { ...viterOutfits[outfit] };
  for (const name of without) {
    const slot = VITER_SLOTS.find(slot => worn[slot] === "viter-" + name);
    if (!slot) return "wrong";
    delete worn[slot];
  }
  const pack = [...kit.pack];
  for (const slot of VITER_SLOTS) {
    const id = worn[slot], old = kit.worn[slot];
    if (!id || id === old) continue;
    const index = pack.findIndex(s => s?.id === id);
    if (index < 0) return "wrong";
    pack[index] = old ? { id: old, count: 1 } : null;
  }
  for (const slot of VITER_SLOTS) {
    const id = kit.worn[slot];
    if (worn[slot] || !id) continue;
    const free = pack.indexOf(null);
    if (free < 0) return "full";
    pack[free] = { id, count: 1 };
  }
  return { worn, pack };
}

// Older kits may predate either set. Only add missing pieces to free places.
function updateViterKit(kit: Kit): Kit {
  const { pack, worn } = kit;
  for (const id of [...Object.values(viterOutfits.traveller), ...Object.values(scout)]) {
    if (Object.values(worn).includes(id) || pack.some(s => s?.id === id)) continue;
    const free = pack.indexOf(null);
    if (free < 0) return kit;
    pack[free] = { id, count: 1 };
  }
  return kit;
}

/** A saved kit, without anything this version does not know. */
export function readKit(text: string | null, wardrobe: Wardrobe = "field"): Kit {
  try {
    const saved = JSON.parse(text ?? "") as Partial<Kit>;
    if (!saved.worn || !Array.isArray(saved.pack)) return startingKit(wardrobe);
    const worn: Worn = {};
    for (const slot of wardrobeSlots[wardrobe]) {
      const id = saved.worn[slot];
      if (!isItem(id) || !fits(id, wardrobe)) continue;
      const item = itemOf(id);
      if (item.kind === "clothes" && item.slot === slot) worn[slot] = id;
    }
    const pack = Array.from({ length: CAPACITY }, (_, i): Stack | null => {
      const stack = saved.pack![i];
      return stack && isItem(stack.id) && fits(stack.id, wardrobe) && Number.isInteger(stack.count) && stack.count > 0 ? { id: stack.id, count: Math.min(stack.count, room(stack.id)) } : null;
    });
    // Taken off when that was still possible: back on from the pack.
    if (wardrobe === "field") for (const slot of NEEDED) {
      if (worn[slot]) continue;
      const i = pack.findIndex(stack => { const item = stack && itemOf(stack.id); return item?.kind === "clothes" && item.slot === slot; });
      worn[slot] = i < 0 ? BASE[slot] : pack[i]!.id;
      if (i >= 0) pack[i] = null;
    }
    return wardrobe === "viter" ? updateViterKit({ worn, pack }) : { worn, pack };
  } catch {
    return startingKit(wardrobe);
  }
}

/** How many of a thing go in one place. */
export function room(id: ItemId) {
  const item = itemOf(id);
  return item.kind === "clothes" ? 1 : item.stack;
}

/** Apply a fitting to the latest inventory without loading the game or touching its level. */
export function saveViterFitting(without: string[]) {
  const key = inventoryKey("viter");
  const kit = readKit(localStorage.getItem(key), "viter");
  const changed = changeViterOutfit(kit, "traveller", without);
  if (typeof changed === "string") return changed;
  localStorage.setItem(key, JSON.stringify(changed));
  return "ok";
}
