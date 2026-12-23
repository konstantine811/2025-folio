import { Box3, MathUtils, Matrix3, Matrix4, Mesh, Raycaster, Vector3, type Intersection, type Object3D } from "three";
import type { rockGeometry } from "./rock-geometry";

type Formation = ReturnType<typeof rockGeometry>;
type Support = {
  node: Object3D;
  matrix: Matrix4;
  bounds: Box3;
  visible: boolean;
  // Snow/sand fields are displaced on the GPU. Sample their undisturbed profile.
  edge?: number;
};

function visible(node: Object3D | null) {
  for (; node; node = node.parent) if (!node.visible) return false;
  return true;
}

function layerHeight(box: Box3, edge: number, x: number, z: number) {
  const { min, max } = box;
  const border = Math.min(edge, (max.x-min.x)/2, (max.z-min.z)/2);
  const fadeX = MathUtils.smoothstep(Math.min(x-min.x, max.x-x), 0, border);
  const fadeZ = MathUtils.smoothstep(Math.min(z-min.z, max.z-z), 0, border);
  return min.y + (max.y-min.y)*fadeX*fadeZ;
}

const ray = new Raycaster(new Vector3(), new Vector3(0,-1,0));
const hits: Intersection[] = [];
const normalMatrix = new Matrix3();
const up = new Vector3();
const point = new Vector3();
const origin = new Vector3();
const inverse = new Matrix4();

// Probe from above the chip, including the uphill side. A bounded fall keeps
// debris at a ledge from being scattered across a distant floor or ceiling.
function elevation(surfaces: Support[], x: number, z: number, base: number) {
  const reach = .65 + Math.hypot(x-origin.x,z-origin.z)*1.25;
  const top = base + reach;
  ray.ray.origin.set(x, top, z);
  ray.far = 2*reach;
  let y = -Infinity;
  for (const { node, bounds, edge } of surfaces) {
    const { min, max } = bounds;
    if (x<min.x || x>max.x || z<min.z || z>max.z || min.y>top || max.y<base-reach || max.y<=y) continue;
    if (edge !== undefined) {
      const h = layerHeight(bounds, edge, x, z);
      if (h<=top && h>=base-reach) y = Math.max(y,h);
      continue;
    }
    hits.length = 0;
    // Terrain uses the existing accelerated full-resolution grid raycast.
    node.raycast(ray, hits);
    for (const hit of hits) {
      if (hit.point.y <= y || !hit.face) continue;
      up.copy(hit.face.normal).applyNormalMatrix(normalMatrix.getNormalMatrix(node.matrixWorld));
      if (up.y > .25) y = hit.point.y;
    }
  }
  hits.length = 0;
  return y;
}

function settle(rock: Formation, world: Matrix4, surfaces: Support[]) {
  const {geometry, chips, rest, solidVertexCount} = rock;
  const position = geometry.attributes.position;
  origin.setFromMatrixPosition(world);
  inverse.copy(world).invert();
  for (const {start, end, center} of chips) {
    point.copy(center).applyMatrix4(world);
    const y = elevation(surfaces,point.x,point.z,point.y);
    const supported = Number.isFinite(y);
    if (supported) {
      // Translate the whole chip in world Y. Converting the offset back into
      // local space preserves the shape under rotation and nonuniform scale.
      point.y = y;
      point.applyMatrix4(inverse).sub(center);
    }
    for (let i=start; i<end; i++) {
      const k = (i-solidVertexCount)*3;
      if (supported) position.setXYZ(i, rest[k]+point.x, rest[k+1]+point.y, rest[k+2]+point.z);
      else position.setXYZ(i, 0, 0, 0); // collapse unsupported triangles until the next placement
    }
  }
  position.needsUpdate = true;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}

/** One registry per viewport. Only persistent scenery participates, so a
 * player, prop, selection helper or another loose chip cannot lift the scree. */
export class RockGround {
  private surfaces = new Set<Support>();
  private rocks = new Map<Mesh, {rock: Formation; matrix: Matrix4; area: Box3; local: Box3; settled?: () => void}>();
  private changed = new Box3();
  private dirty = false;

  addSurface(node: Object3D, edge?: number) {
    const support: Support = {node, edge, bounds:new Box3(), matrix:new Matrix4(), visible:false};
    this.surfaces.add(support);
    this.dirty = true;
    return () => {
      this.changed.union(support.bounds);
      this.surfaces.delete(support);
      this.dirty = true;
    };
  }

  /** `settled` runs each time the rock's loose stones have been laid on the ground. */
  addRock(mesh: Mesh, rock: Formation, settled?: () => void) {
    if (rock.chips.length) {
      const local = new Box3();
      for (const chip of rock.chips) local.expandByPoint(chip.center);
      this.rocks.set(mesh, {rock, matrix:new Matrix4(), area:new Box3(), local, settled});
      this.dirty = true;
    }
    return () => { this.rocks.delete(mesh); };
  }

  update(editing: boolean) {
    if (!this.rocks.size || (!editing && !this.dirty)) return;
    for (const surface of this.surfaces) {
      const { node, matrix, bounds, edge } = surface;
      node.updateWorldMatrix(true,false);
      const shown = visible(node);
      if (!bounds.isEmpty() && matrix.equals(node.matrixWorld) && shown === surface.visible) continue;
      this.changed.union(bounds);
      surface.visible = shown;
      matrix.copy(node.matrixWorld);
      if (edge !== undefined) {
        bounds.min.set(-.5,0,-.5);
        bounds.max.set(.5,1,.5);
      } else {
        const geometry = (node as Mesh).geometry;
        if (!geometry.boundingBox) geometry.computeBoundingBox();
        bounds.copy(geometry.boundingBox!);
      }
      bounds.applyMatrix4(matrix);
      this.changed.union(bounds);
    }
    for (const [mesh, entry] of this.rocks) {
      mesh.updateWorldMatrix(true,false);
      const { area, matrix, local, rock } = entry;
      if (!area.isEmpty() && matrix.equals(mesh.matrixWorld) && !area.intersectsBox(this.changed)) continue;
      matrix.copy(mesh.matrixWorld);
      // Retain the original footprint even when all chips are hidden at a cliff.
      area.copy(local).applyMatrix4(matrix);
      area.min.y = -Infinity;
      area.max.y = Infinity;
      const nearby: Support[] = [];
      for (const s of this.surfaces) if (s.visible && area.intersectsBox(s.bounds)) nearby.push(s);
      settle(rock, matrix, nearby);
      entry.settled?.();
    }
    this.changed.makeEmpty();
    this.dirty = false;
  }
}
