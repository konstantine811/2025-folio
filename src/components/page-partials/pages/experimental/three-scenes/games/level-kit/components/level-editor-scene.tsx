import { useRoofs } from "../landscape/roofs";
import { TransformControls } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Box3, Box3Helper, Color, Euler, Group, MathUtils, Matrix4, Mesh, Object3D, Quaternion, Vector3 } from "three";
import type { TransformControls as TransformControlsImpl } from "three-stdlib";
import { boundsOf, collectVertices, editorRuntime, nearestVertex, otherIds } from "../editor-runtime";
import { RockGroundContext } from "../landscape/use-rock-ground";
import { RockMesh } from "../landscape/rock-mesh";
import { ExpeditionBeacon } from "./expedition-beacon";
import { selectedGroup } from "../level-groups";
import type { LevelObject, Vec3 } from "../level.types";
import { useLevelEditorStore, type ObjectTransform } from "../use-level-editor-store";
import { EditorDesert } from "../landscape/desert-mesh";
import { isHeightfield } from "../landscape/desert";
import { EditorViewportControls } from "./editor-viewport-controls";
import { ArahRuins } from "./arah-ruins";
import { GreenhouseCanopy } from "../greenhouse/canopy";
import { GreenhouseOutland, LandmarkMesh, useDepthsView } from "../greenhouse/outland";
import { DEPTH_LANDMARKS, isBunkerPart, isProp } from "../greenhouse/landmarks";
import { PropView } from "../greenhouse/prop-view";
import { Details as GreenhouseDetails } from "../greenhouse/details";
import { EditorGrid } from "./editor-grid";
import { DeformableBounds, DeformableSurface } from "./deformable-surface";
import {
  GlbModel,
  isShape,
  LevelPointLight,
  LightMarker,
  PlayerStartMarker,
  SELECTION_COLOR,
  SelectionEdges,
  ShapeMesh,
} from "./level-object-view";
import { foundryYaw } from "../foundry-shape";
import { Foundry, Banner } from "./foundry";
import { WeaponRackModel } from "./weapon-rack";
import { RACK } from "../weapon-rack";
import { EnemyMarker } from "../enemies/enemy-marker";
import { OutlinerMarks } from "./outliner-marks";

// Brings physics and the textures of the bunker, so it waits for the first visit.
const BunkerPreview = lazy(() => import("../greenhouse/bunker-preview"));

const UNSCALABLE = new Set(["pointLight", "playerStart", "foundry", "enemy", "weaponRack"]);

/** The gorge stays out of the plan seen from above, the hills out of the gorge. */
function placed({ landmark }: LevelObject, below: boolean) {
  if (!landmark || landmark === "barrel") return true;
  return below ? isProp(landmark) || DEPTH_LANDMARKS.includes(landmark) : !isProp(landmark);
}

const EditorObject = memo(function EditorObject({
  object,
  selected,
  gameView,
  gorge = false,
  dressed = false,
}: {
  object: LevelObject;
  selected: boolean;
  gameView: boolean;
  /** Landmarks only: the camera is in the gorge under the greenhouse. */
  gorge?: boolean;
  /** The bunker preview shows this part as in Play. It stays here to be picked. */
  dressed?: boolean;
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
      // deformable layers are axis aligned (their depth camera is)
      rotation={object.type === "deformable" ? NO_ROTATION : object.type === "foundry" ? [0, foundryYaw(object.rotation), 0] : object.rotation}
      scale={object.scale}
      visible={!object.hidden && placed(object, gorge)}
    >
      {object.type === "deformable" && (
        <>
          <DeformableSurface object={object} />
          <DeformableBounds selected={selected && !gameView} />
        </>
      )}
      {object.type === "rocks" && <RockMesh object={object} selected={selected && !gameView} />}
      {object.type === "beacon" && <ExpeditionBeacon />}
      {isHeightfield(object) && <EditorDesert object={object} selected={selected && !gameView} />}
      {isShape(object) && <group visible={!dressed}>
        {object.greenhouse!=="hoist" && <ShapeMesh object={object} selected={selected && !dressed && !gameView} />}
        {object.greenhouse && <GreenhouseDetails object={object} editor />}
      </group>}
      {dressed && selected && !gameView && isShape(object) && <SelectionBox />}
      {object.type === "foundry" && <Foundry object={object} selected={selected && !gameView} />}
      {object.type === "banner" && <Banner />}
      {object.type === "weaponRack" && <EditorRack selected={selected && !gameView} />}
      {isProp(object.landmark) ? <PropView object={object} selected={selected && !gameView} below={gorge} dressed={dressed} />
        : object.type === "landmark" && <LandmarkMesh landmark={object.landmark} variant={object.variant} color={object.color} selected={selected && !gameView} gorge={gorge} />}
      {object.type === "glb" && <GlbModel asset={object.asset} selected={selected && !gameView} ground={!object.pickup && object.physics !== "dynamic"} />}
      {object.type === "pointLight" && (
        <>
          {!dressed && <LevelPointLight object={object} />}
          {!gameView && <LightMarker object={object} selected={selected} />}
        </>
      )}
      {object.type === "playerStart" && !gameView && <PlayerStartMarker selected={selected} />}
      {object.type === "enemy" && !gameView && <EnemyMarker object={object} selected={selected} selectionColor={SELECTION_COLOR} />}
    </group>
  );
});

function EditorRack({ selected }: { selected: boolean }) {
  return <>
    <WeaponRackModel />
    {selected && <group position-y={RACK.height / 2} scale={[RACK.width, RACK.height, RACK.depth]}><SelectionBox /></group>}
  </>;
}

/** Outline of a unit block whose own faces are not drawn. */
function SelectionBox() {
  return <mesh raycast={() => {}}>
    <boxGeometry />
    <meshBasicMaterial visible={false} />
    <SelectionEdges />
  </mesh>;
}

const NO_ROTATION: Vec3 = [0, 0, 0];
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
  const scaleOneSided = useLevelEditorStore((s) => s.scaleOneSided);

  const pivot = useMemo(() => new Object3D(), []);
  const controlsRef = useRef<TransformControlsImpl>(null);
  const starts = useRef(new Map<string, Matrix4>());
  /** group being dragged (its pivot is saved with the members) */
  const dragGroupId = useRef<string | null>(null);
  /** ids whose scale must stay 1 (lights, PlayerStart) */
  const unscalable = useRef(new Set<string>());
  /** vertex snap (V): the selection's vertices at drag start, and the pivot start */
  const sourceVertices = useRef<Float32Array | null>(null);
  const pivotStart = useRef(new Vector3());
  const altCopied = useRef(false);
  /** one-sided scale: per dragged axis, its world direction and the selection extent along it */
  const scaleSides = useRef<{ index: 0 | 1 | 2; dir: Vector3; min: number; max: number; s0: number; sign: number }[]>([]);

  const selected = useMemo(
    () => level.objects.filter((o) => selectedIds.includes(o.id) && !o.hidden),
    [level.objects, selectedIds],
  );
  const group = useMemo(() => selectedGroup(level, selectedIds), [level, selectedIds]);
  const onlyMarkers = selected.length > 0 && selected.every((o) => UNSCALABLE.has(o.type));
  const yawOnly = selected.some(o => o.type === "foundry") || (selected.length === 1 && selected[0].type === "playerStart");

  /* place the pivot on the selection whenever it changes (not mid-drag) */
  useLayoutEffect(() => {
    if (editorRuntime.gizmoDragging || !selected.length) return;
    if (group) {
      // a group: the gizmo sits on its own pivot, with its rotation and scale
      pivot.position.set(...group.position);
      pivot.rotation.set(...group.rotation);
      pivot.scale.set(...group.scale);
    } else if (selected.length === 1) {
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
  }, [selected, group, pivot]);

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
    dragGroupId.current = group?.id ?? null;
    pivotStart.current.copy(pivot.position);
    altCopied.current = false;
    sourceVertices.current = mode === "translate" ? collectVertices(selected.map((o) => o.id)) : null;
    scaleSides.current = [];
    const tc = controlsRef.current as unknown as { axis: string | null; pointStart: Vector3 } | null;
    if (mode === "scale" && scaleOneSided && tc?.axis && tc.axis !== "XYZ") {
      const verts = collectVertices(selected.map((o) => o.id));
      (["X", "Y", "Z"] as const).forEach((letter, index) => {
        if (!tc.axis!.includes(letter)) return;
        const dir = new Vector3().setComponent(index, 1).applyQuaternion(pivot.quaternion);
        let min = Infinity;
        let max = -Infinity;
        for (let i = 0; i < verts.length; i += 3) {
          const d =
            (verts[i] - pivot.position.x) * dir.x +
            (verts[i + 1] - pivot.position.y) * dir.y +
            (verts[i + 2] - pivot.position.z) * dir.z;
          min = Math.min(min, d);
          max = Math.max(max, d);
        }
        if (!Number.isFinite(min)) return;
        scaleSides.current.push({
          index: index as 0 | 1 | 2,
          dir,
          min,
          max,
          s0: pivot.scale.getComponent(index) || 1,
          // the handle that was grabbed: grow toward it
          sign: tc.pointStart.dot(dir) >= 0 ? 1 : -1,
        });
      });
    }
    selected.forEach((o) => {
      const node = editorRuntime.nodes.get(o.id);
      if (!node) return;
      node.updateMatrix();
      starts.current.set(o.id, node.matrix.clone());
      if (UNSCALABLE.has(o.type)) unscalable.current.add(o.id);
    });
    // Alt + drag (move) → copies are created in place and *they* get dragged (Unreal)
    if (altDown && mode === "translate") {
      const { objects: mapping, groups: groupMapping } = useLevelEditorStore.getState().duplicateInPlace();
      if (dragGroupId.current) dragGroupId.current = groupMapping[dragGroupId.current] ?? null;
      const next = new Map<string, Matrix4>();
      starts.current.forEach((m, id) => {
        if (mapping[id]) next.set(mapping[id], m);
        else next.set(id, m); // PlayerStart is never copied — it moves as usual
      });
      starts.current = next;
      altCopied.current = true;
    }
  };

  /** One-sided scale: shift the pivot so the face opposite the dragged side stays put (Ctrl — the other way). */
  const oneSidedScale = () => {
    if (mode !== "scale" || !scaleSides.current.length) return;
    pivot.position.copy(pivotStart.current);
    scaleSides.current.forEach(({ index, dir, min, max, s0, sign }) => {
      const k = pivot.scale.getComponent(index) / s0;
      const growSign = editorRuntime.modHeld ? -sign : sign;
      const fixedFace = growSign > 0 ? min : max;
      pivot.position.addScaledVector(dir, fixedFace * (1 - k));
    });
  };

  /** Hold V: move so the selection vertex nearest to the target vertex under the cursor lands on it. */
  const vertexSnap = () => {
    const src = sourceVertices.current;
    if (!editorRuntime.vHeld || mode !== "translate" || !src?.length) {
      editorRuntime.snapMarker = null;
      return;
    }
    const exclude = [...starts.current.keys()];
    const target = nearestVertex(otherIds(exclude), editorRuntime.pointer.x, editorRuntime.pointer.y);
    if (!target) {
      editorRuntime.snapMarker = null;
      return;
    }
    const d = tPos.subVectors(pivot.position, pivotStart.current);
    let best = Infinity;
    let bx = 0, by = 0, bz = 0;
    for (let i = 0; i < src.length; i += 3) {
      const x = src[i] + d.x, y = src[i + 1] + d.y, z = src[i + 2] + d.z;
      const dist = (x - target.x) ** 2 + (y - target.y) ** 2 + (z - target.z) ** 2;
      if (dist < best) {
        best = dist;
        bx = x; by = y; bz = z;
      }
    }
    pivot.position.x += target.x - bx;
    pivot.position.y += target.y - by;
    pivot.position.z += target.z - bz;
    editorRuntime.snapMarker = target;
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
    vertexSnap();
    oneSidedScale();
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
    editorRuntime.snapMarker = null;
    sourceVertices.current = null;
    scaleSides.current = [];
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
    // the dragged group keeps its pivot where the gizmo left it
    const groupUpdate = dragGroupId.current
      ? {
          id: dragGroupId.current,
          pivot: (() => {
            pivot.updateMatrix();
            pivot.matrix.decompose(tPos, tQuat, tScale);
            tEuler.setFromQuaternion(tQuat);
            const r = (v: number) => Math.round(v * 10000) / 10000;
            return {
              position: [r(tPos.x), r(tPos.y), r(tPos.z)] as Vec3,
              rotation: [r(tEuler.x), r(tEuler.y), r(tEuler.z)] as Vec3,
              scale: [tScale.x, tScale.y, tScale.z].map((v) => r(Math.max(0.01, Math.abs(v)))) as Vec3,
            };
          })(),
        }
      : undefined;
    dragGroupId.current = null;
    if (changed.length) {
      useLevelEditorStore.getState().applyTransforms(Object.fromEntries(changed), groupUpdate);
    }
    // Alt+drag copy: Ctrl+D now repeats this offset
    if (altCopied.current) {
      const r = (v: number) => Math.round(v * 10000) / 10000;
      const o = tPos.subVectors(pivot.position, pivotStart.current);
      useLevelEditorStore.getState().setDuplicateOffset(o.lengthSq() > 1e-8 ? [r(o.x), r(o.y), r(o.z)] : null);
    }
    altCopied.current = false;
  };

  const effectiveMode = onlyMarkers && mode === "scale" ? "translate" : mode;
  const yOnly = yawOnly && effectiveMode === "rotate";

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

/** Frame around the selected group (follows the members while dragging). */
function GroupBounds() {
  const level = useLevelEditorStore((s) => s.level);
  const selectedIds = useLevelEditorStore((s) => s.selectedIds);
  const group = useMemo(() => selectedGroup(level, selectedIds), [level, selectedIds]);
  const helper = useMemo(() => {
    const h = new Box3Helper(new Box3(), new Color("#38bdf8"));
    h.raycast = () => {};
    return h;
  }, []);
  useEffect(() => () => helper.dispose(), [helper]);

  useFrame(() => {
    if (!group) return;
    const box = boundsOf(selectedIds);
    helper.visible = !!box;
    if (box) helper.box.copy(box).expandByScalar(0.04);
  });

  if (!group) return null;
  return <primitive object={helper} />;
}

/* Alt state must be known before TransformControls fires onMouseDown. */
let altDown = false;
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", (e) => (altDown = e.altKey), { capture: true });
}

/** Marker on the vertex the selection is snapped to (V). */
function VertexSnapMarker() {
  const ref = useRef<Mesh>(null);
  useFrame(({ camera }) => {
    const mesh = ref.current;
    if (!mesh) return;
    const p = editorRuntime.snapMarker;
    mesh.visible = !!p;
    if (p) {
      mesh.position.copy(p);
      mesh.scale.setScalar(camera.position.distanceTo(p) * 0.012);
    }
  });
  return (
    <mesh ref={ref} visible={false} renderOrder={20} raycast={() => {}}>
      <sphereGeometry args={[1, 12, 8]} />
      <meshBasicMaterial color="#facc15" depthTest={false} depthWrite={false} transparent />
    </mesh>
  );
}

/** Content Browser drag: ghost of the item where it would land. */
function ContentPreview() {
  const [object, setObject] = useState<LevelObject | null>(null);
  const ref = useRef<Group>(null);
  useFrame(() => {
    const preview = editorRuntime.preview;
    const next = preview?.object ?? null;
    if (next !== object) setObject(next);
    if (preview && ref.current) ref.current.position.copy(preview.position);
  }, -0.5);
  if (!object) return null;
  return (
    <group ref={ref} rotation={object.rotation} scale={object.scale}>
      {object.type === "rocks" && <RockMesh object={object} selected />}
      {object.type === "beacon" && <ExpeditionBeacon />}
      {/* A surface being previewed must not lift existing debris. */}
      <RockGroundContext.Provider value={null}>
        {isHeightfield(object) && <EditorDesert object={object} selected />}
        {isShape(object) && <ShapeMesh object={object} selected />}
        {object.type === "foundry" && <Foundry object={object} selected />}
        {object.type === "banner" && <Banner />}
        {object.type === "weaponRack" && <WeaponRackModel />}
        {object.type === "glb" && <GlbModel asset={object.asset} selected />}
        {object.type === "pointLight" && <LightMarker object={object} selected />}
        {object.type === "deformable" && <DeformableBounds selected />}
      </RockGroundContext.Provider>
    </group>
  );
}

export function LevelEditorScene() {
  const greenhouse = useLevelEditorStore(s => s.level.scenery === "greenhouse");
  const ruins = useLevelEditorStore(s => s.level.scenery === "arah" || s.level.id === "arah");
  const objects = useLevelEditorStore((s) => s.level.objects);
  const selectedIds = useLevelEditorStore((s) => s.selectedIds);
  const gameView = useLevelEditorStore((s) => s.gameView);
  const snap = useLevelEditorStore((s) => s.snap);
  const level = useLevelEditorStore((s) => s.level);
  useRoofs(objects);
  const below = useDepthsView(greenhouse, objects);
  const [visited, setVisited] = useState(false);
  if (below && !visited) setVisited(true);
  // The grey plan stays until the finished rooms have loaded.
  const [furnished, setFurnished] = useState(false);
  const onFurnished = useCallback(() => setFurnished(true), []);
  const dressed = below && furnished && greenhouse;
  // the grid shows the move snap step (Unreal)
  const cell = snap.translateOn ? Math.max(0.1, snap.translate) : 0.5;
  const section = cell < 0.25 ? 1 : cell * 4;

  return (
    <>
      {!gameView && (
        <EditorGrid
          cellSize={cell}
          sectionSize={section}
          fadeDistance={70}
          cellColor="#5b6475"
          sectionColor="#8892a6"
          cellThickness={0.6}
          sectionThickness={1}
        />
      )}

      {/* snowDeformers: these meshes dig into snow / sand */}
      <group userData={{ snowDeformers: true }}>
        {ruins && <ArahRuins editor />}
        {greenhouse && <group visible={!below}>
          <GreenhouseCanopy editor={!gameView} />
          <GreenhouseOutland />
        </group>}
        {objects.map((object) => (
          <EditorObject
            key={object.id}
            object={object}
            selected={selectedIds.includes(object.id)}
            gameView={gameView}
            gorge={below && object.type === "landmark"}
            dressed={dressed && (isBunkerPart(object) || object.landmark === "barrel")}
          />
        ))}
        {visited && greenhouse && <Suspense fallback={null}><BunkerPreview level={level} shown={below} onReady={onFurnished} /></Suspense>}
      </group>

      {!gameView && <SelectionGizmo />}
      {!gameView && <GroupBounds />}
      {!gameView && <OutlinerMarks />}
      <VertexSnapMarker />
      <ContentPreview />
      <EditorViewportControls />
    </>
  );
}
