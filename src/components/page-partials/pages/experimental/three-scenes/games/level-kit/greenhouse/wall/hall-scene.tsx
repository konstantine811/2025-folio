import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { useMemo, type RefObject } from "react";
import type { PlayAudio } from "../../audio/level-play-sounds";
import type { Encounter } from "../../enemies/level-combat";
import type { LevelObject } from "../../level.types";
import { SCENERY_GROUPS } from "../../physics-layers";
import { Plate } from "../details";
import { fixtures } from "../emergency-power";
import { HallLighting } from "../hall-lamp";
import type { GreenhouseRun } from "../run";
import { trim } from "../trim";
import { Barrels } from "./barrels";
import type { MasonryField } from "./fracture";
import type { BarrelSpot, HallRoom } from "./hall";
import { HallAir } from "./hall-air";
import { dressing, hallStrips, smears } from "./hall-dressing";
import { hallSurfaces } from "./hall-surfaces";
import { BreakableSurface } from "./masonry";
import { Rot } from "./room-rot";
import { useBunkerTiles } from "./tiles";
import { useRoomResource } from "./use-room-resource";

/** The hall in the start room's finish. The editor turns `drums` off and draws
 * them itself, one by one, so that each can be picked. */
export default function Hall({ hall,run,field,encounter,audio,objects,drums=true }:{
  hall:HallRoom; run:GreenhouseRun; field:MasonryField; encounter:Encounter; audio:RefObject<PlayAudio>; objects:LevelObject[]; drums?:boolean;
}) {
  const tiles=useBunkerTiles();
  const still=encounter.reduceMotion;
  const finish=useMemo(()=>hallSurfaces(tiles,hall),[tiles,hall]);
  useRoomResource(finish);
  const dress=useMemo(()=>{
    const parts=dressing(hall), blood=smears(hall);
    return { ...parts,blood,dispose() { for (const g of [parts.metal,parts.junk,parts.papers,blood]) g.dispose(); } };
  },[hall]);
  useRoomResource(dress);
  const { lamps,strips,signs,spots }=useMemo(()=>({
    lamps:fixtures(objects,run.horde!.site), strips:hallStrips(hall),
    signs:trim(run.horde!.site.vault).signs,
    spots:objects.filter(o=>o.landmark==="barrel").map((o):BarrelSpot=>({ at:o.position,rotation:o.rotation,scale:Math.cbrt(o.scale[0]*o.scale[1]*o.scale[2]) })),
  }),[objects,run,hall]);
  const vault=run.horde!.site.vault;
  return <>
    {[...hall.walls,...hall.pillars].map(o=><RigidBody key={o.id} type="fixed" position={o.position} colliders={false} friction={.8}>
      <CuboidCollider args={[o.scale[0]/2,o.scale[1]/2,o.scale[2]/2]} collisionGroups={SCENERY_GROUPS} />
      <group scale={o.scale}><BreakableSurface field={field} size={o.scale} material={o.greenhouse==="pillar" ? finish.pillar : finish.wall} /></group>
    </RigidBody>)}
    {[...hall.floors,...hall.crates].map(o=><RigidBody key={o.id} type="fixed" position={o.position} colliders={false} friction={.8}>
      <CuboidCollider args={[o.scale[0]/2,o.scale[1]/2,o.scale[2]/2]} collisionGroups={SCENERY_GROUPS} />
      {o.greenhouse!=="crate" && <mesh scale={o.scale} material={finish.floor} receiveShadow dispose={null}><boxGeometry /></mesh>}
    </RigidBody>)}
    <mesh geometry={dress.metal} material={finish.metal} dispose={null} receiveShadow />
    <group userData={{ camExcludeCollision:true }}>
      <mesh geometry={dress.junk} material={finish.junk} dispose={null} receiveShadow />
      <mesh geometry={dress.papers} material={finish.papers} dispose={null} receiveShadow />
      <mesh geometry={dress.blood} material={finish.smear} dispose={null} />
      {vault.id && signs.map((s,i)=><group key={i} position={vault.position}><Plate sign={s} dim /></group>)}
      {strips.map(({ at:[x,y,z],facing:[nx,,nz] },i)=><group key={i} position={[x,y,z]} rotation-y={Math.atan2(nx,nz)}>
        <mesh position-z={.1} rotation-z={Math.PI/2}><capsuleGeometry args={[.05,1.08,4,10]} /><meshBasicMaterial color={[.86,1.12,1.14]} toneMapped={false} /></mesh>
        <pointLight position={[0,-.12,.62]} color="#a9d3d4" intensity={30} distance={12} />
      </group>)}
    </group>
    <Rot pipes={dress.drips} seed={2207} still={still} />
    <HallAir hall={hall} lamps={lamps} run={run} still={still} />
    <HallLighting run={run} encounter={encounter} objects={objects} finish={finish} />
    {drums && <Barrels spots={spots} run={run} field={field} encounter={encounter} audio={audio} />}
  </>;
}
