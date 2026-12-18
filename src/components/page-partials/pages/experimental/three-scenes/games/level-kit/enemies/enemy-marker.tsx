import { useGLTF } from "@react-three/drei";
import { Suspense, useEffect, useMemo } from "react";
import { stalkerRig, STALKER_URL } from "./stalker-rig";

function StalkerPreview() {
  const { scene, animations } = useGLTF(STALKER_URL);
  const rig = useMemo(() => stalkerRig(scene, animations), [scene, animations]);
  useEffect(() => rig.dispose, [rig]);
  return <primitive object={rig.model} dispose={null} />;
}

/** Editor stand-in for an enemy: where it starts and which way it faces (+Z). */
export function EnemyMarker({ selected, selectionColor, stalker }: { selected: boolean; selectionColor: string; stalker: boolean }) {
  const color = selected ? selectionColor : stalker ? "#f59e0b" : "#ef4444";
  const capsule = (
    <mesh position={[0, 0.9, 0]}>
      <capsuleGeometry args={[0.35, 1.1, 4, 12]} />
      <meshBasicMaterial color={color} transparent opacity={0.4} depthWrite={false} />
    </mesh>
  );
  return (
    <group>
      {stalker ? <Suspense fallback={capsule}><StalkerPreview /></Suspense> : capsule}
      <mesh position={[0, 0.9, stalker ? 0.78 : 0.55]} rotation={[Math.PI / 2, 0, 0]}>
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
