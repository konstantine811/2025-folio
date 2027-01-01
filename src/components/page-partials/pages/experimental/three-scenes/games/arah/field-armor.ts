import { Color, type BufferGeometry, type Material, type Mesh, type MeshStandardMaterial, type Object3D, SkinnedMesh } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { HairCards } from "./hair-cards";
import { HoodWind } from "./hood-wind";

export const fieldModel = "/3d-models/arah/pilot.glb";
const layers = ["Tunic", "Sleeves", "Trousers", "Gloves", "Boots"] as const;
const equipment = ["Scarf", "Hood", "Harness", "Belt", "Bracers", "Greaves"] as const;

export type FieldPiece = (typeof layers)[number] | (typeof equipment)[number] | "Drape";
export type FieldOutfit = {
  equipment: readonly (typeof equipment)[number][];
  drape: boolean;
  /** the backpack; a holstered weapon is slung on it */
  pack?: boolean;
  /** Dyed cloth: a colour over that of the piece. */
  tints?: Partial<Record<FieldPiece, string>>;
};

/** A copy of the piece in another colour. The wear painted into its vertices stays. */
export function dyed(geometry: BufferGeometry, tint: string) {
  const copy = geometry.clone(), { color } = copy.attributes, dye = new Color(tint);
  for (let i = 0; i < color.count; i++) color.setXYZ(i, color.getX(i) * dye.r, color.getY(i) * dye.g, color.getZ(i) * dye.b);
  return copy;
}

export const desertOutfit: FieldOutfit = { equipment, drape: true, pack: true };
export type FieldSuit = SkinnedMesh & { hood?: HoodWind; hair?: HairCards };

// The GLB stores editable pieces. Only the fitted combination goes to the
// renderer. All parts share bind space and bone order.
export function dressPilot(model: Object3D, outfit: FieldOutfit) {
  const items = [...layers, ...equipment].map(name => model.getObjectByName(name) as SkinnedMesh);
  const equipped = new Set<string>([...layers, ...outfit.equipment]);
  const body = items[0];
  // Most pieces share the field kit maps. A piece fitted from a separate model
  // brings its own; those go last, one draw group per material.
  const materials = [...new Set(items.filter(m => equipped.has(m.name)).map(m => m.material as Material))];
  const worn = materials.flatMap(material => items.filter(m => equipped.has(m.name) && m.material === material));
  const parts = worn.map(m => {
    const tint = outfit.tints?.[m.name as FieldPiece];
    return tint ? dyed(m.geometry, tint) : m.geometry;
  });
  const geometry = mergeGeometries(parts);
  parts.forEach((part, i) => { if (part !== worn[i].geometry) part.dispose(); });
  if (materials.length > 1) {
    let start = 0;
    materials.forEach((material, i) => {
      const count = worn.reduce((n, m) => n + (m.material === material ? m.geometry.index!.count : 0), 0);
      geometry.addGroup(start, count, i);
      start += count;
    });
  }
  const suit: FieldSuit = new SkinnedMesh(geometry, materials.length > 1 ? materials : materials[0]);
  suit.name = "ArahOutfit";
  suit.bind(body.skeleton, body.bindMatrix);
  const hair = model.getObjectByName("FacialHair") as Mesh<BufferGeometry, MeshStandardMaterial> | undefined;
  if (hair) suit.hair = new HairCards(hair);
  const hood = worn.findIndex(part => part.name === "Hood");
  if (hood >= 0) {
    const start = worn.slice(0, hood).reduce((n, part) => n + part.geometry.attributes.position.count, 0);
    suit.hood = new HoodWind(worn[hood], geometry, start);
  }
  suit.frustumCulled = false;
  suit.castShadow = suit.receiveShadow = true;
  suit.userData.camExcludeCollision = true;
  const sources = [...items, model.getObjectByName("Drape")!];
  for (const source of sources) source.visible = false;
  model.add(suit);
  return () => {
    suit.hair?.dispose();
    suit.removeFromParent();
    geometry.dispose();
    for (const source of sources) source.visible = true;
  };
}
