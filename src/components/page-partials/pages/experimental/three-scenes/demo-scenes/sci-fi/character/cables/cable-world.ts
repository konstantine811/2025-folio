import { Box3, Matrix4, Quaternion, Vector3 } from "three";
import type { RopePoint } from "./cable-rope-state";

type Obstacle = {
  bounds: Box3;
  local: Box3;
  rotation?: Quaternion;
  inverse?: Quaternion;
  center: Vector3;
};

const axes = ["x", "y", "z"] as const;
const empty: readonly Obstacle[] = [];
const a = new Vector3(), b = new Vector3(), normal = new Vector3();
const delta = new Vector3(), candidate = new Vector3(), carried = new Vector3();
const reach = .4; // Covers a 13 cm link and normal frame-to-frame movement.
const cell = (x: number, z: number) => Math.floor(x) * 65536 + Math.floor(z);

// A flexible link touching the corner of a chair may leave through a
// different face than it entered. Find the shortest separating translation
// on the three box axes and the three axes perpendicular to the link.
function drape(box: Obstacle, from: Vector3, end: Vector3, previous: Vector3, fromPrevious: Vector3) {
  const h = box.local.max;
  let depth = Infinity;
  delta.subVectors(b, a);
  for (const k of axes) {
    const side = a[k] + b[k] > 0 ? 1 : -1;
    const distance = h[k] - Math.min(side * a[k], side * b[k]);
    if (distance < depth) {
      depth = distance;
      normal.set(0, 0, 0);
      normal[k] = side;
    }
    candidate.set(0, 0, 0);
    candidate[k] = 1;
    candidate.cross(delta);
    const length = candidate.length();
    if (length < 1e-8) continue;
    const projection = candidate.dot(a);
    const extent = Math.abs(candidate.x) * h.x + Math.abs(candidate.y) * h.y + Math.abs(candidate.z) * h.z;
    const overlap = (extent - Math.abs(projection)) / length;
    if (overlap < depth) {
      depth = overlap;
      normal.copy(candidate).multiplyScalar((projection < 0 ? -1 : 1) / length);
    }
  }
  // Opposite sides of a wall: keep the established side of the leading point.
  if (normal.dot(a) < 0 || normal.dot(b) < 0) return false;
  if (box.rotation) normal.applyQuaternion(box.rotation);
  normal.multiplyScalar(depth + .0001);
  from.add(normal);
  fromPrevious.add(normal);
  end.add(normal);
  previous.add(normal);
  return true;
}

// Sweep the entire displacement, including cases where both endpoints are
// outside a thin object. Keep the tangential part so the cable can slide off.
function slide(box: Obstacle, from: Vector3, end: Vector3, previous?: Vector3, fromPrevious?: Vector3) {
  const { min, max } = box.bounds;
  if (Math.max(from.x, end.x) <= min.x || Math.min(from.x, end.x) >= max.x ||
      Math.max(from.z, end.z) <= min.z || Math.min(from.z, end.z) >= max.z ||
      Math.max(from.y, end.y) <= min.y || Math.min(from.y, end.y) >= max.y) return;

  a.subVectors(from, box.center);
  b.subVectors(end, box.center);
  if (box.inverse) {
    a.applyQuaternion(box.inverse);
    b.applyQuaternion(box.inverse);
  }
  let enter = 0, exit = 1;
  let axis: typeof axes[number] | undefined;
  let side = 0;
  for (const k of axes) {
    const origin = a[k], delta = b[k] - origin;
    const lo = box.local.min[k], hi = box.local.max[k];
    if (Math.abs(delta) < 1e-9) {
      if (origin <= lo || origin >= hi) return;
      continue;
    }
    const start = ((delta > 0 ? lo : hi) - origin) / delta;
    const finish = ((delta > 0 ? hi : lo) - origin) / delta;
    if (start >= enter) {
      enter = start;
      axis = k;
      side = delta > 0 ? -1 : 1;
    }
    exit = Math.min(exit, finish);
    if (enter >= exit) return;
  }

  if (previous && fromPrevious && axis && !box.local.containsPoint(b) &&
      drape(box, from, end, previous, fromPrevious)) return;
  if (!axis) {
    // The simulation can start inside a proxy after a scroll jump/reset.
    if (!box.local.containsPoint(b)) return;
    axis = "x";
    for (const k of axes) {
      if (box.local.max[k] - Math.abs(b[k]) < box.local.max[axis] - Math.abs(b[axis])) axis = k;
    }
    side = b[axis] < 0 ? -1 : 1;
  }
  normal.set(0, 0, 0);
  normal[axis] = side;
  if (box.rotation) normal.applyQuaternion(box.rotation);
  end.addScaledVector(normal, box.local.max[axis] + .0001 - side * b[axis]);
  if (previous) {
    // A positional correction must not become a launch impulse in Verlet.
    const speed = a.subVectors(end, previous).dot(normal);
    previous.addScaledVector(normal, speed).lerp(end, .045);
  }
}

/** Static deck grid plus a short list of moving obstacles in world space. */
export class CableWorld {
  private readonly grid = new Map<number, Obstacle[]>();
  private readonly boxes: Obstacle[] = [];
  private readonly moving: (Obstacle & { motion: Matrix4; moved: boolean })[] = [];

  constructor(private readonly clearance: number) {}

  // Register once. Only the rigid transform changes, never the deck grid.
  protected movingBox(offset: Vector3, halfSize: Vector3) {
    const half = halfSize.clone().addScalar(this.clearance);
    const box = {
      local: new Box3(half.clone().negate(), half), bounds: new Box3(),
      center: new Vector3(), rotation: new Quaternion(), inverse: new Quaternion(),
      motion: new Matrix4(), moved: false,
    };
    const last = new Matrix4(), rotation = new Matrix4();
    this.moving.push(box);
    return (matrix: Matrix4) => {
      const initialized = !box.bounds.isEmpty();
      box.moved = initialized && !matrix.equals(last);
      if (initialized && !box.moved) return;
      if (box.moved) box.motion.copy(last).invert().premultiply(matrix);
      last.copy(matrix);
      box.center.copy(offset).applyMatrix4(matrix);
      rotation.extractRotation(matrix);
      box.rotation.setFromRotationMatrix(rotation);
      box.inverse.copy(box.rotation).invert();
      box.bounds.copy(box.local).applyMatrix4(rotation).translate(box.center);
    };
  }

  // A moving obstacle can strike a stationary cable. Sweep in the obstacle's
  // new frame once before integration, never once per constraint iteration.
  sweepMoving(points: readonly RopePoint[], firstFree: number) {
    for (const box of this.moving) {
      if (!box.moved) continue;
      for (let i = firstFree; i < points.length; i++) {
        const { current, previous } = points[i];
        carried.copy(current).applyMatrix4(box.motion);
        slide(box, carried, current, previous);
      }
    }
  }

  addBox(x: number, y: number, z: number, width: number, height: number, depth: number, rotation?: Quaternion) {
    const center = new Vector3(x, y, z);
    const half = new Vector3(width, height, depth).multiplyScalar(.5).addScalar(this.clearance);
    const local = new Box3(half.clone().negate(), half);
    const bounds = local.clone();
    if (rotation) bounds.applyMatrix4(new Matrix4().makeRotationFromQuaternion(rotation));
    bounds.translate(center);
    const obstacle = { center, local, rotation, inverse: rotation?.clone().invert(), bounds };
    this.boxes.push(obstacle);
    for (let i = Math.floor(bounds.min.x - reach); i <= bounds.max.x + reach; i++) {
      for (let j = Math.floor(bounds.min.z - reach); j <= bounds.max.z + reach; j++) {
        const id = cell(i, j);
        let bucket = this.grid.get(id);
        if (!bucket) this.grid.set(id, bucket = []);
        bucket.push(obstacle);
      }
    }
  }

  private nearby(end: Vector3, from: Vector3, leader?: Vector3) {
    if (Math.abs(from.x - end.x) > reach || Math.abs(from.z - end.z) > reach ||
        (leader && (Math.abs(leader.x - end.x) > reach || Math.abs(leader.z - end.z) > reach))) return this.boxes;
    return this.grid.get(cell(end.x, end.z)) ?? empty;
  }

  private slideAgainst(nearby: readonly Obstacle[], from: Vector3, end: Vector3, previous?: Vector3, fromPrevious?: Vector3) {
    for (const box of nearby) slide(box, from, end, previous, fromPrevious);
    for (const box of this.moving) slide(box, from, end, previous, fromPrevious);
  }

  // Pass the previous Verlet position for a moving particle. Omit it when
  // shaping the fixed helmet exit or translating both positions together.
  constrain(from: Vector3, end: Vector3, previous?: Vector3) {
    this.slideAgainst(this.nearby(end, from), from, end, previous);
  }

  resolveChain(points: readonly RopePoint[], firstFree: number) {
    for (let i = firstFree; i < points.length; i++) {
      const { current, previous } = points[i];
      const leader = points[i - 1];
      const nearby = this.nearby(current, previous, leader.current);
      // First protect the path in time, then the entire link in space.
      // Resolve away from the socket, including the very first free link.
      this.slideAgainst(nearby, previous, current, previous);
      const movable = i > firstFree ? leader.previous : undefined;
      this.slideAgainst(nearby, leader.current, current, previous, movable);
    }
  }
}
