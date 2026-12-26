import { useFrame, useThree } from "@react-three/fiber";
import { useEffect } from "react";
import { Vector3 } from "three";
import {
  beginSurfaceMove,
  editorRuntime,
  endSurfaceMove,
  gizmoHovered,
  idsInRect,
  orbitPivot,
  pickAt,
  saveCameraPose,
  updateSurfaceMove,
} from "../editor-runtime";
import { useLevelEditorStore } from "../use-level-editor-store";

/**
 * Unreal-style perspective viewport navigation:
 *  RMB + mouse        look around;  + W/A/S/D/Q/E fly, Shift faster, wheel = fly speed
 *  LMB drag (empty)   move forward/back + turn
 *  LMB click          select (Shift/Ctrl — add/remove); a locked object is only marked in the Outliner
 *  LMB drag selected  slide it over surfaces (Surface Snapping) / along the grid
 *  Ctrl+Alt+LMB drag  box selection (Shift — add)
 *  MMB drag / LMB+RMB pan
 *  Alt + LMB          orbit around selection
 *  Alt + RMB          dolly
 *  Wheel              dolly forward/back
 */

const LOOK = 0.0032;
const PITCH_LIMIT = Math.PI / 2 - 0.02;
const BASE_FLY = 7;

type DragKind = "pending" | "lmb-nav" | "fly" | "orbit" | "pan" | "dolly" | "move" | "marquee";

const forwardOf = (yaw: number, pitch: number, out = new Vector3()) =>
  out.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));

const rightOf = (yaw: number, out = new Vector3()) => out.set(Math.cos(yaw), 0, -Math.sin(yaw));

const clampPitch = (p: number) => Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, p));

const keys = new Set<string>();
const FLY_KEYS = new Set([
  "KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE",
  "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown",
  "ShiftLeft", "ShiftRight",
]);
/** Smoothed camera velocity — accelerates / brakes instead of jumping. */
const velocity = new Vector3();
let lastPoseSave = 0;
const vForward = new Vector3();
const vRight = new Vector3();
const vUp = new Vector3();
const vMove = new Vector3();

const lockedIds = () => useLevelEditorStore.getState().level.objects.filter((o) => o.locked).map((o) => o.id);

export function EditorViewportControls() {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);

  useEffect(() => {
    editorRuntime.camera = camera;
    editorRuntime.canvas = gl.domElement;
    const el = gl.domElement;
    const pose = editorRuntime.pose;

    let drag: {
      kind: DragKind;
      button: number;
      startX: number;
      startY: number;
      pointerId: number;
      pivot?: Vector3;
      /** pressed on an object that is already selected → dragging moves it */
      onSelected?: boolean;
    } | null = null;

    // box-selection rectangle (fixed overlay over the page)
    const marquee = document.createElement("div");
    marquee.style.cssText =
      "position:fixed;display:none;pointer-events:none;z-index:60;border:1px solid #4a80e8;background:rgba(74,128,232,0.12)";
    document.body.appendChild(marquee);
    const showMarquee = (x0: number, y0: number, x1: number, y1: number) => {
      marquee.style.display = "block";
      marquee.style.left = `${Math.min(x0, x1)}px`;
      marquee.style.top = `${Math.min(y0, y1)}px`;
      marquee.style.width = `${Math.abs(x1 - x0)}px`;
      marquee.style.height = `${Math.abs(y1 - y0)}px`;
    };

    const distanceScale = () => useLevelEditorStore.getState().flySpeed;

    const onPointerDown = (e: PointerEvent) => {
      if (drag) return;
      if (e.button === 0 && gizmoHovered()) return; // gizmo owns it (Alt+drag = duplicate)
      editorRuntime.focusTo = null;
      let kind: DragKind | null = null;
      if (e.button === 2) kind = e.altKey ? "dolly" : "fly";
      else if (e.button === 1) kind = "pan";
      else if (e.button === 0) {
        if (e.altKey && (e.ctrlKey || e.metaKey)) kind = "marquee";
        else kind = e.altKey ? "orbit" : "pending";
      }
      if (!kind) return;
      e.preventDefault();
      if (kind === "fly") editorRuntime.rmbHeld = true;
      drag = {
        kind,
        button: e.button,
        startX: e.clientX,
        startY: e.clientY,
        pointerId: e.pointerId,
        pivot: kind === "orbit" || kind === "dolly" ? orbitPivot() : undefined,
        onSelected:
          kind === "pending" &&
          (() => {
            const id = pickAt(e.clientX, e.clientY, lockedIds());
            return !!id && useLevelEditorStore.getState().selectedIds.includes(id);
          })(),
      };
      el.setPointerCapture(e.pointerId);
      el.style.cursor = kind === "pending" || kind === "marquee" ? "default" : "none";
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!drag || editorRuntime.gizmoDragging) return;
      const dx = e.movementX;
      const dy = e.movementY;

      // LMB + RMB together → pan (Unreal)
      if ((e.buttons & 3) === 3 && drag.kind !== "pan" && drag.kind !== "move" && drag.kind !== "marquee") {
        drag.kind = "pan";
        editorRuntime.rmbHeld = false;
      }

      switch (drag.kind) {
        case "pending": {
          if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 4) {
            if (drag.onSelected && beginSurfaceMove(drag.startX, drag.startY)) {
              drag.kind = "move";
              el.style.cursor = "grabbing";
              updateSurfaceMove(e.clientX, e.clientY);
            } else {
              drag.kind = "lmb-nav";
              el.style.cursor = "none";
            }
          }
          break;
        }
        case "move": {
          updateSurfaceMove(e.clientX, e.clientY);
          break;
        }
        case "marquee": {
          showMarquee(drag.startX, drag.startY, e.clientX, e.clientY);
          break;
        }
        case "lmb-nav": {
          pose.yaw -= dx * LOOK;
          const flat = vForward.set(-Math.sin(pose.yaw), 0, -Math.cos(pose.yaw));
          pose.position.addScaledVector(flat, -dy * 0.04 * distanceScale());
          break;
        }
        case "fly": {
          pose.yaw -= dx * LOOK;
          pose.pitch = clampPitch(pose.pitch - dy * LOOK);
          break;
        }
        case "orbit": {
          const pivot = drag.pivot!;
          const radius = pose.position.distanceTo(pivot);
          pose.yaw -= dx * 0.005;
          pose.pitch = clampPitch(pose.pitch - dy * 0.005);
          forwardOf(pose.yaw, pose.pitch, vForward);
          pose.position.copy(pivot).addScaledVector(vForward, -radius);
          break;
        }
        case "pan": {
          const k = 0.012 * distanceScale();
          rightOf(pose.yaw, vRight);
          forwardOf(pose.yaw, pose.pitch, vForward);
          vUp.crossVectors(vRight, vForward).normalize();
          pose.position.addScaledVector(vRight, -dx * k).addScaledVector(vUp, dy * k);
          break;
        }
        case "dolly": {
          forwardOf(pose.yaw, pose.pitch, vForward);
          pose.position.addScaledVector(vForward, (dx - dy) * 0.03 * distanceScale());
          break;
        }
      }
    };

    const endDrag = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.pointerId) return;
      if (drag.kind === "pending" && e.button === 0) {
        const locked = lockedIds();
        const id = pickAt(e.clientX, e.clientY, locked);
        const additive = e.shiftKey || e.ctrlKey || e.metaKey;
        const store = useLevelEditorStore.getState();
        store.select(id, additive);
        // the click went through a locked object: show which row it is
        const front = locked.length ? pickAt(e.clientX, e.clientY) : null;
        if (front && front !== id) store.mark(front, additive);
      }
      if (drag.kind === "move") endSurfaceMove();
      if (drag.kind === "marquee") {
        marquee.style.display = "none";
        const ids = idsInRect(drag.startX, drag.startY, e.clientX, e.clientY);
        const store = useLevelEditorStore.getState();
        if (ids.length || !e.shiftKey) store.selectMany(ids, e.shiftKey);
      }
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      el.style.cursor = "";
      editorRuntime.rmbHeld = false;
      drag = null;
      saveCameraPose();
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const store = useLevelEditorStore.getState();
      if (editorRuntime.rmbHeld) {
        store.setFlySpeed(store.flySpeed * (e.deltaY < 0 ? 1.25 : 0.8));
        return;
      }
      editorRuntime.focusTo = null;
      forwardOf(pose.yaw, pose.pitch, vForward);
      pose.position.addScaledVector(vForward, -Math.sign(e.deltaY) * 1.2 * store.flySpeed);
      saveCameraPose();
    };

    const onContextMenu = (e: Event) => e.preventDefault();
    const onKeyDown = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const tag = t?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || t?.isContentEditable) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return; // Ctrl+D, Ctrl+S… are editor commands
      if (!FLY_KEYS.has(e.code)) return;
      if (e.code.startsWith("Arrow") || e.code.startsWith("Page")) e.preventDefault();
      editorRuntime.focusTo = null;
      keys.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => keys.delete(e.code);
    const onBlur = () => {
      keys.clear();
      editorRuntime.rmbHeld = false;
    };

    el.addEventListener("pointerdown", onPointerDown);
    el.addEventListener("pointermove", onPointerMove);
    el.addEventListener("pointerup", endDrag);
    el.addEventListener("pointercancel", endDrag);
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("pointerup", endDrag);
      el.removeEventListener("pointercancel", endDrag);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      el.style.cursor = "";
      editorRuntime.rmbHeld = false;
      marquee.remove();
      saveCameraPose();
    };
  }, [camera, gl]);

  useFrame((_, delta) => {
    const pose = editorRuntime.pose;
    const dt = Math.min(delta, 0.05);

    // WASD/QE (or arrows, PageUp/PageDown) fly — with or without RMB held
    forwardOf(pose.yaw, pose.pitch, vForward);
    rightOf(pose.yaw, vRight);
    vMove.set(0, 0, 0);
    if (keys.has("KeyW") || keys.has("ArrowUp")) vMove.add(vForward);
    if (keys.has("KeyS") || keys.has("ArrowDown")) vMove.sub(vForward);
    if (keys.has("KeyD") || keys.has("ArrowRight")) vMove.add(vRight);
    if (keys.has("KeyA") || keys.has("ArrowLeft")) vMove.sub(vRight);
    if (keys.has("KeyE") || keys.has("PageUp")) vMove.y += 1;
    if (keys.has("KeyQ") || keys.has("PageDown")) vMove.y -= 1;
    if (vMove.lengthSq() > 0) {
      const boost = keys.has("ShiftLeft") || keys.has("ShiftRight") ? 3 : 1;
      vMove.normalize().multiplyScalar(BASE_FLY * useLevelEditorStore.getState().flySpeed * boost);
    }
    // ease toward target velocity: ~0.1 s to reach speed, a bit faster to stop
    const rate = vMove.lengthSq() > 0 ? 14 : 18;
    velocity.lerp(vMove, 1 - Math.exp(-rate * dt));
    if (velocity.lengthSq() > 1e-6) {
      pose.position.addScaledVector(velocity, dt);
      const now = performance.now();
      if (now - lastPoseSave > 500) {
        lastPoseSave = now;
        saveCameraPose();
      }
    } else {
      velocity.set(0, 0, 0);
    }

    if (editorRuntime.focusTo) {
      pose.position.lerp(editorRuntime.focusTo, 1 - Math.exp(-12 * dt));
      if (pose.position.distanceToSquared(editorRuntime.focusTo) < 1e-4) {
        editorRuntime.focusTo = null;
        saveCameraPose();
      }
    }

    camera.position.copy(pose.position);
    camera.rotation.set(pose.pitch, pose.yaw, 0, "YXZ");
  });

  return null;
}
