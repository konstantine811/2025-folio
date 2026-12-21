import { useContext, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { RigidBody, TrimeshCollider } from "@react-three/rapier";
import { RockGroundContext } from "./use-rock-ground";
import { type Mesh, Vector3 } from "three";
import { SelectionEdges } from "../components/level-object-view";
import type { LevelObject } from "../level.types";
import { SCENERY_GROUPS } from "../physics-layers";
import { rockGeometry } from "./rock-geometry";
import { rockMaterial } from "./rock-material";
import { rockSettings } from "./rocks";

export function RockMesh({ object, selected, play }: { object: LevelObject; selected?: boolean; play?: boolean }) {
  const { shape, size, seed, erosion, debris, tilt, biome, coverage } = rockSettings(object.rock);
  const rock = useMemo(() =>
    rockGeometry({ shape, size, seed, erosion, debris, tilt }), [shape, size, seed, erosion, debris, tilt]);
  const { geometry, solidIndexCount, solidVertexCount } = rock;
  const ground = useContext(RockGroundContext);
  const mesh = useRef<Mesh>(null);
  useLayoutEffect(() => {
    if (ground && mesh.current) return ground.addRock(mesh.current, rock);
  }, [ground, rock]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useLayoutEffect(() => {
    const coat = geometry.getAttribute("coat");
    coat.array.fill(coverage / 100);
    coat.needsUpdate = true;
  }, [geometry, coverage]);

  const bounds = geometry.boundingBox!;
  const model = <mesh ref={mesh} geometry={geometry} material={rockMaterial(biome)} castShadow receiveShadow />;
  if (!play) return <>
    {model}
    {selected && <mesh position={bounds.getCenter(new Vector3())} scale={bounds.getSize(new Vector3())} raycast={() => {}}>
      <boxGeometry /><meshBasicMaterial visible={false} /><SelectionEdges />
    </mesh>}
  </>;

  if (object.physics === "none") return <group scale={object.scale}>{model}</group>;
  const vertices = geometry.attributes.position.array.subarray(0, solidVertexCount*3);
  const indices = geometry.index!.array.subarray(0, solidIndexCount);
  return (
    <RigidBody type="fixed" colliders={false} scale={object.scale}>
      {model}
      <TrimeshCollider args={[vertices, indices]} friction={.8} collisionGroups={SCENERY_GROUPS} />
    </RigidBody>
  );
}
