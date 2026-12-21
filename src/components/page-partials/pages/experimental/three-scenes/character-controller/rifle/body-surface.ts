import { Box3, Matrix4, Ray, Sphere, Vector3, type BufferGeometry, type Object3D, type SkinnedMesh } from "three";

/**
 * Where a round meets the visible body. The hit capsule is wider than the
 * limbs, so blood and wounds placed on it would hang in the air.
 *
 * A GLB primitive can include both limbs or the chest and neck together.
 * Group triangles by joint once and share the local shapes across clones.
 * This approximates blended seams without skinning the full body per shot.
 */
type Part = { bone: number; positions: Float32Array; index: Uint32Array; sphere: Sphere };
const parts = new WeakMap<BufferGeometry, Part[]>();

function partsOf(mesh: SkinnedMesh): Part[] {
  const geometry = mesh.geometry;
  const cached = parts.get(geometry);
  if (cached) return cached;
  const { position, skinIndex, skinWeight } = geometry.attributes;
  if (!position || !skinIndex || !skinWeight) return [];
  const dominant = new Uint16Array(position.count);
  for (let i = 0; i < position.count; i++) {
    let slot = 0;
    for (let k = 1; k < 4; k++) {
      if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, slot)) slot = k;
    }
    dominant[i] = skinIndex.getComponent(i, slot);
  }
  const groups = new Map<number, number[]>();
  const faces = geometry.index?.array;
  const count = faces?.length ?? position.count;
  for (let i = 0; i < count; i += 3) {
    const a = faces?.[i] ?? i, b = faces?.[i + 1] ?? i + 1, c = faces?.[i + 2] ?? i + 2;
    const bone = dominant[b] === dominant[c] ? dominant[b] : dominant[a];
    let group = groups.get(bone);
    if (!group) groups.set(bone, group = []);
    group.push(a, b, c);
  }

  const result: Part[] = [];
  const remap = new Int32Array(position.count);
  const v = new Vector3();
  for (const [bone, group] of groups) {
    const inverse = mesh.skeleton.boneInverses[bone];
    if (!inverse) continue;
    const toBone = new Matrix4().multiplyMatrices(inverse, mesh.bindMatrix);
    const index = new Uint32Array(group.length);
    const coords: number[] = [];
    remap.fill(-1);
    for (let i = 0; i < group.length; i++) {
      const vertex = group[i];
      if (remap[vertex] < 0) {
        remap[vertex] = coords.length / 3;
        v.fromBufferAttribute(position, vertex).applyMatrix4(toBone);
        coords.push(v.x, v.y, v.z);
      }
      index[i] = remap[vertex];
    }
    const positions = new Float32Array(coords);
    const sphere = new Box3().setFromArray(positions).getBoundingSphere(new Sphere());
    result.push({ bone, positions, index, sphere });
  }
  parts.set(geometry, result);
  return result;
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
  private readonly removed = new Set<Object3D>();

  exclude(root: Object3D) {
    root.traverse(node => this.removed.add(node));
  }

  private readonly parts: { part: Part; bone: Object3D }[] = [];

  constructor(model: Object3D) {
    model.updateMatrixWorld(true);
    model.traverse((node) => {
      const mesh = node as SkinnedMesh;
      // the black inverted-hull outlines sit just outside the real surface
      if (!mesh.isSkinnedMesh || !mesh.visible || /outline/i.test(mesh.name)) return;
      for (const part of partsOf(mesh)) {
        const bone = mesh.skeleton.bones[part.bone];
        if (bone) this.parts.push({ part, bone });
      }
    });
  }

  /** The first point of the body along a ray through `through` (the capsule
   * hit), or the nearest part's surface when the round only grazed the capsule. */
  locate(through: Vector3, dir: Vector3, exact = false): BodyHit | null {
    world.origin.copy(through).addScaledVector(dir, -0.8);
    world.direction.copy(dir).normalize();
    const candidates: { entry: number; part: Part; bone: Object3D; radius: number; miss: number }[] = [];
    for (const { part, bone } of this.parts) {
      if (this.removed.has(bone)) continue;
      center.copy(part.sphere.center).applyMatrix4(bone.matrixWorld);
      const radius = part.sphere.radius * bone.matrixWorld.getMaxScaleOnAxis();
      const along = edge.subVectors(center, world.origin).dot(world.direction);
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
    if (best || exact) return best;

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
