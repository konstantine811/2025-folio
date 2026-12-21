import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { Suspense, useLayoutEffect, useMemo } from "react";
import { banners, buildFoundry, FOUNDRY_URL } from "../foundry-model";
import type { FoundryLine } from "../enemies/foundry-line";
import type { LevelObject } from "../level.types";
import { SCENERY_GROUPS } from "../physics-layers";
import { useLevelEditorStore } from "../use-level-editor-store";
import { SelectionEdges } from "./level-object-view";
import { foundryColliders } from "../foundry-shape";

export function Banner() {
  const flag = useMemo(() => banners(false), []);
  useLayoutEffect(() => () => flag.dispose(), [flag]);
  return <primitive object={flag.mesh} dispose={null} />;
}

type Props = { object: LevelObject; line?: FoundryLine; selected?: boolean };

function Shell({ object, line, selected }: Props) {
  const { scene } = useGLTF(FOUNDRY_URL);
  const asset = useMemo(() => buildFoundry(scene, object.banners !== false), [scene, object.banners]);
  useLayoutEffect(() => () => asset.dispose(), [asset]);
  useFrame(({ camera }, dt) => {
    if (!line || !useLevelEditorStore.getState().playMenu) asset.update(dt, line?.pulse ?? 0, camera.position);
  });
  return <>
    <primitive object={asset.model} dispose={null} />
    {selected && <mesh position={[0, 2.75, -11.5]} raycast={() => null}>
      <boxGeometry args={[10, 5.5, 23]} /><meshBasicMaterial visible={false} /><SelectionEdges />
    </mesh>}
  </>;
}

export function Foundry(props: Props) {
  return <Suspense fallback={null}><Shell {...props} /></Suspense>;
}

export function OperatingFoundry({ line }: { line: FoundryLine }) {
  const site = line.site;
  return <RigidBody type="fixed" position={site.position} rotation={[0, line.yaw, 0]} colliders={false}>
    <Foundry object={site} line={line} />
    {foundryColliders.map(({ center, half, yaw }, i) =>
      <CuboidCollider key={i} position={center} args={half} rotation={[0, yaw, 0]} collisionGroups={SCENERY_GROUPS} />)}
  </RigidBody>;
}
