// node_modules/.bin/esbuild scripts/level-kit-inventory.test.mjs --bundle --platform=node --format=esm | node --input-type=module
// The pack and the clothes: what fits where, what stays on, what heals, and what a saved kit comes back as.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { apply, CAPACITY, consume, gather, move, readKit, startingKit, takeOff, useInventory, wear } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/inventory/inventory-store.ts";
import { ITEMS, NEEDED, outfitOf, SLOTS } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/inventory/items.ts";
import { useVitals } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/level-combat.ts";

const now = () => useInventory.getState(), find = id => now().pack.findIndex(s => s?.id === id);
const things = () => [...Object.values(now().worn), ...now().pack.flatMap(s => s ? Array(s.count).fill(s.id) : [])].sort().join();
const fresh = () => useInventory.setState(startingKit());

{ // Changing clothes loses nothing and puts the old piece where the new one lay.
  fresh();
  const all = things(), i = find("scarf-crimson");
  assert.equal(wear(i), "ok");
  assert.equal(now().worn.neck, "scarf-crimson");
  assert.equal(now().pack[i].id, "scarf");
  assert.equal(takeOff("neck", CAPACITY - 1), "ok");
  assert.equal(now().worn.neck, undefined);
  assert.equal(now().pack[CAPACITY - 1].id, "scarf-crimson");
  assert.equal(things(), all);
  // Dropped on another piece for the same place they change places.
  assert.equal(takeOff("head", find("hood-ash")), "ok");
  assert.equal(now().worn.head, "hood-ash");
  assert.equal(things(), all);
  assert.equal(wear(find("medkit")), "wrong");
}
{ // Without these there is a hole in the model: only changed for others.
  fresh();
  for (const slot of NEEDED) assert.equal(takeOff(slot), "needed", slot);
  assert.equal(wear(find("bracers-black")), "ok");
  assert.equal(now().worn.hands, "bracers-black");
  for (const slot of SLOTS) if (!NEEDED.includes(slot)) assert.equal(takeOff(slot), "ok", slot);
  const { equipment, drape } = outfitOf(now().worn);
  assert.deepEqual([...equipment], ["Bracers", "Greaves"]);
  assert.equal(drape, false);
}
{ // The pack is limited.
  fresh();
  assert.equal(gather("medkit", 500), 500 - 2 - now().pack.filter(s => s?.id === "medkit").length * 3 + 3);
  assert.equal(now().pack.every(Boolean), true);
  assert.equal(takeOff("head"), "full");
  assert.equal(gather("yarrow", 9), 3, "six more fit on the four");
}
{ // Medicine heals up to full and is not wasted.
  fresh();
  useVitals.setState({ hp: 100 });
  assert.equal(consume(find("medkit")), "healthy");
  useVitals.setState({ hp: 50 });
  assert.equal(apply(find("medkit")), "ok");
  assert.equal(useVitals.getState().hp, 100);
  assert.equal(find("medkit"), -1);
  useVitals.setState({ hp: 40 });
  assert.equal(apply(find("bandage")), "ok");
  assert.equal(useVitals.getState().hp, 65);
  assert.equal(now().pack[find("bandage")].count, 2);
}
{ // Moving: to a free place, onto the same, over another.
  fresh();
  const from = find("yarrow");
  move(from, CAPACITY - 1);
  assert.equal(now().pack[from], null);
  gather("yarrow", 9);
  const [a, b] = now().pack.flatMap((s, i) => s?.id === "yarrow" ? [i] : []);
  move(a, b);
  assert.equal(now().pack.reduce((n, s) => n + (s?.id === "yarrow" ? s.count : 0), 0), 13);
  assert.ok(now().pack.every(s => !s || s.count <= 10));
}
{ // Saved kits: whole, broken, unknown things, and one from before the forearms had to stay covered.
  fresh();
  const { worn, pack } = now();
  assert.deepEqual(readKit(JSON.stringify({ worn, pack })), { worn, pack });
  for (const text of [null, "", "{", "5", '{"worn":{}}']) assert.deepEqual(readKit(text), startingKit());
  const old = readKit(JSON.stringify({ worn: { head: "crown", neck: "hood" }, pack: [{ id: "bracers", count: 1 }, { id: "gold", count: 3 }, { id: "medkit", count: 99 }, { id: "bandage", count: -1 }] }));
  assert.deepEqual(old.worn, { body: "tunic", hands: "bracers", legs: "trousers", shins: "greaves" });
  assert.equal(old.pack.length, CAPACITY);
  assert.deepEqual(old.pack.filter(Boolean), [{ id: "medkit", count: 3 }]);
}
for (const lang of ["ua", "en"]) { // Everything has a name and a picture.
  const { inventory } = JSON.parse(readFileSync(`src/locales/${lang}/game.json`, "utf8"));
  for (const [id, item] of Object.entries(ITEMS)) {
    assert.ok(inventory.item[id], `${lang}: ${id}`);
    if (item.kind === "clothes") assert.ok(readFileSync(`public/images/clothes/${id}.webp`).length > 500, id);
  }
  for (const slot of SLOTS) assert.ok(inventory.slot[slot], `${lang}: ${slot}`);
}
console.log("inventory: ok");
