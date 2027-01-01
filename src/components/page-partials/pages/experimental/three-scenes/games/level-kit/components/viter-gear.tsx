import { useFrame } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { useLayoutEffect, useMemo, useRef } from "react";
import { DoubleSide, type Group, type SkinnedMesh } from "three";
import { MeshLambertNodeMaterial } from "three/webgpu";
import { diffuseColor, dot, mix, output, smoothstep, vec3, vec4 } from "three/tsl";
import type { BackMount } from "../../../character-controller/rifle/back-carry";
import { WindExposure } from "../../arah/field-wind";
import { HipDrape } from "../../arah/hip-drape";
import { useInventory } from "../inventory/inventory-store";
import { dressViter } from "../inventory/viter";
import { ViterHair } from "../inventory/viter-hair";
import { viterMount } from "../inventory/viter-pack";
import { usePlaySession } from "../play-session";

// Keep the colours painted into the GLB. Separate three broad values with
// short ramps so the sun, passing shadows and local lights still move on it.
function paintedCloth() {
  const m = new MeshLambertNodeMaterial({ vertexColors: true, side: DoubleSide });
  const tint = diffuseColor.rgb;
  const light = dot(output.rgb, vec3(1)).div(dot(tint, vec3(1)).max(.006));
  const bands = smoothstep(.28, .39, light).mul(.32).add(smoothstep(.60, .76, light).mul(.52)).add(.38);
  const paint = tint.mul(bands).mul(smoothstep(0, .24, light));
  m.outputNode = vec4(mix(paint, output.rgb, .38), 1);
  return m;
}

export function ViterGear({ heading, desert, indoors }: { heading: number; desert: boolean; indoors: boolean }) {
  const anchor = useRef<Group>(null);
  const { world, rapier } = useRapier();
  const exposure = useMemo(() => new WindExposure(world, rapier, heading), [world, rapier, heading]);
  const worn = useInventory(s => s.worn);
  const mount = useRef<BackMount | null>(null);
  const cloth = useRef<HipDrape | null>(null);
  const hair = useRef<ViterHair | null>(null);
  const paint = useMemo(paintedCloth, []);
  useLayoutEffect(() => () => paint.dispose(), [paint]);
  useLayoutEffect(() => {
    const root = anchor.current!.parent!;
    const locks = new ViterHair(root.getObjectByName("Hair") as SkinnedMesh);
    hair.current = locks;
    return () => {
      hair.current = null;
      locks.dispose();
    };
  }, []);
  useLayoutEffect(() => {
    const root = anchor.current!.parent!;
    const release = dressViter(root, worn, paint);
    if (!worn.hip) return release;
    const source = root.getObjectByName("Mantle") as SkinnedMesh;
    source.visible = false;
    if (cloth.current) cloth.current.mesh.material = source.material;
    return release;
  }, [worn, paint]);
  useLayoutEffect(() => {
    if (!worn.hip) return;
    const source = anchor.current!.parent!.getObjectByName("Mantle") as SkinnedMesh;
    const cape = new HipDrape(source, true);
    source.parent!.add(cape.mesh);
    cloth.current = cape;
    return () => {
      cloth.current = null;
      cape.dispose();
    };
  }, [worn.hip]);
  useLayoutEffect(() => {
    if (!worn.back) return;
    const root = anchor.current!.parent!;
    const keepers = root.getObjectByName("Keepers") as SkinnedMesh;
    const belt = worn.waist === "viter-belt" ? root.getObjectByName("Belt") as SkinnedMesh : undefined;
    const rail = viterMount(keepers, belt);
    mount.current = rail;
    return () => {
      mount.current = null;
      rail.removeFromParent();
    };
  }, [worn.back, worn.body, worn.hip, worn.legs, worn.waist]);
  useFrame((_, dt) => {
    const { playMenu, playStatus, orbit } = usePlaySession.getState();
    if (playStatus === "finished" || (playMenu && !orbit && !useInventory.getState().open)) return;
    mount.current?.updateTransfer();
    const locks = hair.current;
    if (!locks) return;
    const wind = exposure.update(locks.head, dt) * (desert ? 1 : .42);
    locks.update(dt, heading, indoors || exposure.underRoof ? 0 : wind);
    cloth.current?.update(dt, heading, indoors || exposure.underRoof ? 0 : wind);
  }, .1);
  return <group ref={anchor} />;
}
