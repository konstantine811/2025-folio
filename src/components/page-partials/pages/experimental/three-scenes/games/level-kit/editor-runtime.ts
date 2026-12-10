import {
  Box3,
  Camera,
  Group,
  Mesh,
  Object3D,
  Plane,
  Raycaster,
  Sphere,
  Vector2,
  Vector3,
} from "three";
import type { TransformControls as TransformControlsImpl } from "three-stdlib";
import { bottomOffset, contentItemByKey, createObject } from "./level-objects";
import type { Vec3 } from "./level.types";
import { useLevelEditorStore, type ObjectTransform } from "./use-level-editor-store";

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
};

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

export function pickAt(clientX: number, clientY: number): string | null {
  if (!setRayFromClient(clientX, clientY)) return null;
  return idOf(firstMeshHit()?.object ?? null);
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
      ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld)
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

/** Content Browser → viewport. Drops on the surface under the point. */
export function placeContentAt(key: string, clientX: number, clientY: number) {
  const item = contentItemByKey(key);
  if (!item) return;
  const partial = item.make();
  const surface = surfaceAt(clientX, clientY);
  const position = new Vector3(0, 0, 0);
  if (surface) {
    const { point, normal } = surface;
    const [sx, , sz] = partial.scale;
    const extent =
      Math.abs(normal.x) * (sx / 2) +
      Math.abs(normal.y) * bottomOffset(partial) +
      Math.abs(normal.z) * (sz / 2);
    position.copy(point).addScaledVector(normal, extent);
    position.x = snapValue(position.x);
    position.z = snapValue(position.z);
  }
  useLevelEditorStore.getState().addObject(createObject(partial, position.toArray() as Vec3));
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

/** F — frame the selection (or the whole level). */
export function focusSelection() {
  const { selectedIds, level } = useLevelEditorStore.getState();
  const ids = selectedIds.length ? selectedIds : level.objects.map((o) => o.id);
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
  selectedIds.forEach((id) => {
    const node = editorRuntime.nodes.get(id);
    const object = level.objects.find((o) => o.id === id);
    if (!node || !object) return;
    node.updateWorldMatrix(true, true);
    const box = new Box3().setFromObject(node);
    if (box.isEmpty()) return;
    const center = box.getCenter(new Vector3());
    raycaster.set(new Vector3(center.x, box.min.y + 0.02, center.z), new Vector3(0, -1, 0));
    const hit = firstMeshHit(selectedIds);
    let dy = 0;
    if (hit) dy = hit.point.y - box.min.y;
    else if (box.min.y > 0) dy = -box.min.y;
    if (Math.abs(dy) < 1e-4) return;
    transforms[id] = {
      position: [object.position[0], object.position[1] + dy, object.position[2]],
      rotation: object.rotation,
      scale: object.scale,
    };
  });
  if (Object.keys(transforms).length) applyTransforms(transforms);
}
