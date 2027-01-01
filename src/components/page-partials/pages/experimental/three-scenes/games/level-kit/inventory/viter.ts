import type { Material, MeshStandardMaterial, Object3D, SkinnedMesh } from "three";
import { itemOf, VITER_SLOTS, type ItemId, type Worn } from "./items";

// The two glove styles share the fitted palms. Each has its own wrist mesh.
export const viterParts = {
  "viter-headset": "Headset", "viter-scarf": "Scarf", "viter-pack": "Pack", "viter-boots": "Boots",
  "viter-vest": "Vest", "viter-field-legs": "FieldLegs", "viter-field-belt": "FieldBelt", "viter-cuffs": "Cuffs",
  "viter-tunic": "Tunic", "viter-trousers": "Trousers", "viter-belt": "Belt", "viter-gloves": "Guards",
  "viter-cape": "Mantle", "viter-tunic-night": "Tunic", "viter-trousers-ash": "Trousers", "viter-cape-rust": "Mantle",
} as const satisfies Record<Extract<ItemId, `viter-${string}`>, string>;
const layers = new Set(Object.values(viterParts));

/** The cached scene and its materials are shared with the pose editor. */
export function dressViter(model: Object3D, worn: Worn, paint?: Material) {
  const restore: (() => void)[] = [];
  const active = new Map<string, ItemId>();
  for (const slot of VITER_SLOTS) {
    const id = worn[slot];
    if (id && id in viterParts) active.set(viterParts[id as keyof typeof viterParts], id);
  }
  const vest = active.has("Vest"), shirt = active.has("Tunic");
  const cape = active.has("Mantle"), pants = active.has("Trousers");
  const covered: Record<string, boolean> = {
    Torso: vest, Arms: vest, UpperArms: vest || shirt, Suit: !vest, Palms: !!worn.hands,
    BareLegs: !!worn.legs, Feet: !!worn.feet, Keepers: !worn.back, ShoulderStraps: !worn.back,
  };

  const materials = new Map<Material, Material>();
  function show(mesh: SkinnedMesh, visible: boolean, tint?: string) {
    const before = mesh.visible, original = mesh.material as MeshStandardMaterial;
    mesh.visible = visible;
    if (visible && (paint || tint)) {
      // Share one shader per atlas unless this particular garment is dyed.
      let material = !tint && materials.get(original);
      if (!material) {
        const copy = (paint ?? original).clone() as MeshStandardMaterial;
        copy.map = original.map;
        copy.vertexColors = original.vertexColors;
        copy.side = original.side;
        if (tint) copy.color.set(tint);
        else materials.set(original, copy);
        material = copy;
        restore.push(() => copy.dispose());
      }
      mesh.material = material;
    }
    restore.push(() => { mesh.material = original; mesh.visible = before; });
  }
  const piece = (name: string) => model.getObjectByName(name) as SkinnedMesh;
  for (const name of ["Viter", "Hair", "Hands", ...Object.keys(covered)]) show(piece(name), !covered[name]);
  for (const name of layers) {
    const id = active.get(name), item = id && itemOf(id);
    const visible = !!id || (name === "Guards" && active.has("Cuffs"));
    show(piece(name), visible, item?.kind === "clothes" ? item.tint : undefined);
    const lining = piece(name + "Lining");
    if (lining) show(lining, visible);
  }

  function fit(name: string, ...keys: (string | null)[]) {
    const mesh = piece(name), weights = mesh.morphTargetInfluences!;
    const previous = weights.slice();
    for (const [key, i] of Object.entries(mesh.morphTargetDictionary!)) weights[i] = Number(keys.includes(key));
    restore.push(() => previous.forEach((w, i) => { weights[i] = w; }));
  }
  // Release both sides of the hems when the player unbuckles the belt.
  const tension = !worn.waist ? "Unbelted" : shirt && pants ? null : "SingleLayer";
  for (const name of ["Tunic", "Trousers"]) {
    fit(name, tension);
    fit(name + "Lining", tension);
  }
  fit("Vest", vest && worn.hands ? "Tucked" : null);
  const field = active.has("FieldLegs");
  fit("FieldLegs", field && active.has("Belt") ? "Cinched" : null);
  fit("Belt", field || (shirt && pants) ? null : shirt ? "TunicOnly" : pants ? "TrousersOnly" : "BodyOnly");
  // The cloak rests on the back. Its thickness determines where the
  // scarf, shoulder straps and pack sit, even when the scarf is off.
  const shoulders = vest ? (cape ? "Vest" : "VestOnly")
    : shirt ? (cape ? null : "TunicOnly") : (cape ? "CapeOnly" : "BodyOnly");
  fit("Mantle", worn.body ? null : "BodyOnly");
  fit("Scarf", shoulders, worn.back ? null : "Loose");
  // Without sleeves the loose folds stop at the deltoids as the arms lower.
  if (!worn.body && !worn.back) {
    const scarf = piece("Scarf");
    scarf.morphTargetInfluences![scarf.morphTargetDictionary!.Loose] = .22;
  }
  fit("ShoulderStraps", shoulders);
  const back = cape ? (worn.body ? null : "CapeOnly") : (worn.body ? "WithoutCape" : "WithoutOuterwear");
  fit("Pack", back, worn.neck ? null : "WithoutScarf");
  fit("Keepers", back);
  return () => restore.forEach(reset => reset());
}

