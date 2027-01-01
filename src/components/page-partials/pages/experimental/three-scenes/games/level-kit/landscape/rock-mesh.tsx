import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { RigidBody, TrimeshCollider } from "@react-three/rapier";
import { RockGroundContext } from "./use-rock-ground";
import { type Mesh, Vector3 } from "three";
import { SelectionEdges } from "../components/level-object-view";
import type { LevelObject } from "../level.types";
import { SCENERY_GROUPS } from "../physics-layers";
import { looseStoneCollider, rockGeometry } from "./rock-geometry";
import { rockMaterial } from "./rock-material";
import { rockSettings } from "./rocks";
import { useLevelSource } from "../play-session";

export function RockMesh({ object, selected, play }: { object: LevelObject; selected?: boolean; play?: boolean }) {
  const painted = useLevelSource().level.desertStyle === "twin-suns";
  const { shape, size, seed, erosion, debris, tilt, biome, coverage } = rockSettings(object.rock);
  const rock = useMemo(() =>
    rockGeometry({ shape, size, seed, erosion, debris, tilt }), [shape, size, seed, erosion, debris, tilt]);
  const { geometry, solidIndexCount, solidVertexCount } = rock;
  const ground = useContext(RockGroundContext);
  const mesh = useRef<Mesh>(null);
  // Counts how often the loose stones were laid on the ground, so Play can
  // rebuild the collider of the big ones where they ended up.
  const [settled, setSettled] = useState(0);
  useLayoutEffect(() => {
    if (ground && mesh.current) return ground.addRock(mesh.current, rock, play ? () => setSettled(n => n + 1) : undefined);
  }, [ground, rock, play]);
  const solid = play && object.physics !== "none";
  const stones = useMemo(
    () => solid ? looseStoneCollider(rock, object.scale[1]) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `settled` marks moved stones
    [solid, rock, object.scale[1], settled]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useLayoutEffect(() => {
    const coat = geometry.getAttribute("coat");
    coat.array.fill(coverage / 100);
    coat.needsUpdate = true;
  }, [geometry, coverage]);

  const bounds = geometry.boundingBox!;
  const model = <mesh ref={mesh} geometry={geometry} material={rockMaterial(biome, shape === "cliff", painted)} castShadow receiveShadow />;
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
      {stones && <TrimeshCollider key={settled} args={[stones.vertices, stones.indices]} friction={.8}
        collisionGroups={SCENERY_GROUPS} />}
    </RigidBody>
  );
}
