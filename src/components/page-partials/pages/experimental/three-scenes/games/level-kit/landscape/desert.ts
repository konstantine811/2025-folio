import { createNoise2D } from "simplex-noise";
import { type BufferGeometry, Euler, Quaternion, Mesh, MeshBasicMaterial, PlaneGeometry, Raycaster, Vector3 } from "three";
import type { LevelObject, Vec3 } from "../level.types";
import { reliefShape, type Relief } from "./reliefs.ts";

export const isHeightfield = (o: Pick<LevelObject, "type">) => o.type === "desert" || o.type === "glacier";

export const desertDefaults = {
  seed: 2187, spacing: 47, wind: 18, crest: 70, warp: 35, roughness: 22, resolution: 256,
  infinite: 0, trackDelay: 8, trackDepth: 10, trackRim: 3, trackSize: 100, trackFade: 3,
};
export type DesertSettings = typeof desertDefaults;
export const glacierDefaults: DesertSettings = {
  ...desertDefaults, resolution: 384, trackDepth: 49, trackRim: 16, trackDelay: 60, trackFade: 55,
};
export const desertScale: Vec3 = [240, 8, 240];
export const sandColor = "#e7ba89";

export const desertLimits: Record<keyof DesertSettings, [number, number]> = {
  seed: [0, 99999999], spacing: [8, 250], wind: [-180, 180], crest: [50, 85],
  warp: [0, 100], roughness: [0, 100], resolution: [32, 384],
  infinite: [0, 1], trackDelay: [0, 60], trackDepth: [0, 60], trackRim: [0, 30], trackSize: [50, 180], trackFade: [1, 60],
};

export function desertSettings(input?: Partial<DesertSettings> & { trackCount?: number }) {
  const settings = { ...desertDefaults };
  // Earlier level files used zero count to switch off all footprints.
  if (input?.trackCount === 0) settings.trackDelay = 0;
  for (const key of Object.keys(settings) as (keyof DesertSettings)[]) {
    const value = input?.[key];
    const [min, max] = desertLimits[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      settings[key] = Math.max(min, Math.min(max, Math.round(value)));
    }
  }
  return settings;
}

// Metres in the object's horizontal plane. Y is a fraction of the height
// control. The seed belongs to this landscape, independent of generation order.
export function duneSampler(settings: DesertSettings) {
  let seed = settings.seed;
  const noise = createNoise2D(() => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296));
  const angle = settings.wind * Math.PI / 180;
  const c = Math.cos(angle), s = Math.sin(angle), peak = settings.crest / 100;
  return (x: number, z: number) => {
    const u = (x*c + z*s) / settings.spacing;
    const v = (z*c - x*s) / settings.spacing;
    const phase = u + settings.warp * .01 * (noise(u*.22,v*.42) + .24*noise(u*.55+48,v*.91));
    const f = phase - Math.floor(phase);
    const rise = f/peak, fall = (1-f)/(1-peak);
    // Smooth minimum rounds the tip without mirroring the steep slip face.
    const round = Math.max(0, .27 - Math.abs(rise-fall));
    const k = Math.min(rise,fall) - round*round/1.08;
    const ridge = k*k*(1.94-.94*k);
    const variation = noise(u*.47+5,v*.47);
    const detail = noise(u*1.18,v*1.42);
    return .005 + .5*(1+variation)*.16 + ridge*(.88+.08*variation)
      + settings.roughness*.001*(1+detail);
  };
}

// Touch devices build every tile at half the authored grid density: a quarter
// of the triangles for the mesh, shadow pass and heightfield collider alike.
// The saved level keeps the authored value. False in workers and Node tests.
const touchDevice = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
export function deviceResolution(resolution: number, touch = touchDevice) {
  return touch ? Math.max(desertLimits.resolution[0], Math.round(resolution/2)) : resolution;
}

// A moving 5×5 window. Each tile spans half the authored extent, with a
// minimum size so the player cannot outrun streaming on a tiny editor mesh.
export function desertLayout(object: LevelObject) {
  const settings = desertSettings(object.desert);
  if (object.type === "glacier") settings.infinite = 0;
  settings.resolution = deviceResolution(settings.resolution);
  const [w,h,d] = object.scale;
  const radius = settings.infinite ? 2 : 0;
  const width = radius ? Math.max(32,w/2) : w;
  const depth = radius ? Math.max(32,d/2) : d;
  const rotation = new Euler(...object.rotation);
  const inverse = new Quaternion().setFromEuler(rotation).invert();
  const origin = new Vector3(...object.position);
  const local = new Vector3();
  function localPoint(point: Vector3) {
    return local.copy(point).sub(origin).applyQuaternion(inverse);
  }
  function locate(point: Vector3) {
    if (!radius) return [0,0];
    localPoint(point);
    return [Math.floor(local.x/width+.5), Math.floor(local.z/depth+.5)];
  }
  function tile(x: number, z: number): LevelObject {
    if (!radius) return object;
    const position = new Vector3(x*width,0,z*depth).applyEuler(rotation).add(origin).toArray();
    return { ...object, position, scale: [width,h,depth] };
  }
  return { radius, width, depth, locate, localPoint, tile, settings };
}

export function buildDesert(width: number, depth: number, input?: Partial<DesertSettings>, tx=0, tz=0, relief?: Relief) {
  const settings = desertSettings(input);
  const shape = relief && reliefShape(relief);
  const height = shape
    ? (x: number, z: number) => shape.height(x / width * shape.size[0], z / depth * shape.size[2]) / shape.size[1]
    : duneSampler(settings);
  const density = settings.resolution / (settings.infinite ? 2 : 1) / Math.max(width, depth);
  const cols = Math.max(2, Math.round(width*density));
  const rows = Math.max(2, Math.round(depth*density));
  // Three's rotated plane and Rapier both split a cell along the +X to +Z
  // diagonal. Three walks the grid by row, Rapier stores each column together.
  const geometry = new PlaneGeometry(1, 1, cols, rows).rotateX(-Math.PI/2);
  const vertices = geometry.getAttribute("position");
  const heights = new Array<number>((rows+1)*(cols+1));
  for (let row=0; row<=rows; row++) {
    for (let col=0; col<=cols; col++) {
      const i = row*(cols+1)+col;
      // Evaluate shared edges at identical global sample indices.
      const x = ((tx*cols+col)/cols-.5)*width;
      const z = ((tz*rows+row)/rows-.5)*depth;
      const y = Math.fround(height(x,z));
      vertices.setY(i, y);
      heights[col*(rows+1)+row] = y;
    }
  }
  geometry.computeVertexNormals();
  if (settings.infinite) {
    // Both neighbours use the same central differences even at corners.
    const normals = geometry.getAttribute("normal");
    const n = new Vector3();
    const dx = width/cols, dz = depth/rows;
    for (let r=0;r<=rows;r++) for (let c=0;c<=cols;c++) {
      if (r && r<rows && c && c<cols) continue;
      const x = ((tx*cols+c)/cols-.5)*width, z = ((tz*rows+r)/rows-.5)*depth;
      n.set((height(x-dx,z)-height(x+dx,z))*cols/2,1,(height(x,z-dz)-height(x,z+dz))*rows/2).normalize();
      normals.setXYZ(r*(cols+1)+c,n.x,n.y,n.z);
    }
  }
  geometry.computeBoundingBox();
  return { geometry: geometry as BufferGeometry, heights, rows, cols, settings, tx, tz };
}

export type DesertField = ReturnType<typeof buildDesert>;

// A seed or transform edit can bury PlayerStart. Only lift the Play capsule,
// without moving the authored marker or dropping elevated starts.
export function liftSpawn(spawn: Vec3, object: LevelObject, field: DesertField, lift: number) {
  const mesh = new Mesh(field.geometry, new MeshBasicMaterial());
  mesh.position.fromArray(object.position);
  mesh.rotation.set(...object.rotation);
  mesh.scale.fromArray(object.scale);
  mesh.updateMatrixWorld();
  const top = object.position[1] + Math.hypot(...object.scale)*2 + 1;
  const ray = new Raycaster(new Vector3(spawn[0], top, spawn[2]), new Vector3(0,-1,0));
  const hit = ray.intersectObject(mesh, false)[0];
  if (hit) spawn[1] = Math.max(spawn[1], hit.point.y + lift);
  mesh.material.dispose();
}
