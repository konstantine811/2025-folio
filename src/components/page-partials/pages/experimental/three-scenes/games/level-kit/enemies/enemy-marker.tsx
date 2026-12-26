import { useGLTF } from "@react-three/drei";
import { useLoader } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, type ComponentType } from "react";
import type { Group } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { dummyRig, DUMMY_MODELS, DUMMY_URLS } from "./dummy-rig";
import { dummySettings } from "./dummy-settings";
import { stalkerRig, STALKER_URL } from "./stalker-rig";
import { RobotPreview } from "./robot-model";
import type { LevelObject } from "../level.types";
import { ENEMY_KINDS, enemyKindOf, type EnemyKind } from "./enemy-kinds";

function StalkerPreview() {
  const { scene, animations } = useGLTF(STALKER_URL);
  const rig = useMemo(() => stalkerRig(scene, animations), [scene, animations]);
  useEffect(() => rig.dispose, [rig]);
  return <primitive object={rig.model} dispose={null} />;
}

function DummyPreview({ dummy }: PreviewProps) {
  const { look, role } = dummySettings(dummy);
  const { scene } = useGLTF(DUMMY_MODELS[look]);
  const sources = useLoader(FBXLoader, DUMMY_URLS) as Group[];
  const rig = useMemo(() => dummyRig(scene, sources, look, role), [scene, sources, look, role]);
  useEffect(() => {
    rig.sample(0);
    return rig.dispose;
  }, [rig]);
  return <primitive object={rig.root} dispose={null} />;
}

type PreviewProps = Pick<LevelObject, "weapon" | "dummy">;

/** The posed model the editor shows for each kind. Null keeps the translucent capsule. */
const PREVIEWS: Record<EnemyKind, ComponentType<PreviewProps> | null> = {
  guard: null,
  stalker: StalkerPreview,
  robot: RobotPreview,
  dummy: DummyPreview,
};

type Props = { object: Pick<LevelObject, "enemyKind" | "weapon" | "dummy">; selected: boolean; selectionColor: string };

/** Editor stand-in for an enemy: where it starts and which way it faces (+Z). */
export function EnemyMarker({ object, selected, selectionColor }: Props) {
  const kind = enemyKindOf(object);
  const { marker } = ENEMY_KINDS[kind];
  const color = selected ? selectionColor : marker.color;
  const capsule = (
    <mesh position={[0, 0.9, 0]}>
      <capsuleGeometry args={[0.35, 1.1, 4, 12]} />
      <meshBasicMaterial color={color} transparent opacity={0.4} depthWrite={false} />
    </mesh>
  );
  const Preview = PREVIEWS[kind];
  return (
    <group>
      <Suspense fallback={capsule}>
        {Preview ? <Preview weapon={object.weapon} dummy={object.dummy} /> : capsule}
      </Suspense>
      <mesh position={[0, 0.9, marker.arrow]} rotation={[Math.PI / 2, 0, 0]}>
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
