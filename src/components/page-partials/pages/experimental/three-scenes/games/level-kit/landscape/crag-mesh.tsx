import { useFrame, useLoader } from "@react-three/fiber";
import { RigidBody, TrimeshCollider } from "@react-three/rapier";
import { Suspense, useRef } from "react";
import { FileLoader, Vector3, type Mesh } from "three";
import { MeshStandardNodeMaterial } from "three/webgpu";
import { cameraPosition, cameraWorldMatrix, color, float, mix, positionWorld, smoothstep, texture, transformNormalToView, uniform, uv, vec2, vec3, vec4 } from "three/tsl";
import { SCENERY_GROUPS } from "../physics-layers";
import type { Vec3 } from "../level.types";
import { CRAGS_URL, readCrags, type Crag } from "./crag";
import { valleyTile } from "./storm-nodes";

const picked = uniform(0).onObjectUpdate(({ object }) => object!.userData.picked ? 1 : 0);
const coats: MeshStandardNodeMaterial[] = [];
/** Near black rock with pale edges. Snow lies wherever the carving leaves it a shelf. */
function coat(kind: number) {
  if (coats[kind]) return coats[kind];
  const m = coats[kind] = new MeshStandardNodeMaterial({ metalness: 0 });
  const carved = texture(valleyTile("crag-" + kind), uv()), data = texture(valleyTile(`crag-${kind}-data`), uv());
  const view = transformNormalToView(carved.xyz.mul(2).sub(1)).normalize(), n = cameraWorldMatrix.mul(vec4(view, 0)).xyz;
  const p = positionWorld, near = smoothstep(34, 5, p.sub(cameraPosition).length());
  // Grit for the eye at arm's length, where a pixel of the carving is a hand wide.
  const side = smoothstep(.35, .65, n.x.abs().div(n.x.abs().add(n.z.abs()).max(.001)));
  const grit = (metres: number) => mix(texture(valleyTile("rock"), vec2(p.x, p.y).div(metres)).b, texture(valleyTile("rock"), vec2(p.z, p.y).div(metres)).b, side);
  const fleck = grit(5.3).mul(.55).add(grit(1.7).mul(.45));
  const stone = mix(vec3(.02, .024, .03), vec3(.088, .094, .1), data.g).add(vec3(.085, .083, .08).mul(data.b))
    .mul(data.r.mul(.85).add(.2)).mul(mix(float(1), fleck.mul(1.5).add(.3), near));
  const lies = smoothstep(.5, .66, n.y.add(data.g.sub(.5).mul(.16)).add(fleck.sub(.5).mul(near).mul(.25)).sub(data.b.mul(.12)));
  m.colorNode = mix(stone, vec3(.84, .88, .93).mul(data.r.mul(.3).add(.7)), lies);
  m.roughnessNode = mix(data.g.mul(-.16).add(.74), float(.95), lies);
  m.emissiveNode = color("#9c581a").mul(picked).mul(.4);
  m.normalNode = view;
  return m;
}

let crags: Crag[] | undefined;
const useCrag = (variant: number) => {
  const data = useLoader(FileLoader, CRAGS_URL, l => l.setResponseType("arraybuffer")) as ArrayBuffer;
  return (crags ??= readCrags(data))[kindOf(variant)];
};
const kindOf = (variant: number) => Math.max(0, Math.min(2, Math.round(variant)));
const at = new Vector3(), size = new Vector3();
function Rock({ kind, selected }: { kind: number; selected: boolean }) {
  const { levels } = useCrag(kind);
  const mesh = useRef<Mesh>(null);
  useFrame(({ camera }) => {
    if (!mesh.current) return;
    mesh.current.userData.picked = selected;
    // By the size of a cell on screen, from the near side of the rock. The levels share their points and the
    // carving is in the texture, so the change does not show.
    mesh.current.getWorldPosition(at);
    const wide = mesh.current.getWorldScale(size).x, half = levels[0].boundingBox!.max.x * wide;
    const away = Math.max(0, Math.hypot(at.x - camera.position.x, at.z - camera.position.z) - half) / (kind === 2 ? wide / 20 : wide);
    mesh.current.geometry = levels[away < 34 ? 0 : away < 170 ? 1 : 2];
  });
  return <mesh ref={mesh} geometry={levels[1]} material={coat(kind)} castShadow receiveShadow />;
}
/** A cliff about 40 m wide and 90 m high, or a boulder of two metres. */
export function CragMesh({ variant = 0, selected = false }: { variant?: number; selected?: boolean }) {
  return <Suspense fallback={null}><Rock kind={kindOf(variant)} selected={selected} /></Suspense>;
}

function Solid({ variant, scale }: { variant: number; scale: Vec3 }) {
  const { vertices, indices } = useCrag(variant);
  return <RigidBody type="fixed" colliders={false} scale={scale}>
    <TrimeshCollider args={[vertices, indices]} friction={.8} collisionGroups={SCENERY_GROUPS} />
  </RigidBody>;
}
/** What stops a body in Play. `scale` is the scale of the object. */
export function CragBody({ variant = 0, scale }: { variant?: number; scale: Vec3 }) {
  return <Suspense fallback={null}><Solid variant={variant} scale={scale} /></Suspense>;
}
