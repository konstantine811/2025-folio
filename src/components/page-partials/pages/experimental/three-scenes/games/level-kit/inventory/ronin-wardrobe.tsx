import { useFrame } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { useInsertionEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { Group, MeshStandardMaterial, SkinnedMesh } from "three";
import { MeshPhysicalNodeMaterial, MeshStandardNodeMaterial, Node } from "three/webgpu";
import { attribute, cross, materialRoughness, max, nodeObject, normalLocal, positionLocal, reflectView, smoothstep, uniformArray, uv, vec3 } from "three/tsl";
import { WindExposure } from "../../arah/field-wind";
import { usePlaySession } from "../play-session";
import { useInventory } from "./inventory-store";
import type { Worn } from "./items";
import { dressRonin } from "./ronin";
import { RoninCloth, strappedLapel } from "./ronin-cloth";

// Two soft reflections in the smoked glass. The Glaze texture selects the
// polished region. The highlights follow the view with no extra render pass.
function visor(head: SkinnedMesh, light: number) {
  const source = head.material as MeshStandardMaterial;
  const glass = new MeshStandardNodeMaterial({
    map: source.map, roughnessMap: source.roughnessMap, metalnessMap: source.metalnessMap,
    roughness: source.roughness, metalness: source.metalness,
  });
  const panel = (x: number, y: number, width: number) => {
    const u = reflectView.x.sub(x).abs().div(width);
    const v = reflectView.y.sub(y).abs().div(.16);
    return smoothstep(.52, 1.27, max(u, v)).oneMinus();
  };
  const shine = panel(-.42, .56, .115).mul(.49).add(panel(.44, .51, .079).mul(.27));
  const lens = smoothstep(.14, .22, materialRoughness).oneMinus().mul(smoothstep(.36, .51, uv().y).oneMinus());
  glass.emissiveNode = vec3(.92, .97, 1).mul(shine).mul(lens)
    .mul(smoothstep(.18, .5, reflectView.z)).mul(light);
  head.material = glass;
  return () => { head.material = source; glass.dispose(); };
}

// Each vertex looks up four points after normal GPU skinning. Only the small
// tables of displacements and rotations change, including in the shadow pass.
function surface({ mesh, cage }: RoninCloth["layers"][number]) {
  const original = mesh.geometry, geometry = original.clone();
  geometry.setAttribute("thread", cage.indices);
  geometry.setAttribute("blend", cage.weights);
  mesh.geometry = geometry;
  const strapped = mesh.name === "Haori" && strappedLapel(mesh);
  let held = false;

  const source = mesh.material as MeshStandardMaterial;
  const canvas = {
    map: source.map, side: source.side, normalMap: source.normalMap, normalScale: source.normalScale,
    roughness: source.roughness, roughnessMap: source.roughnessMap, metalness: source.metalness,
    metalnessMap: source.metalnessMap, emissiveMap: source.emissiveMap, emissiveIntensity: source.emissiveIntensity,
    vertexColors: source.vertexColors,
  };
  // Fibres scatter grazing light. The baked occlusion in COLOR_0 darkens
  // the valleys of the pleats, including in overcast light.
  const material = strapped ? new MeshPhysicalNodeMaterial({
    ...canvas, metalness: 0, specularIntensity: .48, sheen: .44, sheenColor: 0xacbdd8, sheenRoughness: .72,
  }) : new MeshStandardNodeMaterial(canvas);
  const shifts = uniformArray(cage.points.map(p => p.shift), "vec3");
  const turns = uniformArray(cage.points.map(p => p.turn), "vec3");
  const i = attribute("thread", "uvec4"), w = attribute("blend", "vec4");
  const interpolate = (table: typeof shifts) => table.element(i.x).mul(w.x)
    .add(table.element(i.y).mul(w.y)).add(table.element(i.z).mul(w.z)).add(table.element(i.w).mul(w.w));
  // In r177 SkinningNode appends its assignments during setup. A regular
  // positionNode expression runs before them, rotating gravity with the
  // forearm. Append our assignments at the same stage, after skinning.
  class Drape extends Node {
    override setup() {
      normalLocal.addAssign(cross(interpolate(turns), normalLocal));
      positionLocal.addAssign(interpolate(shifts));
      return positionLocal;
    }
  }
  material.positionNode = nodeObject(new Drape("vec3"));

  return {
    apply(hasSling: boolean) {
      if (strapped && held !== hasSling) {
        held = hasSling;
        const fit = held ? strapped : original.attributes;
        for (const key of ["skinIndex", "skinWeight"] as const) {
          geometry.attributes[key].array.set(fit[key].array);
          geometry.attributes[key].needsUpdate = true;
        }
      }
      const fabric = mesh.material as MeshStandardMaterial;
      material.color.copy(fabric.color);
      material.emissive.copy(fabric.emissive);
      mesh.material = material;
    },
    restore() { mesh.material = source; },
    dispose() {
      mesh.geometry = original;
      mesh.material = source;
      geometry.dispose();
      material.dispose();
    },
  };
}

export function RoninWardrobe({ worn, heading, desert, grounded, light }: {
  worn: Worn; heading: number; desert: boolean; grounded: boolean; light: number;
}) {
  const anchor = useRef<Group>(null);
  const { world, rapier } = useRapier();
  const exposure = useMemo(() => new WindExposure(world, rapier, heading), [world, rapier, heading]);
  const sim = useRef<RoninCloth | null>(null);
  const surfaces = useRef<ReturnType<typeof surface>[]>([]);
  useLayoutEffect(() => visor(anchor.current!.parent!.getObjectByName("Helmet") as SkinnedMesh, light), [light]);
  // Suspense hides the player while weapon models load. It disconnects
  // layout and passive effects, but shadow passes still reference the morph
  // texture. Keep its lifetime tied to removal from the scene tree.
  useInsertionEffect(() => () => {
    for (const layer of surfaces.current) layer.dispose();
    surfaces.current = [];
    sim.current = null;
  }, []);

  // Colour changes do not rebuild the cage or restart a swing.
  useLayoutEffect(() => {
    const root = anchor.current!.parent!;
    if (!sim.current) {
      sim.current = new RoninCloth(root);
      surfaces.current = sim.current.layers.map(surface);
    }
    const release = dressRonin(root, worn);
    const layers = surfaces.current;
    for (const layer of layers) layer.apply(!!worn.chest);
    return () => {
      for (const layer of layers) layer.restore();
      release();
    };
  }, [worn]);

  useFrame((_, dt) => {
    const cloth = sim.current;
    const { playMenu, playStatus } = usePlaySession.getState();
    if (!cloth || playStatus === "finished" || (playMenu && !useInventory.getState().open)) return;
    const wind = cloth.dressed ? exposure.update(cloth.head, dt) * (desert ? 1 : .48) : 0;
    cloth.update(dt, heading, wind, grounded);
  }, .2);
  return <group ref={anchor} />;
}
