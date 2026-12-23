import { useEffect, useMemo } from "react";
import { useLoader } from "@react-three/fiber";
import { SRGBColorSpace, TextureLoader } from "three";
import { RigidBody, TrimeshCollider } from "@react-three/rapier";
import { arahRuins } from "../landscape/arah-ruins";
import { SCENERY_GROUPS } from "../physics-layers";

const textures = ["/3d-models/arah/plate.webp", "/3d-models/arah/relief.webp"];

export function ArahRuins({ editor = false }: { editor?: boolean }) {
  const [plate, relief] = useLoader(TextureLoader, textures);
  const { geometry, vertices, indices } = useMemo(arahRuins, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  plate.colorSpace = SRGBColorSpace;
  plate.anisotropy = relief.anisotropy = 4;
  const mesh = <mesh geometry={geometry} castShadow receiveShadow>
      <meshStandardMaterial vertexColors map={plate} normalMap={relief} roughness={.79} metalness={.19} />
    </mesh>;
  if (editor) return mesh;
  return <RigidBody type="fixed" colliders={false}>
    {mesh}
    <TrimeshCollider args={[vertices, indices]}
      collisionGroups={SCENERY_GROUPS} />
  </RigidBody>;
}
