import { Box3, Triangle, Vector3 } from "three";

// Offline regression check. GLB seams often split vertices by UV or by colour,
// so comparing vertex indices alone misses faces occupying the same space.
const planeTolerance = 0.00003; // 30 µm, above float32 noise at the end of the hall
const edgeTolerance = 0.00001;
const edge = new Vector3();
const inward = new Vector3();

function separated(a, b) {
  // A shared edge or corner is valid. Both winding orders are supported.
  for (let i = 0; i < 3; i++) {
    const origin = a.points[i];
    edge.subVectors(a.points[(i + 1) % 3], origin);
    inward.crossVectors(a.normal, edge).normalize();
    const limit = inward.dot(origin) + edgeTolerance;
    if (b.points.every(p => inward.dot(p) <= limit)) return true;
  }
  return false;
}

export function findSurfaceOverlap(root) {
  const faces = [];
  root.updateMatrixWorld(true);
  root.traverse(mesh => {
    if (!mesh.isMesh) return;
    const { index, attributes: { position } } = mesh.geometry;
    const vertices = Array.from({ length: position.count }, (_, i) =>
      new Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld));
    const count = index ? index.count : position.count;
    for (let i = 0; i < count; i += 3) {
      const points = [0, 1, 2].map(k => vertices[index ? index.getX(i + k) : i + k]);
      const normal = Triangle.getNormal(...points, new Vector3());
      if (!normal.lengthSq()) continue;
      const box = new Box3().setFromPoints(points).expandByScalar(planeTolerance);
      faces.push({ name: mesh.name, triangle: i / 3, points, normal, box });
    }
  });

  // Sweep down the length of the ship. Test coplanarity and the six
  // separating axes only for pairs with intersecting bounds.
  faces.sort((a, b) => a.box.min.z - b.box.min.z);
  for (let i = 0; i < faces.length; i++) {
    const a = faces[i];
    const offset = a.normal.dot(a.points[0]);
    for (let j = i + 1; j < faces.length; j++) {
      const b = faces[j];
      if (b.box.min.z > a.box.max.z) break;
      if (!a.box.intersectsBox(b.box) || Math.abs(a.normal.dot(b.normal)) < .999999) continue;
      if (b.points.some(p => Math.abs(a.normal.dot(p) - offset) > planeTolerance)) continue;
      if (separated(a, b) || separated(b, a)) continue;
      return `${a.name} #${a.triangle} overlaps ${b.name} #${b.triangle} near ${a.points[0].toArray()}`;
    }
  }
  return null;
}
