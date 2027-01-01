export function playLink(slots, active) {
  const without = Array.from(slots).filter(key => !active.has(key));
  const query = new URLSearchParams({demo: "viter", outfit: "traveller"});
  if (without.length) query.set("without", without.join(","));
  return "/three-level-kit?" + query;
}

// The base meshes fit the full outfit. Reset all keys when a layer changes.
function setFit(item, ...keys) {
  for (const [name, index] of Object.entries(item.morphTargetDictionary)) {
    item.morphTargetInfluences[index] = Number(keys.includes(name));
  }
}

export function fitOutfit(outfit, active) {
  // The garment and its lining share a single slot on their parent node.
  for (const garment of outfit.children) garment.visible = active.has(garment.userData.slot);

  const shirt = active.has("tunic"), pants = active.has("trousers"), cape = active.has("cape");
  const waist = shirt ? (pants ? null : "TunicOnly") : (pants ? "TrousersOnly" : "BodyOnly");
  const shoulders = shirt ? (cape ? null : "TunicOnly") : (cape ? "CapeOnly" : "BodyOnly");
  // The outer cloth and the bound edge must draw in by the same amount.
  const tension = !active.has("belt") ? "Unbelted" : shirt && pants ? null : "SingleLayer";
  for (const name of ["Tunic", "Trousers"]) {
    outfit.getObjectByName(name).traverse(part => {
      if (part.isMesh) setFit(part, tension);
    });
  }
  setFit(outfit.getObjectByName("UtilityBelt"), waist);
  setFit(outfit.getObjectByName("Mantle"), shirt ? null : "BodyOnly");
  setFit(outfit.getObjectByName("Cowl"), shoulders, active.has("pack") ? null : "Loose");
  setFit(outfit.getObjectByName("ShoulderStraps"), shoulders);

  // Removing the scarf changes the padding independently of the layers beneath it.
  setFit(outfit.getObjectByName("RadioPack"),
    cape ? (shirt ? null : "CapeOnly") : (shirt ? "WithoutCape" : "WithoutOuterwear"),
    active.has("scarf") ? null : "WithoutScarf");
}
