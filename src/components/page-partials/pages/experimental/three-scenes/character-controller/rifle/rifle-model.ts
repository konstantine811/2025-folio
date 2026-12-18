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

// Merge the webbing and trim on each moving part of the fabric sleeve.
function makePocket() {
  function panel(width: number, height: number, depth: number, y: number, hex: number, x = 0, z = 0.023) {
    const part = new RoundedBoxGeometry(width, height, depth, 2, 0.006);
    part.translate(x, y, z);
    const colors = new Float32Array(part.attributes.position.count * 3);
    const color = new Color(hex);
    for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
    return part.setAttribute("color", new BufferAttribute(colors, 3));
  }
  const geometry = mergeGeometries([
    panel(0.04, 0.094, 0.083, -0.059, 0x212228, -0.034),
    panel(0.052, 0.084, 0.124, -0.075, 0x343940),
    panel(0.058, 0.012, 0.13, -0.034, 0x22252c),
    panel(0.043, 0.004, 0.116, -0.028, 0x08090c),
    panel(0.057, 0.016, 0.128, -0.064, 0x22252c),
    panel(0.057, 0.016, 0.128, -0.097, 0x22252c),
  ]);
  const pocket = new Mesh(geometry, new MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }));
  pocket.name = "AK-pocket";
  const cover = new Mesh(mergeGeometries([
    panel(0.046, 0.145, 0.11, 0.072, 0x343940, 0, 0.017),
    panel(0.051, 0.014, 0.114, 0.133, 0x22252c, 0, 0.017),
    panel(0.008, 0.133, 0.03, 0.076, 0x212228, 0.023, 0.017),
    panel(0.005, 0.011, 0.011, 0.029, 0x696967, 0.028, 0.017),
  ]), pocket.material);
  cover.name = "AK-cover";
  cover.position.y = -0.033;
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
