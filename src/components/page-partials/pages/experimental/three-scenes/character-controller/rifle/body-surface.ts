import { Matrix4, Ray, Sphere, Vector3, type BufferGeometry, type Object3D, type SkinnedMesh } from "three";

/**
 * Where a round meets the visible body. The hit capsule is wider than the
 * limbs, so blood and wounds placed on it would hang in the air.
 *
 * The mannequin is built from rigid parts: every skinned part follows one
 * bone. Each part is kept once, in its bone's space (shared by all clones),
 * and a ray is tested against the parts it passes, nearest first.
 */

type Part = { bone: number; positions: Float32Array; index: ArrayLike<number>; sphere: Sphere };
const parts = new WeakMap<BufferGeometry, Part>();

function partOf(mesh: SkinnedMesh): Part | null {
  const geometry = mesh.geometry;
  const cached = parts.get(geometry);
  if (cached) return cached;
  const position = geometry.attributes.position;
  const joints = geometry.attributes.skinIndex;
  const weights = geometry.attributes.skinWeight;
  if (!position || !joints || !weights) return null;
  // the bone that carries the part
  const total = new Map<number, number>();
  for (let i = 0; i < joints.count; i++) {
    for (let k = 0; k < 4; k++) {
      const w = weights.getComponent(i, k);
      if (w > 0) total.set(joints.getComponent(i, k), (total.get(joints.getComponent(i, k)) ?? 0) + w);
    }
  }
  let bone = -1, best = 0;
  for (const [j, w] of total) if (w > best) { best = w; bone = j; }
  const inverse = mesh.skeleton.boneInverses[bone];
  if (!inverse) return null;
  // vertex → bind space → bone space; world = bone.matrixWorld · local
  const toBone = new Matrix4().multiplyMatrices(inverse, mesh.bindMatrix);
  const positions = new Float32Array(position.count * 3);
  const v = new Vector3();
  for (let i = 0; i < position.count; i++) v.fromBufferAttribute(position, i).applyMatrix4(toBone).toArray(positions, i * 3);
  const index = geometry.index?.array ?? Array.from({ length: position.count }, (_, i) => i);
  const sphere = new Sphere().setFromPoints(Array.from({ length: position.count }, (_, i) => new Vector3().fromArray(positions, i * 3)));
  const part = { bone, positions, index, sphere };
  parts.set(geometry, part);
  return part;
}

export type BodyHit = { point: Vector3; normal: Vector3; bone: Object3D };

const local = new Ray();
const world = new Ray();
const inverse = new Matrix4();
const center = new Vector3();
const a = new Vector3(), b = new Vector3(), c = new Vector3();
const found = new Vector3();
const edge = new Vector3();

export class BodySurface {
  private readonly parts: { part: Part; bone: Object3D }[] = [];

  constructor(model: Object3D) {
    model.updateMatrixWorld(true);
    model.traverse((node) => {
      const mesh = node as SkinnedMesh;
      // the black inverted-hull outlines sit just outside the real surface
      if (!mesh.isSkinnedMesh || !mesh.visible || /outline/i.test(mesh.name)) return;
      const part = partOf(mesh);
      const bone = part && mesh.skeleton.bones[part.bone];
      if (part && bone) this.parts.push({ part, bone });
    });
  }

  /** The first point of the body along a ray through `through` (the capsule
   * hit), or the nearest part's surface when the round only grazed the capsule. */
  locate(through: Vector3, dir: Vector3): BodyHit | null {
    world.origin.copy(through).addScaledVector(dir, -0.8);
    world.direction.copy(dir).normalize();
    const candidates: { entry: number; part: Part; bone: Object3D; radius: number; miss: number }[] = [];
    for (const { part, bone } of this.parts) {
      center.copy(part.sphere.center).applyMatrix4(bone.matrixWorld);
      const radius = part.sphere.radius * bone.matrixWorld.getMaxScaleOnAxis();
      const along = center.clone().sub(world.origin).dot(world.direction);
      const miss = world.distanceToPoint(center);
      if (along < 0 || along > 2.4) continue;
      const entry = miss < radius ? along - Math.sqrt(radius * radius - miss * miss) : Infinity;
      candidates.push({ entry, part, bone, radius, miss });
    }
    if (!candidates.length) return null;
    candidates.sort((p, q) => p.entry - q.entry);

    let best: BodyHit | null = null;
    let distance = Infinity;
    for (const { entry, part, bone } of candidates) {
      if (entry === Infinity || entry > distance) break;
      inverse.copy(bone.matrixWorld).invert();
      local.copy(world).applyMatrix4(inverse);
      const { positions: p, index } = part;
      for (let i = 0; i < index.length; i += 3) {
        a.fromArray(p, index[i] * 3);
        b.fromArray(p, index[i + 1] * 3);
        c.fromArray(p, index[i + 2] * 3);
        if (!local.intersectTriangle(a, b, c, false, found)) continue;
        found.applyMatrix4(bone.matrixWorld);
        const d = found.distanceTo(world.origin);
        if (d >= distance) continue;
        distance = d;
        const normal = edge.subVectors(b, a).cross(c.sub(a)).transformDirection(bone.matrixWorld).clone();
        if (normal.dot(world.direction) > 0) normal.negate();
        best = { point: found.clone(), normal, bone };
      }
    }
    if (best) return best;

    // Between an arm and the chest: put it on the closest part, facing the shooter.
    const near = candidates.reduce((p, q) => (q.miss / q.radius < p.miss / p.radius ? q : p));
    center.copy(near.part.sphere.center).applyMatrix4(near.bone.matrixWorld);
    world.closestPointToPoint(center, found);
    const normal = found.clone().sub(center);
    const length = normal.length();
    normal.divideScalar(length || 1);
    if (length < 1e-4) normal.copy(world.direction).negate();
    return { point: center.clone().addScaledVector(normal, Math.min(length, near.radius * 0.45)), normal, bone: near.bone };
  }
}
