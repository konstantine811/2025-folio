import { BufferGeometry, Matrix4, Sphere, Uint16BufferAttribute, Vector3, type Material, type Object3D, type SkinnedMesh } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { TERRAIN_SHADOW_MASK } from "../landscape/shadow-layers";

type Part = SkinnedMesh<BufferGeometry, Material>;
const cache = new WeakMap<BufferGeometry, { full: BufferGeometry; reduced: BufferGeometry }>();

// For distant silhouettes, cluster vertices in 1 cm cells in model space.
// Keep each mechanical part and bone separate so moving fingers, elbows
// and knees cannot pull vertices from a neighbouring piece.
function distantIndices(parts: Part[]) {
  const indices: number[] = [];
  let offset = 0;
  for (const { geometry } of parts) {
    const { position, skinIndex } = geometry.attributes;
    const cells = new Map<number, number>();
    const vertices = new Uint32Array(position.count);
    for (let i = 0; i < position.count; i++) {
      const x = Math.round(position.getX(i) * 100);
      const y = Math.round(position.getY(i) * 100);
      const z = Math.round(position.getZ(i) * 100);
      // The mannequin fits inside 512 cells per axis and has 65 bones.
      const key = ((x * 512 + y) * 512 + z) * 128 + skinIndex.getX(i);
      let vertex = cells.get(key);
      if (vertex === undefined) {
        vertex = offset + i;
        cells.set(key, vertex);
      }
      vertices[i] = vertex;
    }
    const faces = geometry.index!.array;
    for (let i = 0; i < faces.length; i += 3) {
      const a = vertices[faces[i]], b = vertices[faces[i + 1]], c = vertices[faces[i + 2]];
      if (a !== b && a !== c && b !== c) indices.push(a, b, c);
    }
    offset += position.count;
  }
  return indices;
}

function bodyGeometry(parts: Part[]) {
  const key = parts[0].geometry;
  const existing = cache.get(key);
  if (existing) return existing;
  const full = mergeGeometries(parts.map(({ geometry }) => {
    // WebGPU may have widened some of the shared GLB's joint indices.
    // Use a consistent format without writing back to the player model.
    const view = new BufferGeometry();
    view.index = geometry.index;
    const { position, normal, skinIndex, skinWeight } = geometry.attributes;
    view.setAttribute("position", position);
    view.setAttribute("normal", normal);
    view.setAttribute("skinWeight", skinWeight);
    view.setAttribute("skinIndex", new Uint16BufferAttribute(skinIndex.array, 4));
    return view;
  }));
  const reduced = new BufferGeometry();
  // Both levels use the same GPU vertex buffers. Only the index list changes.
  for (const [name, attr] of Object.entries(full.attributes)) reduced.setAttribute(name, attr);
  reduced.setIndex(distantIndices(parts));
  const pair = { full, reduced };
  cache.set(key, pair);
  return pair;
}

/** Apply after installHubFingers on a clone of sample-hub-character.glb.
 * Its body parts have a common bind frame and joint order. The extended
 * skeleton also contains the finger joints appended by installHubFingers. */
export function prepareEnemyMesh(model: Object3D) {
  const meshes = model.getObjectsByProperty("isSkinnedMesh", true) as Part[];
  const shell = meshes.find(m => m.material.name === "outline");
  const parts = meshes.filter(m => m.material.name === "check.001");
  if (!shell || !parts.length) return () => {};
  const { full, reduced } = bodyGeometry(parts);
  const body = parts[0];
  body.geometry = full;
  for (const part of parts.slice(1)) part.removeFromParent();
  model.updateWorldMatrix(true, true);
  const near = meshes.filter(m => m.parent);
  for (const part of near) {
    part.skeleton = shell.skeleton;
    // Fit standing and fallen poses. The armature is in centimetres with
    // a different up axis, so convert from model to mesh space once.
    const toMesh = new Matrix4().copy(part.matrixWorld).invert().multiply(model.matrixWorld);
    part.boundingSphere = new Sphere(new Vector3(0, 0.6, 0), 1.5).applyMatrix4(toMesh);
    part.castShadow = false;
  }
  // Reuse the reduced animated body for sun shadows at both distances.
  // The inverted outline is purely cosmetic and never needs a shadow.
  const proxy = body.clone(false);
  proxy.name = "enemy-silhouette";
  proxy.geometry = reduced;
  proxy.castShadow = true;
  proxy.layers.mask = TERRAIN_SHADOW_MASK;
  // The reduced body also presses into snow and sand: one draw in the depth pass, not three.
  proxy.userData.snowDeformers = true;
  body.parent!.add(proxy);
  let detailed = true;
  return (distanceSq: number) => {
    // Separate switch distances prevent flicker when strafing.
    const close = distanceSq < (detailed ? 10 * 10 : 9 * 9);
    if (close === detailed) return;
    detailed = close;
    for (const part of near) part.visible = close;
    if (close) proxy.layers.disable(0);
    else proxy.layers.enable(0);
  };
}
