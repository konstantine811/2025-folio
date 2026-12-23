import { BufferAttribute, BufferGeometry, Color, Mesh, MeshStandardMaterial, type Group } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RIFLE_POINTS } from "./rifle-config";

// In rifle.glb the curved shell, base plate and ribs are one consecutive
// block of 2,268 triangles with their own vertices. Preserve UVs and normals
// on both parts and never mutate the GLTF shared by Play and the editor.
const cache = new WeakMap<BufferGeometry, { receiver: BufferGeometry; magazine: BufferGeometry }>();
function separate(source: BufferGeometry) {
  const cached = cache.get(source);
  if (cached) return cached;
  const index = source.index?.array;
  if (!index || index.length !== 48840 || source.attributes.position.count !== 16601) return;
  const first = 12426, end = 19230;
  const vertices = index.slice(first, end);
  const lo = Math.min(...vertices), hi = Math.max(...vertices) + 1;
  const receiver = new BufferGeometry();
  const magazine = new BufferGeometry();
  for (const [name, attr] of Object.entries(source.attributes)) {
    receiver.setAttribute(name, attr);
    const values = attr.array.slice(lo * attr.itemSize, hi * attr.itemSize);
    magazine.setAttribute(name, new BufferAttribute(values, attr.itemSize, attr.normalized));
  }
  receiver.setIndex([...index.slice(0, first), ...index.slice(end)]);
  magazine.setIndex(new BufferAttribute(vertices.map(i => i - lo), 1));
  const p = RIFLE_POINTS.magazine;
  magazine.translate(-p.x, -p.y, -p.z);
  const result = { receiver, magazine };
  cache.set(source, result);
  return result;
}

// The spare magazines ride in a canvas pouch that hangs from the belt on two
// webbing hangers, the way pouches hang on load-bearing belt kit: the pouch below
// the belt, the magazines pointing down. Merge the cloth, webbing and trim of each moving part.
/** The pouch hangs this far below the point where the hand takes the spare (rifle metres). */
const HANG = 0.07;
const CANVAS = 0x6a6248, SHADE = 0x4f4936, WEBBING = 0x3b3729, METAL = 0x77756c;
function makePocket() {
  function panel(width: number, height: number, depth: number, y: number, hex: number, x = 0, z = 0.023) {
    const part = new RoundedBoxGeometry(width, height, depth, 2, 0.006);
    part.translate(x, y, z);
    const colors = new Float32Array(part.attributes.position.count * 3);
    const color = new Color(hex);
    for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
    return part.setAttribute("color", new BufferAttribute(colors, 3));
  }
  const hanger = (z: number) => [
    panel(0.03, 0.2, 0.006, 0.07, WEBBING, -0.012, z),
    panel(0.012, 0.012, 0.01, -0.02, METAL, -0.012, z),
    panel(0.012, 0.012, 0.01, 0.15, METAL, -0.012, z),
  ];
  const geometry = mergeGeometries([
    // the cell against the hip, the outer cell, their bindings and the dark mouth
    panel(0.04, 0.15, 0.1, -0.05, SHADE, -0.036),
    panel(0.054, 0.125, 0.126, -0.062, CANVAS),
    panel(0.058, 0.014, 0.13, -0.12, WEBBING),
    panel(0.058, 0.01, 0.13, -0.004, WEBBING),
    panel(0.043, 0.004, 0.116, 0.002, 0x08090c),
    // two hangers up to the belt and the keeper that wraps it
    ...hanger(0.023 + 0.068), ...hanger(0.023 - 0.068),
    panel(0.012, 0.05, 0.142, 0.145, WEBBING, -0.03),
  ]).translate(0, -HANG, 0);
  const pocket = new Mesh(geometry, new MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }));
  pocket.name = "AK-pocket";
  // The flap over the upper half of the magazines, its strap and wooden toggle.
  const cover = new Mesh(mergeGeometries([
    panel(0.05, 0.15, 0.112, 0.075, CANVAS, 0, 0.017),
    panel(0.054, 0.012, 0.116, 0.146, WEBBING, 0, 0.017),
    panel(0.006, 0.16, 0.03, 0.075, WEBBING, 0.027, 0.017),
    panel(0.01, 0.014, 0.04, 0.012, 0x4a3a28, 0.032, 0.017),
  ]), pocket.material);
  cover.name = "AK-cover";
  cover.position.y = -0.033 - HANG;
  cover.rotation.x = -0.24;
  return { pocket, cover };
}

let pocketTemplate: ReturnType<typeof makePocket> | undefined;

export function createRifleModel(source: Group) {
  const model = source.clone(true);
  const gun = model.getObjectByName("AK47");
  if (!(gun instanceof Mesh)) return { model };
  const parts = separate(gun.geometry);
  if (!parts) return { model };
  gun.geometry = parts.receiver;
  const magazine = new Mesh(parts.magazine, gun.material);
  magazine.name = "AK-magazine";
  magazine.position.copy(RIFLE_POINTS.magazine);
  pocketTemplate ??= makePocket();
  const pocket = pocketTemplate.pocket.clone(), cover = pocketTemplate.cover.clone();
  const spare = magazine.clone();
  spare.name = "AK-reserve";
  spare.position.set(0, 0, 0);
  pocket.add(cover, spare);
  gun.add(magazine, pocket);
  return { model, kit: { magazine, pocket, cover, spare } };
}

export type MagazineKit = NonNullable<ReturnType<typeof createRifleModel>["kit"]>;
