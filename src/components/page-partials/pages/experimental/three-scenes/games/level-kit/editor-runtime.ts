import {
  Box3,
  Camera,
  Group,
  Matrix3,
  Mesh,
  Object3D,
  Plane,
  Raycaster,
  Sphere,
  Vector2,
  Vector3,
} from "three";
import type { TransformControls as TransformControlsImpl } from "three-stdlib";
import { selectedGroup } from "./level-groups";
import { isHeightfield } from "./landscape/desert";
import { bottomOffset, contentItemByKey, createObject } from "./level-objects";
import type { LevelObject, Vec3 } from "./level.types";
import { pickedIds, useLevelEditorStore, type ObjectTransform } from "./use-level-editor-store";

/**
 * Mutable, non-reactive editor state shared between the viewport controls,
 * the gizmo, the HUD hotkeys and the Content Browser drop handler.
 */

const CAMERA_KEY = "level-kit:camera";

type CameraPose = { position: Vector3; yaw: number; pitch: number };

function loadCameraPose(): CameraPose {
  try {
    const raw = localStorage.getItem(CAMERA_KEY);
    if (raw) {
      const p = JSON.parse(raw) as { position: Vec3; yaw: number; pitch: number };
      return { position: new Vector3(...p.position), yaw: p.yaw, pitch: p.pitch };
    }
  } catch {
    /* ignore */
  }
  return { position: new Vector3(9, 7, 11), yaw: Math.atan2(9, 11), pitch: -0.42 };
}

export const editorRuntime = {
  camera: null as Camera | null,
  canvas: null as HTMLCanvasElement | null,
  pose: loadCameraPose(),
  /** Animated camera target set by F (focus). */
  focusTo: null as Vector3 | null,
  nodes: new Map<string, Group>(),
  transformControls: null as TransformControlsImpl | null,
  gizmoDragging: false,
  rmbHeld: false,
  /** last pointer position over the page (vertex snap needs it during gizmo drags) */
  pointer: { x: 0, y: 0 },
  /** V held — vertex snapping while moving (Unreal) */
  vHeld: false,
  /** Ctrl/⌘ held — one-sided scale grows toward the opposite side */
  modHeld: false,
  /** Content Browser item being dragged over the viewport */
  dragContentKey: null as string | null,
  /** where that item would land (drawn as a ghost by the scene) */
  preview: null as { key: string; position: Vector3; object: LevelObject } | null,
  /** vertex the selection is snapped to right now (marker) */
  snapMarker: null as Vector3 | null,
};

if (typeof window !== "undefined") {
  window.addEventListener(
    "pointermove",
    (e) => {
      editorRuntime.pointer.x = e.clientX;
      editorRuntime.pointer.y = e.clientY;
    },
    { capture: true, passive: true },
  );
  const typing = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    return t?.tagName === "INPUT" || t?.tagName === "TEXTAREA" || t?.tagName === "SELECT" || !!t?.isContentEditable;
  };
  window.addEventListener("keydown", (e) => {
    if (e.code === "KeyV" && !e.ctrlKey && !e.metaKey && !typing(e)) editorRuntime.vHeld = true;
    editorRuntime.modHeld = e.ctrlKey || e.metaKey;
  });
  window.addEventListener("keyup", (e) => {
    editorRuntime.modHeld = e.ctrlKey || e.metaKey;
    if (e.code === "KeyV") {
      editorRuntime.vHeld = false;
      editorRuntime.snapMarker = null;
    }
  });
  window.addEventListener("blur", () => {
    editorRuntime.vHeld = false;
    editorRuntime.modHeld = false;
    editorRuntime.snapMarker = null;
  });
}

export function saveCameraPose() {
  const { position, yaw, pitch } = editorRuntime.pose;
  localStorage.setItem(
    CAMERA_KEY,
    JSON.stringify({ position: position.toArray(), yaw, pitch }),
  );
}

export function gizmoHovered(): boolean {
  const tc = editorRuntime.transformControls as unknown as { axis: string | null } | null;
  return !!tc?.axis;
}

const raycaster = new Raycaster();
const ndc = new Vector2();
const groundPlane = new Plane(new Vector3(0, 1, 0), 0);
const tmp = new Vector3();

export function setRayFromClient(clientX: number, clientY: number): boolean {
  const { camera, canvas } = editorRuntime;
  if (!camera || !canvas) return false;
  const rect = canvas.getBoundingClientRect();
  ndc.set(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1,
  );
  raycaster.setFromCamera(ndc, camera);
  return true;
}

function idOf(object: Object3D | null): string | null {
  let node: Object3D | null = object;
  while (node) {
    if (typeof node.userData.levelId === "string") return node.userData.levelId;
    node = node.parent;
  }
  return null;
}

function hitTargets(exclude: string[] = []) {
  const targets: Object3D[] = [];
  editorRuntime.nodes.forEach((node, id) => {
    if (node.visible && !exclude.includes(id)) targets.push(node);
  });
  return targets;
}

function firstMeshHit(exclude: string[] = []) {
  const hits = raycaster.intersectObjects(hitTargets(exclude), true);
  return hits.find((h) => (h.object as Mesh).isMesh && h.object.visible) ?? null;
}

/** `exclude` lists locked objects: a click goes through them to what is behind. */
export function pickAt(clientX: number, clientY: number, exclude?: string[]): string | null {
  if (!setRayFromClient(clientX, clientY)) return null;
  return idOf(firstMeshHit(exclude)?.object ?? null);
}

/** Surface under the cursor: level meshes first, then the y=0 grid plane. */
export function surfaceAt(
  clientX: number,
  clientY: number,
  exclude: string[] = [],
): { point: Vector3; normal: Vector3 } | null {
  if (!setRayFromClient(clientX, clientY)) return null;
  const hit = firstMeshHit(exclude);
  if (hit) {
    const normal = hit.face
      ? hit.face.normal.clone().applyNormalMatrix(new Matrix3().getNormalMatrix(hit.object.matrixWorld))
      : new Vector3(0, 1, 0);
    return { point: hit.point.clone(), normal };
  }
  if (raycaster.ray.intersectPlane(groundPlane, tmp)) {
    return { point: tmp.clone(), normal: new Vector3(0, 1, 0) };
  }
  return null;
}

function snapValue(value: number) {
  const { snap } = useLevelEditorStore.getState();
  if (!snap.translateOn) return value;
  return Math.round(value / snap.translate) * snap.translate;
}

/** Where a new object would land for a drop at the given point. */
function placementFor(partial: Pick<LevelObject, "type" | "scale">, clientX: number, clientY: number): Vector3 {
  const surface = surfaceAt(clientX, clientY);
  const position = new Vector3(0, 0, 0);
  if (surface) {
    const { point, normal } = surface;
    if (isHeightfield(partial) || partial.type === "rocks") return position.set(snapValue(point.x), point.y, snapValue(point.z));
    const [sx, , sz] = partial.scale;
    const extent =
      Math.abs(normal.x) * (sx / 2) +
      Math.abs(normal.y) * bottomOffset(partial) +
      Math.abs(normal.z) * (sz / 2);
    position.copy(point).addScaledVector(normal, extent);
    position.x = snapValue(position.x);
    position.z = snapValue(position.z);
  }
  return position;
}

/** Content Browser → viewport. Drops on the surface under the point. */
export function placeContentAt(key: string, clientX: number, clientY: number) {
  const item = contentItemByKey(key);
  const preview = editorRuntime.preview;
  editorRuntime.preview = null;
  if (!item) return;
  const object = preview?.key === key ? preview.object : createObject(item.make(), [0, 0, 0]);
  const position = placementFor(object, clientX, clientY);
  useLevelEditorStore.getState().addObject({ ...object, position: position.toArray() as Vec3 });
}

/** Content Browser drag over the viewport → ghost where it would land. */
export function previewContentAt(key: string, clientX: number, clientY: number) {
  const item = contentItemByKey(key);
  if (!item) return;
  // Generate a variant once per drag. The final drop keeps the same seed.
  if (editorRuntime.preview?.key !== key) {
    editorRuntime.preview = { key, position: new Vector3(), object: createObject(item.make(), [0, 0, 0]) };
  }
  const preview = editorRuntime.preview;
  preview.position.copy(placementFor(preview.object, clientX, clientY));
}

/** Content Browser click → place where the camera looks (viewport center). */
export function placeContentAtViewCenter(key: string) {
  const canvas = editorRuntime.canvas;
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  placeContentAt(key, rect.left + rect.width / 2, rect.top + rect.height / 2);
}

function selectionBounds(ids: string[]): Box3 | null {
  const box = new Box3();
  let any = false;
  ids.forEach((id) => {
    const node = editorRuntime.nodes.get(id);
    if (!node) return;
    node.updateWorldMatrix(true, true);
    const b = new Box3().setFromObject(node);
    if (b.isEmpty()) b.setFromCenterAndSize(node.getWorldPosition(new Vector3()), new Vector3(1, 1, 1));
    box.union(b);
    any = true;
  });
  return any ? box : null;
}

/** Ctrl+G — group the selection; the pivot goes to its bounds' bottom center. */
export function groupSelection() {
  const { selectedIds, groupSelected } = useLevelEditorStore.getState();
  if (selectedIds.length < 2) return;
  const box = selectionBounds(selectedIds);
  const center = box ? box.getCenter(new Vector3()) : new Vector3();
  const round = (v: number) => Math.round(v * 1000) / 1000;
  groupSelected([round(center.x), round(box ? box.min.y : 0), round(center.z)]);
}

/** Bounds of the given objects' nodes (null if none mounted). */
export function boundsOf(ids: string[]): Box3 | null {
  return selectionBounds(ids);
}

/** F — frame what is picked, locked or not (or the whole level). */
export function focusSelection() {
  const state = useLevelEditorStore.getState();
  const { level } = state;
  const picked = pickedIds(state);
  const ids = picked.length ? picked : level.objects.map((o) => o.id);
  const box = selectionBounds(ids);
  if (!box) return;
  const sphere = box.getBoundingSphere(new Sphere());
  const { yaw, pitch } = editorRuntime.pose;
  const forward = new Vector3(
    -Math.sin(yaw) * Math.cos(pitch),
    Math.sin(pitch),
    -Math.cos(yaw) * Math.cos(pitch),
  );
  const distance = Math.max(2.5, sphere.radius * 2.4);
  editorRuntime.focusTo = sphere.center.clone().addScaledVector(forward, -distance);
}

/** Point the orbit (Alt+LMB) pivots around. */
export function orbitPivot(): Vector3 {
  const { selectedIds } = useLevelEditorStore.getState();
  const box = selectedIds.length ? selectionBounds(selectedIds) : null;
  if (box) return box.getCenter(new Vector3());
  const { position, yaw, pitch } = editorRuntime.pose;
  const forward = new Vector3(
    -Math.sin(yaw) * Math.cos(pitch),
    Math.sin(pitch),
    -Math.cos(yaw) * Math.cos(pitch),
  );
  return position.clone().addScaledVector(forward, 10);
}

/** End — drop each selected object onto whatever is below it. */
export function dropSelectionToFloor() {
  const { selectedIds, level, applyTransforms } = useLevelEditorStore.getState();
  if (!selectedIds.length) return;
  const transforms: Record<string, ObjectTransform> = {};
  // A regenerated landscape may have risen through a prop or the spawn marker.
  const terrains = level.objects.filter(o => isHeightfield(o) && !o.hidden && !selectedIds.includes(o.id))
    .map(o => editorRuntime.nodes.get(o.id)).filter((node): node is Group => !!node);
  const ceiling = Math.max(...terrains.map(node => new Box3().setFromObject(node).max.y));
  selectedIds.forEach((id) => {
    const node = editorRuntime.nodes.get(id);
    const object = level.objects.find((o) => o.id === id);
    if (!node || !object) return;
    node.updateWorldMatrix(true, true);
    const box = new Box3().setFromObject(node);
    if (box.isEmpty()) return;
    // Outcrops extend underground. Align their local ground plane to the surface.
    if (object.type === "rocks") box.min.y = object.position[1];
    const center = object.type === "playerStart" || object.type === "enemy" || object.type === "rocks" ? new Vector3(...object.position) : box.getCenter(new Vector3());
    raycaster.set(new Vector3(center.x, box.min.y + 0.02, center.z), new Vector3(0, -1, 0));
    const hit = firstMeshHit(selectedIds);
    let dy = 0;
    if (hit) dy = hit.point.y - box.min.y;
    else if (box.min.y > 0) dy = -box.min.y;
    if (ceiling > box.min.y && !isHeightfield(object)) {
      raycaster.set(new Vector3(center.x, ceiling+1, center.z), new Vector3(0,-1,0));
      const sand = raycaster.intersectObjects(terrains,true)[0];
      if (sand && sand.point.y > box.min.y) dy = sand.point.y - box.min.y;
    }
    if (Math.abs(dy) < 1e-4) return;
    transforms[id] = {
      position: [object.position[0], object.position[1] + dy, object.position[2]],
      rotation: object.rotation,
      scale: object.scale,
    };
  });
  if (Object.keys(transforms).length) applyTransforms(transforms);
}

/* ───────────── vertex snapping (hold V while moving) ───────────── */

const projected = new Vector3();
const worldVertex = new Vector3();

function isSnappableMesh(object: Object3D): object is Mesh {
  const m = object as Mesh & { isLine2?: boolean; isLineSegments2?: boolean };
  return !!m.isMesh && !m.isLine2 && !m.isLineSegments2 && !!m.geometry?.attributes?.position;
}

/** Visit every world-space vertex of the given level nodes. */
function forEachVertex(ids: Iterable<string>, visit: (v: Vector3) => void) {
  for (const id of ids) {
    const node = editorRuntime.nodes.get(id);
    if (!node?.visible) continue;
    node.updateWorldMatrix(true, true);
    node.traverseVisible((child) => {
      if (!isSnappableMesh(child)) return;
      const position = child.geometry.attributes.position;
      for (let i = 0; i < position.count; i += 1) {
        worldVertex.fromBufferAttribute(position, i).applyMatrix4(child.matrixWorld);
        visit(worldVertex);
      }
    });
  }
}

/** All world vertices of the given objects, flat xyz (capped for huge models). */
export function collectVertices(ids: Iterable<string>, cap = 60000): Float32Array {
  const out: number[] = [];
  forEachVertex(ids, (v) => {
    if (out.length < cap * 3) out.push(v.x, v.y, v.z);
  });
  return new Float32Array(out);
}

/** Vertex of `ids` closest to the screen point, within `maxPx`. */
export function nearestVertex(ids: Iterable<string>, clientX: number, clientY: number, maxPx = 28): Vector3 | null {
  const { camera, canvas } = editorRuntime;
  if (!camera || !canvas) return null;
  const rect = canvas.getBoundingClientRect();
  let best: Vector3 | null = null;
  let bestD = maxPx * maxPx;
  forEachVertex(ids, (v) => {
    projected.copy(v).project(camera);
    if (projected.z > 1 || projected.z < -1) return;
    const x = rect.left + ((projected.x + 1) / 2) * rect.width;
    const y = rect.top + ((1 - projected.y) / 2) * rect.height;
    const d = (x - clientX) ** 2 + (y - clientY) ** 2;
    if (d < bestD) {
      bestD = d;
      best = v.clone();
    }
  });
  return best;
}

/** Ids of the level objects not in `exclude` (vertex snap targets). */
export function otherIds(exclude: string[]): string[] {
  const out: string[] = [];
  editorRuntime.nodes.forEach((_, id) => {
    if (!exclude.includes(id)) out.push(id);
  });
  return out;
}

/* ───────────── box selection (Ctrl+Alt+LMB drag) ───────────── */

/** Objects whose screen-space bounds touch the client rectangle. */
export function idsInRect(x0: number, y0: number, x1: number, y1: number): string[] {
  const { camera, canvas } = editorRuntime;
  if (!camera || !canvas) return [];
  const rect = canvas.getBoundingClientRect();
  const [left, right] = [Math.min(x0, x1), Math.max(x0, x1)];
  const [top, bottom] = [Math.min(y0, y1), Math.max(y0, y1)];
  const out: string[] = [];
  editorRuntime.nodes.forEach((node, id) => {
    if (!node.visible) return;
    const box = selectionBounds([id]);
    if (!box) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, front = false;
    for (let i = 0; i < 8; i += 1) {
      projected.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
      projected.project(camera);
      if (projected.z > 1) continue;
      front = true;
      const sx = rect.left + ((projected.x + 1) / 2) * rect.width;
      const sy = rect.top + ((1 - projected.y) / 2) * rect.height;
      minX = Math.min(minX, sx); maxX = Math.max(maxX, sx);
      minY = Math.min(minY, sy); maxY = Math.max(maxY, sy);
    }
    if (front && maxX >= left && minX <= right && maxY >= top && minY <= bottom) out.push(id);
  });
  return out;
}

/* ───────────── drag a selected object along surfaces (Surface Snapping) ───────────── */

type SurfaceMove = {
  ids: string[];
  starts: Map<string, Vec3>;
  groupId: string | null;
  groupStart: Vec3 | null;
  anchor: Vector3; // selection bounds bottom-center at the start
  half: Vector3; // half size of the selection bounds
  grab: Vector3; // anchor − grab point, horizontal only
  delta: Vector3;
};

let surfaceMove: SurfaceMove | null = null;
const movePlane = new Plane();

/** LMB pressed on an already selected object, then dragged. */
export function beginSurfaceMove(clientX: number, clientY: number): boolean {
  const { selectedIds, level } = useLevelEditorStore.getState();
  const objects = level.objects.filter((o) => selectedIds.includes(o.id) && !o.hidden);
  const box = selectionBounds(objects.map((o) => o.id));
  if (!objects.length || !box || !setRayFromClient(clientX, clientY)) return false;
  if (objects.every(o => o.type === "rocks")) box.min.y = Math.min(...objects.map(o => o.position[1]));
  const anchor = new Vector3((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2);
  const grabHit = firstMeshHit();
  const grabPoint = grabHit?.point ?? anchor.clone();
  const group = selectedGroup(level, selectedIds);
  surfaceMove = {
    ids: objects.map((o) => o.id),
    starts: new Map(objects.map((o) => [o.id, [...o.position] as Vec3])),
    groupId: group?.id ?? null,
    groupStart: group ? ([...group.position] as Vec3) : null,
    anchor,
    half: box.getSize(new Vector3()).multiplyScalar(0.5),
    grab: new Vector3(anchor.x - grabPoint.x, 0, anchor.z - grabPoint.z),
    delta: new Vector3(),
  };
  return true;
}

export function updateSurfaceMove(clientX: number, clientY: number) {
  const m = surfaceMove;
  if (!m) return;
  const { snap } = useLevelEditorStore.getState();
  const target = new Vector3();
  const surface = snap.surfaceOn ? surfaceAt(clientX, clientY, m.ids) : null;
  if (surface && surface.normal.y < 0.7) {
    // a wall: put the selection flat against it
    const n = surface.normal;
    const center = surface.point.clone().add(new Vector3(n.x * m.half.x, 0, n.z * m.half.z));
    center.y = Math.max(surface.point.y - m.half.y, 0) + m.half.y;
    target.set(center.x, center.y - m.half.y, center.z);
    if (Math.abs(n.x) < 0.7) target.x = snapValue(target.x);
    if (Math.abs(n.z) < 0.7) target.z = snapValue(target.z);
  } else if (surface) {
    target.copy(surface.point).add(m.grab);
    target.x = snapValue(target.x);
    target.z = snapValue(target.z);
  } else {
    // no surface snapping: slide on the horizontal plane at the start height
    if (!setRayFromClient(clientX, clientY)) return;
    movePlane.set(new Vector3(0, 1, 0), -m.anchor.y);
    if (!raycaster.ray.intersectPlane(movePlane, tmp)) return;
    target.copy(tmp).add(m.grab);
    target.x = snapValue(target.x);
    target.z = snapValue(target.z);
    target.y = m.anchor.y;
  }
  m.delta.subVectors(target, m.anchor);
  m.starts.forEach((start, id) => {
    editorRuntime.nodes.get(id)?.position.set(start[0] + m.delta.x, start[1] + m.delta.y, start[2] + m.delta.z);
  });
}

export function endSurfaceMove() {
  const m = surfaceMove;
  surfaceMove = null;
  if (!m || m.delta.lengthSq() < 1e-8) return;
  const { level, applyTransforms } = useLevelEditorStore.getState();
  const r = (v: number) => Math.round(v * 10000) / 10000;
  const add = (p: Vec3): Vec3 => [r(p[0] + m.delta.x), r(p[1] + m.delta.y), r(p[2] + m.delta.z)];
  const transforms: Record<string, ObjectTransform> = {};
  m.starts.forEach((start, id) => {
    const o = level.objects.find((x) => x.id === id);
    if (o) transforms[id] = { position: add(start), rotation: o.rotation, scale: o.scale };
  });
  const group = m.groupId ? level.groups?.find((g) => g.id === m.groupId) : undefined;
  applyTransforms(
    transforms,
    group && m.groupStart
      ? { id: group.id, pivot: { position: add(m.groupStart), rotation: group.rotation, scale: group.scale } }
      : undefined,
  );
}

export function surfaceMoving() {
  return surfaceMove !== null;
}
