import { Suspense, useEffect, useMemo, useState } from "react";
import { Box3, Vector3 } from "three";
import type { MeshStandardNodeMaterial } from "three/webgpu";
import { SelectionEdges } from "../components/level-object-view";
import type { LevelObject, Vec3 } from "../level.types";
import { carved } from "./chasm";
import { GorgePiece } from "./chasm-view";
import { isCarved, isFigure } from "./landmarks";
import { barrelKit } from "./wall/barrel-model";
import { DRUM } from "./wall/hall";
import { useBunkerTiles, type Tiles } from "./wall/tiles";
import { useSharedResource } from "./wall/use-room-resource";

const noRay = () => {};
const drums = new WeakMap<Tiles,ReturnType<typeof barrelKit>>(), oneDrum = (tiles:Tiles) => barrelKit(tiles,1);

function Drum() {
  const [whole] = useSharedResource(drums,useBunkerTiles(),oneDrum).meshes;
  return <mesh geometry={whole.geometry} material={whole.material as MeshStandardNodeMaterial} dispose={null} raycast={noRay} castShadow receiveShadow />;
}

type Box = { centre:Vec3; size:Vec3 };
const unit:Box = { centre:[0,0,0],size:[1,1,1] };
/** The room a piece takes up around its origin. Rocks are one metre before scaling. */
function boxOf({ landmark }:LevelObject):Box {
  if (landmark==="barrel") return { centre:[0,0,0],size:[2*DRUM.radius,DRUM.height,2*DRUM.radius] };
  if (landmark==="waterfall") return { centre:[-.8,-12,0],size:[3,24,2.4] };
  if (isFigure(landmark)) return { centre:[0,-1.1,0],size:[1.3,2.3,1.3] };
  if (!isCarved(landmark)) return unit;
  const g = carved(landmark);
  g.computeBoundingBox();
  const box:Box3 = g.boundingBox!;
  return { centre:box.getCenter(new Vector3()).toArray(),size:box.getSize(new Vector3()).toArray() };
}

/** A cable is a hand's breadth of steel. Give the pointer more to aim at. */
function Aim({ object }:{ object:LevelObject }) {
  const { landmark } = object;
  const wide = useMemo(()=>{
    if (!isCarved(landmark) || !landmark.startsWith("cable")) return;
    const g = carved(landmark).clone(), p = g.attributes.position, n = g.attributes.normal;
    for (let i=0;i<p.count;i++) p.setXYZ(i,p.getX(i)+n.getX(i)*.3,p.getY(i)+n.getY(i)*.3,p.getZ(i)+n.getZ(i)*.3);
    return g;
  },[landmark]);
  useEffect(()=>()=>wide?.dispose(),[wide]);
  if (wide) return <mesh geometry={wide}><meshBasicMaterial visible={false} /></mesh>;
  if (landmark!=="waterfall" && !isFigure(landmark)) return null;
  const { centre,size } = boxOf(object);
  return <mesh position={centre}><boxGeometry args={size} /><meshBasicMaterial visible={false} /></mesh>;
}

/** A piece of the gorge or a drum in the editor, inside the object's group.
 * `below`: the camera is down there. `dressed`: the hall wears its finish. */
export function PropView({ object,selected,below,dressed }:{ object:LevelObject; selected:boolean; below:boolean; dressed:boolean }) {
  // Nothing is built before the first visit. Later the pieces only hide.
  const [seen,setSeen] = useState(below);
  if (below && !seen) setSeen(true);
  const box = useMemo(()=>selected ? boxOf(object) : undefined,[object,selected]);
  return <>
    {object.landmark==="barrel" ? <>
      <group visible={!dressed}><mesh castShadow receiveShadow>
        <cylinderGeometry args={[DRUM.radius,DRUM.radius,DRUM.height,18]} /><meshStandardMaterial color="#9a4334" roughness={.8} />
      </mesh></group>
      {dressed && <Suspense fallback={null}><Drum /></Suspense>}
    </> : seen && <>
      <Aim object={object} />
      <Suspense fallback={null}><GorgePiece object={object} selected={selected} /></Suspense>
    </>}
    {box && <mesh position={box.centre} raycast={noRay}>
      <boxGeometry args={box.size} /><meshBasicMaterial visible={false} /><SelectionEdges />
    </mesh>}
  </>;
}
