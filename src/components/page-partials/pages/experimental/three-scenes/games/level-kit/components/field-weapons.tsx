import { useTexture } from "@react-three/drei";
import { createPortal, useFrame, useThree } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, type Ref, type RefObject } from "react";
import { Group, MathUtils, Quaternion, Vector3, type Object3D } from "three";
import { placeElbow, rotateBoneWorld } from "../../../character-controller/character-animation/ik-utils";
import { stance } from "../../../character-controller/stance/stance";
import { FieldModel } from "../../../character-controller/rifle/weapon-model";
import { areaWeapons, grenade, type Grenade } from "../enemies/area-weapons";
import { clearExplosions, nextExplosion } from "../enemies/explosions";
import type { Encounter } from "../enemies/level-combat";
import type { PlayAudio } from "../audio/level-play-sounds";
import { GRENADE_LIMIT, useLoadout } from "../player-loadout";
import { usePlaySession } from "../play-session";
import { fireStream } from "./fire-stream";
import { grenadeEffect } from "./grenade-effect";

export type Nozzle = { fire: (from:Vector3,target:Vector3)=>void };

const RELEASE = .255, RECOVERY = .57;
const up = new Vector3(0,1,0);
function throwMotion(root:Object3D) {
  const bone = (name:string)=>root.getObjectByName("mixamorigLeft"+name)!;
  const arm=bone("Arm"), fore=bone("ForeArm"), hand=bone("Hand");
  const joints=[arm,fore,hand].map(node=>({node,pose:new Quaternion()}));
  const a=new Vector3(), b=new Vector3(), p=new Vector3(), goal=new Vector3(), side=new Vector3(), pole=new Vector3();
  const upper=arm.getWorldPosition(a).distanceTo(fore.getWorldPosition(b));
  const lower=hand.getWorldPosition(a).distanceTo(b);
  const q=new Quaternion();
  let applied=false;
  function restore() {
    if (applied) for (const {node,pose} of joints) node.quaternion.copy(pose);
    applied=false;
  }
  function sample(t:number,forward:Vector3) {
    for (const {node,pose} of joints) pose.copy(node.quaternion);
    applied=true;
    const weight=MathUtils.smoothstep(t,0,.12)*(1-MathUtils.smoothstep(t,.34,RECOVERY));
    const reach=MathUtils.smoothstep(t,.116,RELEASE);
    const length=upper+lower;
    side.crossVectors(up,forward).normalize();
    arm.getWorldPosition(goal)
      .addScaledVector(side,length*(.28-.19*reach))
      .addScaledVector(forward,length*(-.22+1.16*reach))
      .addScaledVector(up,length*(.72-.57*reach-.32*MathUtils.smoothstep(t,RELEASE,.39)));
    pole.copy(side).addScaledVector(up,-.52);
    hand.getWorldPosition(p);
    p.lerp(goal,weight);
    placeElbow(arm,fore,hand,upper,lower,p,pole,weight);
    fore.getWorldPosition(a);
    b.subVectors(hand.getWorldPosition(b),a).normalize();
    rotateBoneWorld(fore,q.setFromUnitVectors(b,p.sub(a).normalize()));
    hand.getWorldPosition(p);
    return p.addScaledVector(b.subVectors(p,fore.getWorldPosition(a)).normalize(),length*.13);
  }
  return {root,restore,sample};
}

/** Runs just after the weapon and damage layers. Flight is in world space,
 * independent of later weapon switches, locomotion and respawns. */
export function FieldWeapons({ nozzle, encounter, audio }: {
  nozzle: Ref<Nozzle>; encounter: Encounter; audio: RefObject<PlayAudio>;
}) {
  const {world,rapier}=useRapier();
  const scene=useThree(s=>s.scene);
  const anchor=useRef<Group>(null);
  const arm=useRef<ReturnType<typeof throwMotion> | null>(null);
  const dust=useTexture("/images/textures/kenney_particle-pack/png_transparent/smoke_08.png");
  const fx=useMemo(fireStream,[]);
  const blast=useMemo(()=>grenadeEffect({world,rapier},dust.clone()),[world,rapier,dust]);
  const combat=useMemo(()=>areaWeapons({world,rapier}),[world,rapier]);
  const state=useMemo(()=>({
    time:0, released:false, forward:new Vector3(), origin:new Vector3(), target:new Vector3(),
    shells:Array.from({length:GRENADE_LIMIT},()=>({group:Object.assign(new Group(),{visible:false}),flight:null as Grenade|null})),
  }),[]);
  useEffect(()=>{
    const disconnect=fx.connect();
    return ()=>{disconnect();fx.dispose();};
  },[fx]);
  useEffect(()=>{
    const disconnect=blast.connect();
    return ()=>{disconnect();blast.dispose();clearExplosions();};
  },[blast]);
  useLayoutEffect(()=>()=>arm.current?.restore(),[]);
  useFrame(()=>arm.current?.restore(),-5);
  useImperativeHandle(nozzle,()=>({
    fire(from,target) {
      const root=anchor.current?.parent;
      const {playMenu,playStatus}=usePlaySession.getState();
      if (!root || encounter.down || playMenu || playStatus!=="ready") return;
      root.getWorldPosition(state.origin).y+=1.25-stance.drop;
      if (!combat.visible(state.origin,from)) return;
      const {axis,length}=combat.spray(from,target);
      fx.spray(from,axis,length);
      encounter.playerShot(from,target);
    },
  }),[combat,encounter,fx,state]);
  useFrame(({camera},dt)=>{
    const root=anchor.current?.parent;
    const {playMenu,playStatus}=usePlaySession.getState();
    const sfx=audio.current.sfx;
    sfx?.prepareFire();
    if (!root || playStatus!=="ready") { sfx?.flame(false); return; }
    const delta=playMenu ? 0 : Math.min(dt,.1);
    for (const slot of state.shells) if (!slot.flight) slot.group.visible=false;
    let launched: Grenade|null=null;
    if (useLoadout.getState().throwing) {
      if (arm.current?.root!==root) arm.current=throwMotion(root);
      state.time+=delta;
      if (encounter.down || state.time>=RECOVERY) {
        if (!state.released) useLoadout.setState(s=>({grenades:s.grenades+1}));
        useLoadout.setState({throwing:false});
        state.time=0;
        state.released=false;
      } else {
        const forward=camera.getWorldDirection(state.forward);
        const palm=arm.current.sample(state.time,forward);
        const slot=state.shells.find(s=>!s.flight);
        if (!state.released && slot) {
          slot.group.visible=true;
          slot.group.position.copy(palm);
          if (state.time>=RELEASE) {
            root.getWorldPosition(state.origin).y+=1.3-stance.drop;
            const from=combat.visible(state.origin,palm) ? palm : state.origin;
            const aim=state.target.copy(camera.position).addScaledVector(forward,camera.position.distanceTo(from)+10).sub(from);
            launched=slot.flight=grenade(from,aim);
            state.released=true;
          }
        }
      }
    }
    for (const slot of state.shells) {
      const g=slot.flight;
      if (!g) continue;
      if (combat.advance(g,g===launched ? state.time-RELEASE : delta)) {
        slot.flight=null;
        slot.group.visible=false;
        blast.blast(g.position);
        combat.detonate(g.position);
        encounter.playerShot(g.position,g.position);
        audio.current.sfx?.blast(g.position);
      } else {
        slot.group.position.copy(g.position);
        if (!g.resting) slot.group.rotation.set(g.age*9,g.age*5,0);
      }
    }
    // Drums that went off since the last frame. A blast can light the next one.
    for (let at=nextExplosion();at;at=nextExplosion()) {
      blast.blast(at);
      combat.detonate(at);
      encounter.playerShot(at,at);
      sfx?.blast(at);
    }
    blast.draw(camera,delta,state.shells);
    const nearby=fx.draw(camera,delta,combat.burn(delta));
    sfx?.flame(!playMenu && fx.active,playMenu ? 0 : nearby);
  });
  return <>
    <group ref={anchor}/>
    {createPortal(<group userData={{camExcludeCollision:true}}>
      <primitive object={fx.mesh}/>
      <primitive object={blast.mesh}/>
      {state.shells.map(({group})=><primitive object={group} key={group.uuid}>
        <FieldModel prop="grenade"/>
      </primitive>)}
    </group>,scene)}
  </>;
}
