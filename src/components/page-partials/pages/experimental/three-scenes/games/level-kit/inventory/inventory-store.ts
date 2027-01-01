import { create } from "zustand";
import { MAX_HP, useVitals } from "../enemies/level-combat";
import { itemOf, NEEDED, type ItemId, type Slot, type Wardrobe, type Worn } from "./items";
import { CAPACITY, changeViterOutfit, fits, inventoryKey, readKit, room, startingKit, type Kit, type Stack, type viterOutfits } from "./inventory-kit";

export { CAPACITY, readKit, room, startingKit, viterOutfits, wearingViterOutfit, type Pack, type Stack } from "./inventory-kit";

type Result = "ok" | "full" | "needed" | "healthy" | "wrong";
function load(wardrobe: Wardrobe) {
  try { return readKit(localStorage.getItem(inventoryKey(wardrobe)), wardrobe); } catch { return startingKit(wardrobe); }
}
export const useInventory = create<Kit & { open: boolean; wardrobe: Wardrobe }>(() => ({ ...load("field"), open: false, wardrobe: "field" }));
/** The pose editor can preview a different hero without changing Play's active inventory. */
export function wardrobeOf(wardrobe: Wardrobe): Kit {
  const active = useInventory.getState();
  return active.wardrobe === wardrobe ? active : load(wardrobe);
}
/** Switching heroes must not fill empty slots from another character's save. */
export function selectWardrobe(wardrobe: Wardrobe) {
  if (useInventory.getState().wardrobe !== wardrobe) useInventory.setState({ wardrobe, ...load(wardrobe) });
}

// A fitting opened in another tab may change the clothes during Play.
// Read the latest save and don't write it back over a newer change.
let receiving = false;
export function followViterFitting() {
  const receive = (event: StorageEvent) => {
    if (event.key !== inventoryKey("viter") || !event.newValue || useInventory.getState().wardrobe !== "viter") return;
    receiving = true;
    try { useInventory.setState(load("viter")); } finally { receiving = false; }
  };
  window.addEventListener("storage", receive);
  return () => window.removeEventListener("storage", receive);
}
useInventory.subscribe((now, before) => {
  if (receiving || now.wardrobe !== before.wardrobe || (now.worn === before.worn && now.pack === before.pack)) return;
  try { localStorage.setItem(inventoryKey(now.wardrobe), JSON.stringify({ worn: now.worn, pack: now.pack })); } catch { /* Private mode: the kit lasts for this visit. */ }
});

const at = (index: number) => useInventory.getState().pack[index] ?? null;
export function wearViterOutfit(outfit: keyof typeof viterOutfits, without: string[] = []): Result {
  const kit = useInventory.getState();
  if (kit.wardrobe !== "viter") return "wrong";
  const changed = changeViterOutfit(kit, outfit, without);
  if (typeof changed === "string") return changed;
  useInventory.setState(changed);
  return "ok";
}

/** Only an explicit handoff from the fitting room replaces the player's saved outfit. */
export function applyViterFitting(params: URLSearchParams) {
  if (params.get("demo") !== "viter" || params.get("outfit") !== "traveller") return;
  selectWardrobe("viter");
  const omitted = params.get("without");
  return wearViterOutfit("traveller", omitted ? omitted.split(",") : []);
}

function put(changes: [number, Stack | null][], worn?: Worn) {
  const pack = [...useInventory.getState().pack];
  for (const [index, stack] of changes) pack[index] = stack;
  useInventory.setState(worn ? { pack, worn } : { pack });
}

/** Onto the body. What was worn there takes its place in the pack. */
export function wear(index: number): Result {
  const stack = at(index), item = stack && itemOf(stack.id);
  if (!stack || !item || item.kind !== "clothes") return "wrong";
  const { worn } = useInventory.getState(), old = worn[item.slot];
  put([[index, old ? { id: old, count: 1 } : null]], { ...worn, [item.slot]: stack.id });
  return "ok";
}

/** Off the body and into the pack: to `index`, or to the first free place. */
export function takeOff(slot: Slot, index?: number): Result {
  const { worn, pack } = useInventory.getState(), id = worn[slot];
  if (!id) return "wrong";
  // Onto something that fits the same place: the two change places.
  const there = index === undefined ? null : pack[index], other = there && itemOf(there.id);
  if (other?.kind === "clothes" && other.slot === slot) return wear(index!);
  if (useInventory.getState().wardrobe === "field" && NEEDED.includes(slot)) return "needed";
  const free = index !== undefined && !there ? index : pack.indexOf(null);
  if (free < 0) return "full";
  const rest = { ...worn };
  delete rest[slot];
  put([[free, { id, count: 1 }]], rest);
  return "ok";
}

/** Within the pack: to a free place, onto a stack of the same, or the two change places. */
export function move(from: number, to: number) {
  const a = at(from), b = at(to);
  if (!a || from === to) return;
  if (b?.id !== a.id) return put([[from, b], [to, a]]);
  const moved = Math.min(a.count, room(a.id) - b.count);
  if (moved > 0) put([[to, { id: b.id, count: b.count + moved }], [from, a.count > moved ? { id: a.id, count: a.count - moved } : null]]);
}

/** Medicine and herbs. Nothing is wasted on a healthy body. */
export function consume(index: number): Result {
  const stack = at(index), item = stack && itemOf(stack.id), { hp } = useVitals.getState();
  if (!stack || !item || item.kind === "clothes" || hp <= 0) return "wrong";
  if (hp >= MAX_HP) return "healthy";
  useVitals.setState({ hp: Math.min(MAX_HP, hp + item.heal) });
  put([[index, stack.count > 1 ? { id: stack.id, count: stack.count - 1 } : null]]);
  return "ok";
}

/** What the thing is for: put on or used. */
export const apply = (index: number): Result => itemOf(at(index)?.id ?? "hood").kind === "clothes" ? wear(index) : consume(index);

/** Something found. Returns how many did not fit. */
export function gather(id: ItemId, count = 1) {
  if (!fits(id, useInventory.getState().wardrobe)) return count;
  const pack = [...useInventory.getState().pack], most = room(id);
  for (const same of [true, false]) for (let i = 0; i < CAPACITY && count > 0; i++) {
    const stack = pack[i];
    if (same ? stack?.id !== id : stack) continue;
    const added = Math.min(count, most - (stack?.count ?? 0));
    if (added <= 0) continue;
    pack[i] = { id, count: (stack?.count ?? 0) + added };
    count -= added;
  }
  useInventory.setState({ pack });
  return count;
}
