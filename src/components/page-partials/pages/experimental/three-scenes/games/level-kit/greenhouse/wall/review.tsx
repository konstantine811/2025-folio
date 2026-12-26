import { useFrame } from "@react-three/fiber";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { useMemo } from "react";
import { useRoomResource } from "./use-room-resource";
import { MeshStandardNodeMaterial } from "three/webgpu";
import { playerQuery } from "../../../../character-controller/ecs";
import { mix, smoothstep, texture, uv, vec3, vertexColor } from "three/tsl";
import { SCENERY_GROUPS } from "../../physics-layers";
import type { StartRoom } from "./start-room";
import { Plate } from "../details";
import { structure } from "./structure";
import { Solids } from "./solids";
import { surfaces } from "./surfaces";
import { useBunkerTiles } from "./tiles";
import type { MasonryField } from "./fracture";
import { BreakableSurface } from "./masonry";
import { Daylight } from "./daylight";
import { Runoff } from "./water";
import { RoomRot } from "./room-rot";

function Fixture({x,y,z,w,cool=false,angle=0}: {x:number;y:number;z:number;w:number;cool?:boolean;angle?:number}) {
  const tint = cool ? "#ade0e1" : "#eec592";
  const cage = useMemo(()=>{
    const m = new Solids();
    m.box("#232623",[0,0,0],[w+.16,.26,.148]);
    for (const h of [-.07,.07]) m.box("#423e39",[0,h,.173],[w,.012,.018]);
    for (let i=-3;i<=3;i++) m.box("#363732",[i*w/6,0,.146],[.017,.236,.091]);
    return m.build();
  },[w]);
  useRoomResource(cage);
  return <group position={[x,y,z]} rotation-y={angle}>
    <mesh geometry={cage} dispose={null}><meshStandardMaterial vertexColors /></mesh>
    <mesh position-z={.097} rotation-z={Math.PI/2}>
      <capsuleGeometry args={[.082,w-.16,5,12]} />
      <meshStandardMaterial color="#fffdee" emissive={tint} emissiveIntensity={.42} />
    </mesh>
    <pointLight position={[0,-.09,.42]} color={tint} intensity={cool?2.8:3.7} distance={4.2} decay={1.85} />
  </group>;
}

// In the mission reuse the authored wall boxes and leave the hatch opening
// clear. Only the standalone preview needs an enclosed shell.
export default function WallReview({field,room}:{field:MasonryField;room?:StartRoom}) {
  const tiles = useBunkerTiles();
  const [x,y,z] = room?.origin ?? [];
  const finishes = useMemo(() => {
    const mission = x!==undefined && y!==undefined && z!==undefined;
    const m = surfaces(tiles,mission ? [x,y,z] : undefined);
    const steel = new MeshStandardNodeMaterial({normalMap:tiles.ironNormal,roughnessMap:tiles.ironRough,metalness:.47,roughness:.82});
    const pigment = texture(tiles.iron,uv());
    const chip = texture(tiles.noise,uv().mul(.53)).r;
    const corrosion = smoothstep(.51,.84,chip.mul(.37).add(texture(tiles.noise,uv().mul(.08)).g.mul(.6)));
    steel.colorNode = mix(vertexColor().rgb,vec3(.135,.059,.029),corrosion.mul(.87))
      .mul(pigment.g.mul(8.4).add(.08)).mul(chip.mul(.32).add(.84));
    const trim = structure(mission);
    return { ...m, steel, trim, dispose() {
      steel.dispose();
      trim.dispose();
      m.dispose();
    }};
  }, [tiles,x,y,z]);
  useRoomResource(finishes);
  useFrame(() => {
    const p = playerQuery.first?.rigidBody.translation();
    if (p) finishes.foot.value.set(p.x,p.z);
  });
  return <>
    {room?.walls.map(o=><RigidBody key={o.id} type="fixed" position={o.position} rotation={o.rotation}
      colliders="cuboid" collisionGroups={SCENERY_GROUPS} friction={.8}>
      <group scale={o.scale}>
        <BreakableSurface field={field} size={o.scale} material={finishes.wall}/>
      </group>
    </RigidBody>)}
    <group position={room?.origin} rotation-y={room ? -Math.PI/2 : 0}>
      <RigidBody type="fixed" colliders={false}>
        {!room && <>
        <CuboidCollider args={[5,.1,5]} position={[0,-.1,5]} collisionGroups={SCENERY_GROUPS} />
        <CuboidCollider args={[5,2.5,.1]} position={[0,2.5,-.1]} collisionGroups={SCENERY_GROUPS} />
        <CuboidCollider args={[1.88,2,.16]} position={[0,2,.16]} collisionGroups={SCENERY_GROUPS} />
        <CuboidCollider args={[5,2.5,.1]} position={[0,2.5,10.1]} collisionGroups={SCENERY_GROUPS} />
        {[-1,1].map(s => <CuboidCollider key={s} args={[.1,2.5,5]} position={[s*5.1,2.5,5]} collisionGroups={SCENERY_GROUPS} />)}
        <CuboidCollider args={[.38,.52,.38]} position={[3.25,.52,6.73]} collisionGroups={SCENERY_GROUPS} />
        <CuboidCollider args={[.38,.52,.38]} position={[3.92,.52,8.14]} collisionGroups={SCENERY_GROUPS} />
        </>}
        <CuboidCollider args={[1.24,.9,.18]} position={[1.435,3.44,9.82]} collisionGroups={SCENERY_GROUPS} />
        <CuboidCollider args={[.27,.26,4.48]} position={[-4.55,1.21,4.6]} collisionGroups={SCENERY_GROUPS} />
      </RigidBody>
      <mesh material={finishes.floor} position={[0,room ? .003 : 0,5]} rotation-x={-Math.PI/2} receiveShadow>
        <planeGeometry args={[10,10]} />
      </mesh>
      <mesh position={[0,5,5]} rotation-x={Math.PI/2}>
        <planeGeometry args={[10,10]} /><meshStandardMaterial color="#303735" map={tiles.iron} />
      </mesh>
      {!room && [0,1,2,3].map(i => <group key={i} position-z={5} rotation-y={Math.PI*i/2}>
        <group position={[0,2.5,-5]} scale={[10,5,1]}>
          <BreakableSurface field={field} size={[10,5,0]} material={finishes.wall}/>
        </group>
      </group>)}
      <mesh geometry={finishes.trim} material={finishes.steel} dispose={null} receiveShadow castShadow />
      {!room && <Plate sign={["ШЛЮЗ   Б-1",[0,2.59,.217],2.29,0,"#eeaf51"]} />}
      <Fixture x={0} y={room ? 4.49 : 3.56} z={.27} w={.98} />
      <Fixture x={3.37} y={3.12} z={.094} w={1.28} cool />
      <Fixture x={-4.89} y={3.02} z={2.68} w={1.42} cool angle={Math.PI/2} />
      <Daylight />
      <Runoff />
      <RoomRot />
    </group>
  </>;
}
