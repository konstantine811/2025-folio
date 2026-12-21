import { useMemo } from "react";
import { RigidBody, TrimeshCollider } from "@react-three/rapier";
import { arahRuins } from "../landscape/arah-ruins";
import { SCENERY_GROUPS } from "../physics-layers";

export function ArahRuins() {
  const geometry = useMemo(arahRuins, []);
  return <RigidBody type="fixed" colliders={false}>
    <mesh geometry={geometry} castShadow receiveShadow>
      <meshStandardMaterial vertexColors roughness={.87} metalness={.24} />
    </mesh>
    <TrimeshCollider args={[geometry.attributes.position.array, geometry.index!.array]}
      collisionGroups={SCENERY_GROUPS} />
  </RigidBody>;
}
