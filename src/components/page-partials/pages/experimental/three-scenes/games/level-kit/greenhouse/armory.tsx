import { useFrame } from "@react-three/fiber";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { Suspense, useEffect, useMemo } from "react";
import { playerQuery } from "../../../character-controller/ecs";
import { useCarry } from "../../../character-controller/carry/carry-store";
import { typing } from "../../../character-controller/hud/use-game-menu";
import { FieldModel, WeaponModel } from "../../../character-controller/rifle/weapon-model";
import type { LevelObject } from "../level.types";
import { SCENERY_GROUPS } from "../physics-layers";
import { GRENADE_LIMIT, selectGear, useLoadout } from "../player-loadout";
import { Batch } from "./geometry";
import { BatchGeometry } from "./batch-geometry";
import { Plate } from "./details";

function fittings() {
  const b = new Batch();
  const shell="#38494d", trim="#94a1a0", dark="#1a262c";
  b.box(dark,0,1.13,-.16,1.92,2.26,.13);
  for (let j=0;j<15;j++) b.box(shell,0,.42+.107*j,-.085,1.82,.088,.04);
  for (const sign of [-1,1]) {
    b.box(shell,.96*sign,1.11,0,.105,2.22,.46);
    b.box(trim,.96*sign,1.12,.223,.056,1.99,.02);
    b.box("#f9b865",.96*sign,1.85,.235,.068,.24,.02);
    b.box(dark,.48*sign,.18,.22,.89,.25,.04);
    b.box(trim,.48*sign,.24,.25,.24,.028,.04);
    for (const h of [1.09,1.58]) {
      b.box(trim,sign*.32,h,-.015,.055,.045,.29);
      b.box(trim,sign*.32,h+.03,.13,.055,.09,.035);
    }
  }
  b.box(shell,0,.18,.02,1.91,.35,.38);
  b.box(trim,0,.39,.04,1.89,.055,.52);
  b.box(shell,0,2.18,0,2.07,.24,.48);
  return b.build()!;
}

export function Armory({cell}:{cell:LevelObject}) {
  const rack = useLoadout(s=>s.rack);
  const spare = useLoadout(s=>s.spare);
  const frame = useMemo(fittings,[]);
  const [x,y,z]=cell.position, [w,h,d]=cell.scale;
  const floor=y+h/2, front=x+w/2;
  useFrame(()=>{
    const p=playerQuery.first?.rigidBody?.translation();
    const near=!!p && Math.abs(p.y-floor-1)<2 && p.x>x-w/2 && p.x<front-.78 && Math.abs(p.z-z)<d/2;
    if (near!==useLoadout.getState().near) useLoadout.setState({near});
  });
  useEffect(()=>{
    function key(e:KeyboardEvent) {
      if (e.repeat || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || typing(e)) return;
      const {busy,held}=useCarry.getState();
      if (busy || (e.shiftKey && e.code==="KeyG" && held.length)) return;
      const code=e.code;
      // Away from the rack the number keys choose among what the hero carries.
      if (code!=="KeyG" && !useLoadout.getState().near) return;
      if ((code==="Digit2" || code==="Digit3" || code==="Digit4" || code==="Digit5" || code==="KeyG")
        && selectGear(code)) e.preventDefault();
    }
    window.addEventListener("keydown",key);
    return ()=>window.removeEventListener("keydown",key);
  },[]);
  return <RigidBody type="fixed" colliders={false} position={[front-.35,floor,z+d/2-1.75]} rotation-y={-Math.PI/2}>
    <CuboidCollider args={[1.03,1.15,.25]} position={[0,1.15,0]} collisionGroups={SCENERY_GROUPS}/>
    <mesh receiveShadow>
      <BatchGeometry source={frame}/>
      <meshStandardMaterial vertexColors roughness={.68} />
    </mesh>
    <Plate dim sign={["АРСЕНАЛ  09",[0,2.16,.246],1.46,0,"#8cf5cf"]}/>
    <mesh position={[0,2.04,.20]}>
      <boxGeometry args={[1.78,.038,.07]}/><meshBasicMaterial color="#1c4033" toneMapped={false}/>
    </mesh>
    {rack.map(({weapon},i)=><group key={i} position={[weapon==="saw"?-.48:0,1.415-.49*i,.055]} rotation-y={Math.PI/2} scale={1.33}>
      <Suspense fallback={null}><WeaponModel weapon={weapon}/></Suspense>
    </group>)}
    {[-1,1].map(side=><group key={side} position={[side*.86,1.59,.1]} rotation-y={-side*Math.PI/2}>
      <group rotation-x={Math.PI/2}><Suspense fallback={null}><WeaponModel weapon="dual"/></Suspense></group>
    </group>)}
    {!spare && <group position={[-.32,.46,.075]} rotation-y={Math.PI/2} scale={1.7}><FieldModel prop="pistol"/></group>}
    {Array.from({length:GRENADE_LIMIT},(_,i)=><group key={i} position={[.16+i*.183,.503,.11]} scale={1.5}>
      <FieldModel prop="grenade"/>
    </group>)}
  </RigidBody>;
}
