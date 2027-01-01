import { BLOCKOUT } from "../blockout";
import { useGLTF } from "@react-three/drei";
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AdditiveBlending,
  Box3,
  BoxGeometry,
  BufferGeometry,
  EdgesGeometry,
  Float32BufferAttribute,
  Group,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { LineSegments2 } from "three/examples/jsm/lines/webgpu/LineSegments2.js";
import { Line2NodeMaterial, SpriteNodeMaterial } from "three/webgpu";
import { color as tslColor, mix, smoothstep, uv, vec3 } from "three/tsl";
import { useGroundMesh, useGroundModel } from "../landscape/use-rock-ground";
import { gridMaterial } from "../grid-material";
import { rustMaterial } from "../landscape/rust-material";
import type { LevelObject } from "../level.types";

export const SELECTION_COLOR = "#22ff66";

const edgeMaterials = {
  front: new Line2NodeMaterial({ color: SELECTION_COLOR, linewidth: 3.5 }),
  through: new Line2NodeMaterial({
    color: SELECTION_COLOR,
    linewidth: 1.5,
    transparent: true,
    opacity: 0.35,
    depthTest: false,
    depthWrite: false,
  }),
};

/**
 * Selection outline: thick bright edges, plus a faint copy drawn through
 * other geometry so a selected object stays findable behind walls (Unreal).
 * Mount it inside the mesh it outlines (reads the parent's geometry), like
 * drei's <Edges> — rebuilt with WebGPU fat lines.
 */
export function SelectionEdges({ threshold = 15 }: { threshold?: number }) {
  const ref = useRef<Group>(null);
  const [lines, setLines] = useState<LineSegments2[] | null>(null);

  useLayoutEffect(() => {
    const parent = ref.current?.parent as Mesh | null;
    if (!parent?.geometry) return;
    const geometry = new LineSegmentsGeometry().fromEdgesGeometry(new EdgesGeometry(parent.geometry, threshold));
    const front = new LineSegments2(geometry, edgeMaterials.front);
    front.renderOrder = 10;
    const through = new LineSegments2(geometry, edgeMaterials.through);
    through.renderOrder = 11;
    for (const line of [front, through]) line.raycast = () => {};
    setLines([front, through]);
    return () => geometry.dispose();
  }, [threshold]);

  return (
    <group ref={ref}>
      {lines?.map((line) => <primitive key={line.uuid} object={line} />)}
    </group>
  );
}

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
export function ShapeMesh({ object, selected = false, moving = false }: { object: LevelObject; selected?: boolean; moving?: boolean }) {
  const ground = useGroundMesh(object.physics !== "dynamic" && (object.steps || object.type));
  return (
    <mesh ref={ground} castShadow receiveShadow>
      <ShapeGeometry object={object} />
      {object.finish === "rust" ? <primitive object={rustMaterial(object.color ?? BLOCKOUT.color)} attach="material" /> : object.gridTexture === false ? (
        <meshStandardMaterial color={object.color ?? BLOCKOUT.color} roughness={0.8} metalness={0.05} />
      ) : (
        <primitive object={gridMaterial(object.color ?? BLOCKOUT.color, moving || object.physics === "dynamic")} attach="material" />
      )}
      {selected && <SelectionEdges threshold={20} />}
    </mesh>
  );
}

/* ---------- GLB models: re-centered so the origin is at the bottom center ---------- */

/**
 * Assets exported with KHR_materials_unlit load as MeshBasicMaterial, which
 * ignores every light — they glow at night and the flashlight can't touch them.
 * Swap each one for a lit material with the same texture (shared per source).
 */
const litMaterials = new WeakMap<Material, MeshStandardMaterial>();
function litMaterial(material: Material): Material {
  if (!(material instanceof MeshBasicMaterial)) return material;
  let lit = litMaterials.get(material);
  if (!lit) {
    lit = new MeshStandardMaterial({
      name: material.name,
      map: material.map,
      color: material.color,
      vertexColors: material.vertexColors,
      side: material.side,
      transparent: material.transparent,
      opacity: material.opacity,
      alphaTest: material.alphaTest,
      alphaMap: material.alphaMap,
      roughness: 0.9,
      metalness: 0,
    });
    litMaterials.set(material, lit);
  }
  return lit;
}

function GlbModelInner({ asset, selected, ground }: { asset: string; selected: boolean; ground: boolean }) {
  const { scene } = useGLTF(asset);
  const { model, size } = useMemo(() => {
    const clone = scene.clone(true);
    clone.traverse((child) => {
      if ((child as Mesh).isMesh) {
        const mesh = child as Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.material = Array.isArray(mesh.material)
          ? mesh.material.map(litMaterial)
          : litMaterial(mesh.material);
      }
    });
    const box = new Box3().setFromObject(clone);
    const s = box.getSize(new Vector3());
    const c = box.getCenter(new Vector3());
    clone.position.set(-c.x, -box.min.y, -c.z);
    return { model: clone, size: s };
  }, [scene]);
  useGroundModel(ground ? model : null);

  return (
    <>
      <primitive object={model} />
      {selected && (
        <mesh position={[0, size.y / 2, 0]} raycast={() => null}>
          <boxGeometry args={[size.x, size.y, size.z]} />
          <meshBasicMaterial visible={false} />
          <SelectionEdges />
        </mesh>
      )}
    </>
  );
}

export function GlbModel({ asset, selected = false, ground = false }: { asset?: string; selected?: boolean; ground?: boolean }) {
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
      <GlbModelInner asset={asset} selected={selected} ground={ground} />
    </Suspense>
  );
}

/* ---------- lights ---------- */

export function LevelPointLight({ object }: { object: LevelObject }) {
  return <>
    <pointLight
      color={object.color ?? "#ffffff"}
      intensity={object.intensity ?? 8}
      distance={object.distance ?? 12}
      decay={2}
    />
    {!!object.halo && <LampHalo color={object.color ?? "#ffffff"} size={object.halo} />}
  </>;
}

/** The bulb and the glow around it. Mist does not dim it: lamps mark the way. */
function LampHalo({ color, size }: { color: string; size: number }) {
  const material = useMemo(() => {
    const m = new SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false });
    const r = uv().sub(.5).length().mul(2), glow = smoothstep(1, 0, r).pow(4);
    // A small hot spot that melts into the glow: a disc with an edge looks like a ball in the air.
    const bulb = smoothstep(.09, 0, r).pow(2);
    m.colorNode = mix(tslColor(color).mul(1.4), vec3(2.2), bulb.mul(.55));
    m.opacityNode = glow.mul(.62).add(bulb.mul(.8)).clamp();
    return m;
  }, [color]);
  useEffect(() => () => material.dispose(), [material]);
  return <sprite material={material} scale={size} raycast={() => {}} />;
}

/* ---------- editor-only markers ---------- */

export function LightMarker({ object, selected }: { object: LevelObject; selected: boolean }) {
  return (
    <>
      <mesh>
        <sphereGeometry args={[0.18, 16, 8]} />
        <meshBasicMaterial color={object.color ?? "#ffffff"} />
        {selected && <SelectionEdges />}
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
