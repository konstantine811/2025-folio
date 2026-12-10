import { Grid, TransformControls } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Euler, Group, MathUtils, Matrix4, Object3D, Quaternion, Vector3 } from "three";
import type { TransformControls as TransformControlsImpl } from "three-stdlib";
import { editorRuntime } from "../editor-runtime";
import type { LevelObject, Vec3 } from "../level.types";
import { useLevelEditorStore, type ObjectTransform } from "../use-level-editor-store";
import { EditorViewportControls } from "./editor-viewport-controls";
import { LevelLighting } from "./level-lighting";
import {
  GlbModel,
  isShape,
  LevelPointLight,
  LightMarker,
  PlayerStartMarker,
  ShapeMesh,
} from "./level-object-view";

const UNSCALABLE = new Set(["pointLight", "playerStart"]);

const EditorObject = memo(function EditorObject({
  object,
  selected,
  gameView,
}: {
  object: LevelObject;
  selected: boolean;
  gameView: boolean;
}) {
  const register = useCallback(
    (node: Group | null) => {
      if (node) editorRuntime.nodes.set(object.id, node);
      else editorRuntime.nodes.delete(object.id);
    },
    [object.id],
  );

  return (
    <group
      ref={register}
      userData={{ levelId: object.id }}
      position={object.position}
      rotation={object.rotation}
      scale={object.scale}
      visible={!object.hidden}
    >
      {isShape(object) && <ShapeMesh object={object} selected={selected && !gameView} />}
      {object.type === "glb" && <GlbModel asset={object.asset} selected={selected && !gameView} />}
      {object.type === "pointLight" && (
        <>
          <LevelPointLight object={object} />
          {!gameView && <LightMarker object={object} selected={selected} />}
        </>
      )}
      {object.type === "playerStart" && !gameView && <PlayerStartMarker selected={selected} />}
    </group>
  );
});

const startPivot = new Matrix4();
const invStartPivot = new Matrix4();
const deltaMatrix = new Matrix4();
const working = new Matrix4();
const one = new Vector3(1, 1, 1);
const tPos = new Vector3();
const tQuat = new Quaternion();
const tScale = new Vector3();
const tEuler = new Euler();

function SelectionGizmo() {
  const level = useLevelEditorStore((s) => s.level);
  const selectedIds = useLevelEditorStore((s) => s.selectedIds);
  const mode = useLevelEditorStore((s) => s.transformMode);
  const space = useLevelEditorStore((s) => s.space);
  const snap = useLevelEditorStore((s) => s.snap);

  const pivot = useMemo(() => new Object3D(), []);
  const controlsRef = useRef<TransformControlsImpl>(null);
  const starts = useRef(new Map<string, Matrix4>());
  /** ids whose scale must stay 1 (lights, PlayerStart) */
  const unscalable = useRef(new Set<string>());

  const selected = useMemo(
    () => level.objects.filter((o) => selectedIds.includes(o.id) && !o.hidden),
    [level.objects, selectedIds],
  );
  const onlyMarkers = selected.length > 0 && selected.every((o) => UNSCALABLE.has(o.type));
  const onlyPlayerStart = selected.length === 1 && selected[0].type === "playerStart";

  /* place the pivot on the selection whenever it changes (not mid-drag) */
  useLayoutEffect(() => {
    if (editorRuntime.gizmoDragging || !selected.length) return;
    if (selected.length === 1) {
      const o = selected[0];
      pivot.position.set(...o.position);
      pivot.rotation.set(...o.rotation);
      pivot.scale.set(...(UNSCALABLE.has(o.type) ? ([1, 1, 1] as Vec3) : o.scale));
    } else {
      const c = new Vector3();
      selected.forEach((o) => c.add(new Vector3(...o.position)));
      pivot.position.copy(c.divideScalar(selected.length));
      pivot.rotation.set(0, 0, 0);
      pivot.scale.copy(one);
    }
    pivot.updateMatrixWorld(true);
  }, [selected, pivot]);

  // keep the shared ref current on every render…
  useEffect(() => {
    editorRuntime.transformControls = controlsRef.current;
  });
  // …but reset drag state only on unmount. (Resetting it on every re-render
  // broke Alt+drag: creating the copy re-renders mid-drag.)
  useEffect(
    () => () => {
      editorRuntime.transformControls = null;
      editorRuntime.gizmoDragging = false;
    },
    [],
  );

  // also every frame while dragging: covers Alt-copies that mount a frame late
  const applyDragRef = useRef<() => void>(() => {});
  useFrame(() => {
    if (editorRuntime.gizmoDragging && starts.current.size) applyDragRef.current();
  });

  if (!selected.length) return <primitive object={pivot} />;

  const onMouseDown = () => {
    editorRuntime.gizmoDragging = true;
    pivot.updateMatrix();
    startPivot.copy(pivot.matrix);
    invStartPivot.copy(startPivot).invert();
    starts.current.clear();
    unscalable.current.clear();
    selected.forEach((o) => {
      const node = editorRuntime.nodes.get(o.id);
      if (!node) return;
      node.updateMatrix();
      starts.current.set(o.id, node.matrix.clone());
      if (UNSCALABLE.has(o.type)) unscalable.current.add(o.id);
    });
    // Alt + drag (move) → copies are created in place and *they* get dragged (Unreal)
    if (altDown && mode === "translate") {
      const mapping = useLevelEditorStore.getState().duplicateInPlace();
      const next = new Map<string, Matrix4>();
      starts.current.forEach((m, id) => {
        if (mapping[id]) next.set(mapping[id], m);
        else next.set(id, m); // PlayerStart is never copied — it moves as usual
      });
      starts.current = next;
    }
  };

  /** Where an object is right now, computed from the gizmo — no need for its node to be mounted. */
  const currentTransform = (id: string, start: Matrix4): ObjectTransform => {
    working.multiplyMatrices(deltaMatrix, start);
    working.decompose(tPos, tQuat, tScale);
    if (unscalable.current.has(id)) tScale.copy(one);
    tEuler.setFromQuaternion(tQuat);
    const round = (v: number) => Math.round(v * 10000) / 10000;
    return {
      position: [round(tPos.x), round(tPos.y), round(tPos.z)],
      rotation: [round(tEuler.x), round(tEuler.y), round(tEuler.z)],
      scale: [tScale.x, tScale.y, tScale.z].map((v) => round(Math.max(0.01, Math.abs(v)))) as Vec3,
    };
  };

  const onObjectChange = () => {
    if (!editorRuntime.gizmoDragging) return;
    pivot.updateMatrix();
    deltaMatrix.multiplyMatrices(pivot.matrix, invStartPivot);
    starts.current.forEach((start, id) => {
      const node = editorRuntime.nodes.get(id); // a fresh Alt-copy mounts a frame later
      if (!node) return;
      working.multiplyMatrices(deltaMatrix, start);
      working.decompose(node.position, node.quaternion, node.scale);
      if (unscalable.current.has(id)) node.scale.copy(one);
    });
  };

  applyDragRef.current = onObjectChange;

  const onMouseUp = () => {
    if (!editorRuntime.gizmoDragging) return;
    editorRuntime.gizmoDragging = false;
    pivot.updateMatrix();
    deltaMatrix.multiplyMatrices(pivot.matrix, invStartPivot);
    const transforms: Record<string, ObjectTransform> = {};
    starts.current.forEach((start, id) => {
      transforms[id] = currentTransform(id, start);
    });
    starts.current.clear();
    const same = (a: Vec3, b: Vec3) => a.every((v, i) => Math.abs(v - b[i]) < 1e-4);
    const changed = Object.entries(transforms).filter(([id, t]) => {
      const o = useLevelEditorStore.getState().level.objects.find((x) => x.id === id);
      return !o || !same(o.position, t.position) || !same(o.rotation, t.rotation) || !same(o.scale, t.scale);
    });
    if (changed.length) {
      useLevelEditorStore.getState().applyTransforms(Object.fromEntries(changed));
    }
  };

  const effectiveMode = onlyMarkers && mode === "scale" ? "translate" : mode;
  const yOnly = onlyPlayerStart && effectiveMode === "rotate";

  return (
    <>
      <primitive object={pivot} />
      <TransformControls
        ref={controlsRef}
        object={pivot}
        mode={effectiveMode}
        space={selected.length > 1 && effectiveMode === "scale" ? "local" : space}
        size={0.9}
        translationSnap={snap.translateOn ? snap.translate : null}
        rotationSnap={snap.rotateOn ? MathUtils.degToRad(snap.rotateDeg) : null}
        scaleSnap={snap.scaleOn ? snap.scale : null}
        showX={!yOnly}
        showZ={!yOnly}
        onMouseDown={onMouseDown}
        onObjectChange={onObjectChange}
        onMouseUp={onMouseUp}
      />
    </>
  );
}

/* Alt state must be known before TransformControls fires onMouseDown. */
let altDown = false;
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", (e) => (altDown = e.altKey), { capture: true });
}

export function LevelEditorScene() {
  const objects = useLevelEditorStore((s) => s.level.objects);
  const selectedIds = useLevelEditorStore((s) => s.selectedIds);
  const gameView = useLevelEditorStore((s) => s.gameView);

  return (
    <>
      <LevelLighting />
      {!gameView && (
        <Grid
          position={[0, 0.004, 0]}
          infiniteGrid
          cellSize={0.5}
          sectionSize={2}
          fadeDistance={70}
          fadeStrength={1.5}
          cellColor="#5b6475"
          sectionColor="#8892a6"
          cellThickness={0.6}
          sectionThickness={1}
        />
      )}

      {objects.map((object) => (
        <EditorObject
          key={object.id}
          object={object}
          selected={selectedIds.includes(object.id)}
          gameView={gameView}
        />
      ))}

      {!gameView && <SelectionGizmo />}
      <EditorViewportControls />
    </>
  );
}
