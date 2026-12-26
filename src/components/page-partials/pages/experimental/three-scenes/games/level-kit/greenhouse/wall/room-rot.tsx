import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import { DoubleSide } from "three";
import { attribute, positionLocal, sin, uniform, vec3 } from "three/tsl";
import { MeshStandardNodeMaterial } from "three/webgpu";
import { usePlaySession } from "../../play-session";
import { roomDrips, rot, type Drip } from "./rot";
import { useRoomResource } from "./use-room-resource";

/** Wet growth that swings a little in the draught, more towards the tip. */
function rotFinish() {
  const seconds=uniform(0), m=new MeshStandardNodeMaterial({ side:DoubleSide, vertexColors:true, roughness:.24, metalness:0 });
  const hang=attribute("sway","float"), phase=positionLocal.x.mul(1.7).add(positionLocal.z.mul(1.3));
  const swing=hang.mul(hang.add(.25)).mul(.055);
  m.positionNode=positionLocal.add(vec3(sin(seconds.mul(1.15).add(phase)).mul(swing),0,sin(seconds.mul(.83).add(phase.mul(1.6))).mul(swing)));
  return { material:m, seconds, dispose:()=>m.dispose() };
}

/** Slime hanging from pipes, one draw per room. */
export function Rot({ pipes,seed,still=false }:{ pipes:Drip[]; seed:number; still?:boolean }) {
  const growth=useMemo(()=>{
    const geometry=rot(pipes,seed), finish=rotFinish();
    return { geometry,finish,dispose() { geometry.dispose(); finish.dispose(); } };
  },[pipes,seed]);
  useRoomResource(growth);
  useFrame((_,dt)=>{
    if (!still && !usePlaySession.getState().playMenu) growth.finish.seconds.value+=Math.min(.05,dt);
  });
  return <mesh geometry={growth.geometry} material={growth.finish.material} dispose={null} receiveShadow userData={{ camExcludeCollision:true }} />;
}
export const RoomRot=()=><Rot pipes={roomDrips} seed={517} />;
