import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { Suspense, useLayoutEffect, useMemo, useRef } from "react";
import { BoxGeometry, BufferAttribute, BufferGeometry, EdgesGeometry, Group, Mesh, MeshBasicMaterial, Vector3, type MeshStandardMaterial, type Object3D } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { MeshStandardNodeMaterial } from "three/webgpu";
import { attribute } from "three/tsl";
import { TERRAIN_SHADOW_MASK } from "../landscape/shadow-layers";
import { TRUCK } from "./truck-drive";

const PARTS = ["door-l", "door-r", "steer", ...TRUCK.wheels.map(([name]) => name)];
const edges = new EdgesGeometry(new BoxGeometry(2.3, 2.5, 5.2).translate(0, 1.25, 0));
/** From here on the light copy stands for the truck, metres. */
const FAR = 30;

type Piece = { name: string; at: Vector3; solid?: BufferGeometry; glass: Mesh[] };
type Kit = { near: Piece[]; far: BufferGeometry; shade: BufferGeometry };
const kits = new WeakMap<Object3D, Kit>();
let coat: MeshStandardNodeMaterial | undefined;
const shadow = new MeshBasicMaterial(), at = new Vector3();

/** A dozen plain paints in one draw: each point carries its colour, roughness and metalness. */
function painted() {
  if (coat) return coat;
  coat = new MeshStandardNodeMaterial();
  const finish = attribute("finish", "vec2");
  coat.colorNode = attribute("tint", "vec3");
  coat.roughnessNode = finish.x;
  coat.metalnessNode = finish.y;
  return coat;
}
function merged(meshes: Mesh[]) {
  return mergeGeometries(meshes.map(({ geometry, material }) => {
    const { color, roughness, metalness } = material as MeshStandardMaterial, one = new BufferGeometry(), { count } = geometry.attributes.position;
    const fill = (values: number[]) => new BufferAttribute(new Float32Array(count * values.length).map((_, i) => values[i % values.length]), values.length);
    for (const name of ["position", "normal"]) one.setAttribute(name, geometry.attributes[name]);
    return one.setAttribute("tint", fill([color.r, color.g, color.b])).setAttribute("finish", fill([roughness, metalness])).setIndex(geometry.index);
  }))!;
}
function kitOf(scene: Object3D): Kit {
  const made = kits.get(scene);
  if (made) return made;
  const near: Piece[] = [];
  let far = new BufferGeometry();
  for (const node of scene.children) {
    const all: Mesh[] = [];
    node.traverse(o => { if ((o as Mesh).isMesh) all.push(o as Mesh); });
    const clear = (m: Mesh) => (m.material as MeshStandardMaterial).transparent;
    if (node.name === "far") far = merged(all);
    else near.push({ name: node.name, at: node.position, solid: merged(all.filter(m => !clear(m))), glass: all.filter(clear) });
  }
  // The caster is a few centimetres thinner than what it shades, or its flat faces would draw stripes on the paint.
  const shade = far.clone(), { position, normal } = shade.attributes;
  for (let i = 0; i < position.count; i++)
    position.setXYZ(i, position.getX(i) - normal.getX(i) * .035, position.getY(i) - normal.getY(i) * .035, position.getZ(i) - normal.getZ(i) * .035);
  const kit = { near, far, shade };
  kits.set(scene, kit);
  return kit;
}

function Model({ onParts }: { onParts?: (parts: Record<string, Object3D>) => void }) {
  const { scene } = useGLTF(TRUCK.url), root = useRef<Group>(null);
  const model = useMemo(() => {
    const kit = kitOf(scene), near = new Group(), far = new Mesh(kit.far, painted()), shade = new Mesh(kit.shade, shadow);
    for (const { name, at, solid, glass } of kit.near) {
      const part = new Group();
      part.name = name;
      part.position.copy(at);
      if (solid) part.add(new Mesh(solid, painted()));
      for (const { geometry, material } of glass) part.add(new Mesh(geometry, material));
      part.traverse(o => { o.receiveShadow = true; });
      near.add(part);
    }
    far.receiveShadow = true;
    far.visible = false;
    shade.castShadow = true;
    shade.layers.mask = TERRAIN_SHADOW_MASK;
    shade.raycast = () => {};
    return { near, far, shade };
  }, [scene]);
  useLayoutEffect(() => onParts?.(Object.fromEntries(PARTS.map(name => [name, model.near.getObjectByName(name)!]))), [model, onParts]);
  useFrame(({ camera }) => {
    if (!root.current) return;
    const away = root.current.getWorldPosition(at).distanceTo(camera.position);
    const far = away > (model.far.visible ? FAR - 2 : FAR);
    model.far.visible = far;
    model.near.visible = !far;
  });
  return <group ref={root}>
    <primitive object={model.near} /><primitive object={model.far} /><primitive object={model.shade} />
  </group>;
}

/** The 4x4 as it stands. `onParts` gets its doors, wheels and steering wheel. */
export function TruckModel({ selected, ...props }: { selected?: boolean; onParts?: (parts: Record<string, Object3D>) => void }) {
  return <>
    <Suspense fallback={null}><Model {...props} /></Suspense>
    {selected && <lineSegments geometry={edges}><lineBasicMaterial color="#ff9a3c" /></lineSegments>}
  </>;
}
