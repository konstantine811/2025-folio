import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { useMemo, useRef } from "react";
import type { Group, Mesh } from "three";
import { SCENERY_GROUPS } from "../physics-layers";
import { usePlaySession } from "../play-session";
import { Plate } from "./details";

// The origin of the Blender assembly is on the floor. Keep the original
// block as the supporting collider and use the same reach as the blockout.
export function PumpAssembly({ asset, baseHeight }: { asset: string; baseHeight: number }) {
  const { scene } = useGLTF(asset);
  const model = useMemo(() => {
    const copy = scene.clone();
    copy.traverse(node => {
      if ((node as Mesh).isMesh) node.castShadow = node.receiveShadow = true;
    });
    return copy;
  }, [scene]);
  const needle = useRef<Group>(null);
  const ready = usePlaySession(s => s.greenhouse?.stage === "pump");
  useFrame(() => {
    const hud = usePlaySession.getState().greenhouse;
    // HUD progress is a percentage of the current action. Ignore later
    // objectives (lift, gate) once the water has left the shaft.
    const drained = hud?.stage === "drain" ? (hud.progress ?? 0) / 100 : ready ? 0 : 1;
    if (needle.current) needle.current.rotation.z = Math.PI * (1.42 * drained - .21);
  });
  return <group position-y={-baseHeight/2}>
    <primitive object={model} dispose={null} />
    <Plate sign={["НАСОС   /   09", [0,3.373,.115], 2.32, 0, "#ffbd46"]} />
    <group ref={needle} position={[1.54,1.955,1.785]}>
      <mesh position-x={.09}>
        <boxGeometry args={[.18,.016,.008]} />
        <meshBasicMaterial color="#a32517" />
      </mesh>
    </group>
    <mesh position={[1.361,1.492,1.8]} rotation-x={Math.PI/2}>
      <cylinderGeometry args={[.093,.093,.065,24]} />
      <meshBasicMaterial color={ready ? "#76ffd0" : "#255d52"} toneMapped={false} />
    </mesh>
    <RigidBody type="fixed" colliders={false}>
      <CuboidCollider position={[0,1.91,-.24]} args={[2.21,1.13,.68]} collisionGroups={SCENERY_GROUPS} />
      <CuboidCollider position={[0,3.375,-.24]} args={[2.38,.22,.22]} collisionGroups={SCENERY_GROUPS} />
      <CuboidCollider position={[0,1.36,1.12]} args={[2.38,.31,.31]} collisionGroups={SCENERY_GROUPS} />
      <CuboidCollider position={[1.54,1.77,1.5]} args={[.445,.56,.21]} collisionGroups={SCENERY_GROUPS} />
    </RigidBody>
  </group>;
}
