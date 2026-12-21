import { BufferAttribute, BufferGeometry, SkinnedMesh, Vector3 } from "three";
import { LEVEL_SHADOW_MASK } from "../landscape/shadow-layers";

/** Bake each posed vertex once. Adjacent triangles in the same cell move
 * together. Give each triangle a single rigid weight so edges can split
 * without stretching skin between fragments. The GPU handles the flight. */
export function fracture(mesh: SkinnedMesh, cellAt: (center: Vector3, face: number) => number) {
  const { index, attributes, groups } = mesh.geometry;
  const count = index?.count ?? attributes.position.count;
  const posed = new Float32Array(attributes.position.count * 3);
  const v = new Vector3();
  for (let i = 0; i < attributes.position.count; i++) {
    mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).toArray(posed, i * 3);
  }

  const positions = new Float32Array(count * 3);
  const uv = attributes.uv && new Float32Array(count * 2);
  const joints = new Uint16Array(count * 4);
  const weights = new Float32Array(count * 4);
  const center = new Vector3();
  for (let i = 0; i < count; i += 3) {
    center.setScalar(0);
    for (let j = i; j < i + 3; j++) {
      const id = index ? index.getX(j) : j;
      v.fromArray(posed, id * 3).toArray(positions, j * 3);
      center.add(v);
      if (uv) {
        uv[j * 2] = attributes.uv.getX(id);
        uv[j * 2 + 1] = attributes.uv.getY(id);
      }
    }
    const joint = cellAt(center.multiplyScalar(1 / 3), i);
    for (let j = i; j < i + 3; j++) {
      joints[4 * j] = joint;
      weights[4 * j] = 1;
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("skinIndex", new BufferAttribute(joints, 4));
  geometry.setAttribute("skinWeight", new BufferAttribute(weights, 4));
  if (uv) geometry.setAttribute("uv", new BufferAttribute(uv, 2));
  for (const g of groups) geometry.addGroup(g.start, g.count, g.materialIndex);
  geometry.computeVertexNormals();
  const pieces = new SkinnedMesh(geometry, mesh.material);
  pieces.frustumCulled = false;
  pieces.castShadow = pieces.receiveShadow = true;
  pieces.layers.mask = LEVEL_SHADOW_MASK;
  return pieces;
}
