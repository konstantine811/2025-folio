import { type MeshStandardMaterial, type Object3D, type SkinnedMesh } from "three";
import { itemOf, type Worn } from "./items";

export const roninParts = { coat: "Haori", legs: "Cargo", feet: "Trainers", chest: "Sling", back: "Rucksack" } as const;
const covered = { coat: "Core", legs: "Thighs", feet: "Feet" } as const;

/** Only hide the panels under the item. The mechanical body, hands and
 * visor remain rigged, even when the last piece comes off. */
export function dressRonin(model: Object3D, worn: Worn) {
  const undo: (() => void)[] = [];
  // Ease the chest and waistband under the coat. The collar stays
  // continuous with the neck and the pockets below the hem stay full.
  for (const name of ["Collar", "Cargo"]) {
    const part = model.getObjectByName(name) as SkinnedMesh;
    const key = part.morphTargetDictionary?.UnderHaori;
    if (key !== undefined) part.morphTargetInfluences![key] = worn.coat ? 1 : 0;
  }
  for (const slot of Object.keys(roninParts) as (keyof typeof roninParts)[]) {
    const mesh = model.getObjectByName(roninParts[slot]) as SkinnedMesh;
    const id = worn[slot], item = id && itemOf(id);
    mesh.visible = !!id;
    if (slot === "coat" || slot === "legs" || slot === "feet") {
      model.getObjectByName(covered[slot])!.visible = !id;
    } else {
      // The straps and bag move inward when the thick coat comes off.
      const fit = mesh.morphTargetDictionary!.WithoutHaori;
      mesh.morphTargetInfluences![fit] = worn.coat ? 0 : 1;
    }
    if (item?.kind === "clothes" && item.tint) {
      const shared = mesh.material as MeshStandardMaterial;
      const dyed = shared.clone();
      dyed.color.set(item.tint);
      dyed.emissive.multiply(dyed.color);
      mesh.material = dyed;
      undo.push(() => { mesh.material = shared; dyed.dispose(); });
    }
  }
  return () => undo.forEach(release => release());
}
