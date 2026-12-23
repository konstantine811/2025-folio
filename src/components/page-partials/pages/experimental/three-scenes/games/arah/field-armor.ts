import { type BufferGeometry, type Mesh, type MeshStandardMaterial, type Object3D, SkinnedMesh } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { HairCards } from "./hair-cards";
import { HoodWind } from "./hood-wind";

export const fieldModel = "/3d-models/arah/pilot.glb";
const layers = ["Tunic", "Sleeves", "Trousers", "Gloves", "Boots"] as const;
const equipment = ["Scarf", "Hood", "Harness", "Belt", "Bracers", "Greaves"] as const;

export type FieldOutfit = {
  equipment: readonly (typeof equipment)[number][];
  drape: boolean;
};

export const desertOutfit: FieldOutfit = { equipment, drape: true };
export type FieldSuit = SkinnedMesh & { hood?: HoodWind; hair?: HairCards };

// The GLB stores editable pieces. Only the fitted combination goes to the
// renderer. All parts share bind space, bone order and one PBR material.
export function dressPilot(model: Object3D, outfit: FieldOutfit) {
  const items = [...layers, ...equipment].map(name => model.getObjectByName(name) as SkinnedMesh);
  const equipped = new Set<string>([...layers, ...outfit.equipment]);
  const worn = items.filter(m => equipped.has(m.name));
  const geometry = mergeGeometries(worn.map(m => m.geometry));
  const body = items[0];
  const suit: FieldSuit = new SkinnedMesh(geometry, body.material);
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
