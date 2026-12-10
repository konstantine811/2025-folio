import { Edges, useGLTF } from "@react-three/drei";
import { Suspense, useMemo } from "react";
import { Box3, BoxGeometry, BufferGeometry, Float32BufferAttribute, Mesh, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { LevelObject } from "../level.types";

export const SELECTION_COLOR = "#ffa53a";

/* ---------- unit geometries (fit in a 1×1×1 box centered at origin) ---------- */

let rampGeometry: BufferGeometry | null = null;
/** Wedge: low edge at +Z, high edge at -Z. */
function getRampGeometry() {
  if (rampGeometry) return rampGeometry;
  const A = [-0.5, -0.5, 0.5], B = [0.5, -0.5, 0.5], C = [0.5, -0.5, -0.5];
  const D = [-0.5, -0.5, -0.5], E = [-0.5, 0.5, -0.5], F = [0.5, 0.5, -0.5];
  const tris = [A, D, C, A, C, B, D, E, F, D, F, C, A, B, F, A, F, E, A, E, D, B, C, F];
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(tris.flat(), 3));
  geometry.computeVertexNormals();
  rampGeometry = geometry;
  return geometry;
}

const stairsCache = new Map<number, BufferGeometry>();
/** Steps rising toward -Z, same footprint as the ramp. */
function getStairsGeometry(steps: number) {
  const n = Math.max(2, Math.min(40, Math.round(steps)));
  const cached = stairsCache.get(n);
  if (cached) return cached;
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < n; i += 1) {
    const h = (i + 1) / n;
    const part = new BoxGeometry(1, h, 1 / n);
    part.translate(0, -0.5 + h / 2, 0.5 - (i + 0.5) / n);
    parts.push(part);
  }
  const merged = mergeGeometries(parts) ?? parts[0];
  stairsCache.set(n, merged);
  return merged;
}

function ShapeGeometry({ object }: { object: LevelObject }) {
  switch (object.type) {
    case "cylinder":
      return <cylinderGeometry args={[0.5, 0.5, 1, 32]} />;
    case "sphere":
      return <sphereGeometry args={[0.5, 32, 16]} />;
    case "ramp":
      return <primitive object={getRampGeometry()} attach="geometry" />;
    case "stairs":
      return <primitive object={getStairsGeometry(object.steps ?? 8)} attach="geometry" />;
    default:
      return <boxGeometry args={[1, 1, 1]} />;
  }
}

export function isShape(object: LevelObject) {
  return ["box", "cylinder", "sphere", "ramp", "stairs"].includes(object.type);
}

/** A primitive shape in unit space; parent applies the scale. */
export function ShapeMesh({ object, selected = false }: { object: LevelObject; selected?: boolean }) {
  return (
    <mesh castShadow receiveShadow>
      <ShapeGeometry object={object} />
      <meshStandardMaterial color={object.color ?? "#a5b4fc"} roughness={0.8} metalness={0.05} />
      {selected && <Edges color={SELECTION_COLOR} threshold={20} renderOrder={10} />}
    </mesh>
  );
}

/* ---------- GLB models: re-centered so the origin is at the bottom center ---------- */

function GlbModelInner({ asset, selected }: { asset: string; selected: boolean }) {
  const { scene } = useGLTF(asset);
  const { model, size } = useMemo(() => {
    const clone = scene.clone(true);
    clone.traverse((child) => {
      if ((child as Mesh).isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    const box = new Box3().setFromObject(clone);
    const s = box.getSize(new Vector3());
    const c = box.getCenter(new Vector3());
    clone.position.set(-c.x, -box.min.y, -c.z);
    return { model: clone, size: s };
  }, [scene]);

  return (
    <>
      <primitive object={model} />
      {selected && (
        <mesh position={[0, size.y / 2, 0]} raycast={() => null}>
          <boxGeometry args={[size.x, size.y, size.z]} />
          <meshBasicMaterial visible={false} />
          <Edges color={SELECTION_COLOR} />
        </mesh>
      )}
    </>
  );
}

export function GlbModel({ asset, selected = false }: { asset?: string; selected?: boolean }) {
  if (!asset) return null;
  return (
    <Suspense
      fallback={
        <mesh position={[0, 0.5, 0]}>
          <boxGeometry args={[1, 1, 1]} />
          <meshBasicMaterial color="#64748b" wireframe />
        </mesh>
      }
    >
      <GlbModelInner asset={asset} selected={selected} />
    </Suspense>
  );
}

/* ---------- lights ---------- */

export function LevelPointLight({ object }: { object: LevelObject }) {
  return (
    <pointLight
      color={object.color ?? "#ffffff"}
      intensity={object.intensity ?? 8}
      distance={object.distance ?? 12}
      decay={2}
    />
  );
}

/* ---------- editor-only markers ---------- */

export function LightMarker({ object, selected }: { object: LevelObject; selected: boolean }) {
  return (
    <>
      <mesh>
        <sphereGeometry args={[0.18, 16, 8]} />
        <meshBasicMaterial color={object.color ?? "#ffffff"} />
        {selected && <Edges color={SELECTION_COLOR} />}
      </mesh>
      {selected && (
        <mesh raycast={() => null}>
          <sphereGeometry args={[object.distance ?? 12, 24, 12]} />
          <meshBasicMaterial color={object.color ?? "#ffffff"} wireframe transparent opacity={0.06} />
        </mesh>
      )}
    </>
  );
}

export function PlayerStartMarker({ selected }: { selected: boolean }) {
  const color = selected ? SELECTION_COLOR : "#38bdf8";
  return (
    <group>
      <mesh position={[0, 0.9, 0]}>
        <capsuleGeometry args={[0.35, 1.1, 4, 12]} />
        <meshBasicMaterial color={color} transparent opacity={0.35} depthWrite={false} />
      </mesh>
      <mesh position={[0, 0.9, 0.55]} rotation={[Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.16, 0.35, 12]} />
        <meshBasicMaterial color={color} />
      </mesh>
      <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
        <ringGeometry args={[0.42, 0.5, 32]} />
        <meshBasicMaterial color={color} />
      </mesh>
    </group>
  );
}
