import { useFrame } from "@react-three/fiber";
import { CylinderCollider, RigidBody, useBeforePhysicsStep, useRapier, type RapierRigidBody } from "@react-three/rapier";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import { AdditiveBlending, Euler, MathUtils, Vector3, type Group, type Sprite } from "three";
import { playerQuery } from "../../../../character-controller/ecs";
import { registerTarget } from "../../../../character-controller/rifle/rifle-targets";
import type { PlayAudio } from "../../audio/level-play-sounds";
import { explode } from "../../enemies/explosions";
import type { Encounter } from "../../enemies/level-combat";
import { groups, LAYER, SCENERY_QUERY } from "../../physics-layers";
import { usePlaySession } from "../../play-session";
import type { GreenhouseRun } from "../run";
import { flames, floorMarks } from "./barrel-marks";
import { barrelKit } from "./barrel-model";
import type { MasonryField } from "./fracture";
import { DRUM, type BarrelSpot } from "./hall";
import { useBunkerTiles } from "./tiles";
import { useRoomResource } from "./use-room-resource";

/** Two rifle rounds. The first lights the drum, and it goes off by itself after `FUSE`. */
const HP=20, FUSE=2.6;
/** The player within this many metres is hurt, up to `HARM` at arm's length. */
const REACH=4.4, HARM=38;
// Solid like scenery, and also found by blasts and the flamethrower.
const DRUM_GROUPS=groups([LAYER.scenery,LAYER.target],[LAYER.player,LAYER.scenery,LAYER.enemy,LAYER.looseItem]);

type Drum={ hp:number; fuse:number; spent:boolean; at:Vector3; floor:number };

/** Height of the ground a drum was put on, whichever way it was turned. */
function under({ at,rotation,scale=1 }:BarrelSpot) {
  const up=Math.abs(new Vector3(0,1,0).applyEuler(new Euler(...rotation)).y);
  return at[1]-.012-scale*(up*DRUM.height/2+Math.sqrt(1-up*up)*DRUM.radius);
}

export function Barrels({ spots,run,field,encounter,audio }:{
  spots:BarrelSpot[]; run:GreenhouseRun; field:MasonryField; encounter:Encounter; audio:RefObject<PlayAudio>;
}) {
  const tiles=useBunkerTiles();
  const { world,rapier }=useRapier();
  const kit=useMemo(()=>barrelKit(tiles,spots.length),[tiles,spots]);
  useRoomResource(kit);
  const bodies=useRef<(RapierRigidBody|null)[]>([]), frames=useRef<(Group|null)[]>([]), fires=useRef<(Sprite|null)[]>([]);
  const drums=useMemo(()=>spots.map((spot):Drum=>({ hp:HP,fuse:Infinity,spent:false,at:new Vector3(...spot.at),floor:under(spot) })),[spots]);
  const marks=useMemo(()=>floorMarks(spots.length),[spots]), fuel=useMemo(flames,[]);
  useRoomResource(marks);
  useRoomResource(fuel);

  useEffect(()=>{
    const releases=drums.map((d,i)=>registerTarget("gh9-drum-"+i,({ point,normal,dir,damage=10,blade,saw })=>{
      const body=bodies.current[i];
      if (!body) return;
      if (d.spent) return { metal:true,point,normal };
      if (blade || saw) body.applyImpulseAtPoint(dir.clone().setY(.1).multiplyScalar(26),point,true);
      else {
        d.hp-=damage;
        // A neighbour in the same blast follows a beat later.
        if (d.hp<=0) d.fuse=Math.min(d.fuse,damage>=HP ? .09+.16*Math.random() : .02);
        else d.fuse=Math.min(d.fuse,FUSE);
      }
      return { metal:true,point,normal };
    },undefined,undefined,dir=>{
      const body=bodies.current[i];
      if (!body) return false;
      const p=body.translation();
      body.applyImpulseAtPoint(dir.clone().setY(.12).multiplyScalar(150),{ x:p.x,y:p.y+.12,z:p.z },true);
      return true;
    }));
    return ()=>releases.forEach(r=>r());
  },[drums]);

  const temp=useMemo(()=>({ at:new Vector3(),dir:new Vector3(),ray:new rapier.Ray(new Vector3(),new Vector3()) }),[rapier]);
  function detonate(i:number) {
    const d=drums[i], body=bodies.current[i]!;
    const { at,dir,ray }=temp;
    d.spent=true;
    at.copy(body.translation());
    // The steel shell stays behind: torn open, thrown up and tumbling.
    const a=Math.random()*6.28, m=body.mass();
    body.setLinvel({ x:Math.cos(a)*2.6,y:5.6+Math.random()*2,z:Math.sin(a)*2.6 },true);
    body.setAngvel({ x:Math.sin(a)*9,y:3,z:-Math.cos(a)*9 },true);
    explode(at);
    ray.origin=at;
    ray.dir={ x:0,y:-1,z:0 };
    const ground=world.castRay(ray,2.5,true,undefined,SCENERY_QUERY,undefined,body);
    if (ground) marks.burn.put(i,at.x,at.y-ground.timeOfImpact+.008,at.z,4.1+Math.random(),a);
    // The blast bites chunks out of the walls and pillars around it.
    for (let k=0;k<18;k++) {
      const q=k*Math.PI/9+Math.random()*.3;
      ray.dir=dir.set(Math.cos(q),-.15+.75*Math.random(),Math.sin(q)).normalize();
      const hit=world.castRayAndGetNormal(ray,2.9,true,undefined,SCENERY_QUERY,undefined,body);
      if (hit && !hit.collider.parent()?.isDynamic())
        field.shoot(new Vector3(at.x,at.y,at.z).addScaledVector(dir,hit.timeOfImpact),new Vector3(hit.normal.x,hit.normal.y,hit.normal.z));
    }
    for (const [j,other] of bodies.current.entries()) {
      if (!other || j===i) continue;
      const p=other.translation(), range=Math.hypot(p.x-at.x,p.y-at.y,p.z-at.z);
      if (range<4) other.applyImpulse({ x:(p.x-at.x)/range*m*6/(1+range),y:m*4/(1+range),z:(p.z-at.z)/range*m*6/(1+range) },true);
    }
    const player=playerQuery.first?.rigidBody;
    if (!player) return;
    dir.copy(player.translation()).sub(at);
    const range=dir.length();
    if (range<11 && !encounter.reduceMotion) encounter.recoil.hurt(null,26*(1-range/11));
    if (range>=REACH || encounter.untouchable) return;
    ray.dir=dir.divideScalar(range||1);
    if (!world.castRay(ray,range,true,undefined,SCENERY_QUERY,undefined,body))
      encounter.hit(player,Math.round(HARM*(1-MathUtils.smoothstep(range,1,REACH))),{ heavy:true,side:0 },dir.clone());
  }

  useBeforePhysicsStep(()=>{
    // The crowd shoulders drums out of its way instead of walking through them.
    if (!run.packLive) return;
    for (const [i,{ at:p,spent }] of drums.entries()) {
      const body=bodies.current[i];
      if (!body) continue;
      for (const r of run.pursuit.pack) {
        if (!r.alive) continue;
        const dx=p.x-r.position.x, dz=p.z-r.position.z, range=Math.hypot(dx,dz);
        if (range>.62 || range<.01 || Math.abs(p.y-r.position.y)>1.5) continue;
        const k=(spent ? 5 : 9)*(1-range/.62);
        body.applyImpulseAtPoint({ x:dx/range*k,y:0,z:dz/range*k },{ x:p.x,y:p.y+.2,z:p.z },true);
      }
    }
  });

  const clock=useRef(0);
  useFrame((_,delta)=>{
    const { playMenu,playStatus }=usePlaySession.getState();
    if (playMenu || playStatus!=="ready") return;
    const dt=Math.min(delta,.1), t=clock.current+=dt;
    fuel.play(t);
    for (const [i,d] of drums.entries()) {
      const body=bodies.current[i], fire=fires.current[i], frame=frames.current[i];
      if (!body || !fire || !frame) continue;
      const burning=!d.spent && d.fuse<Infinity;
      // A drum at rest costs nothing.
      if (!burning && !fire.visible && t>1.5 && body.isSleeping()) continue;
      const p=d.at.copy(body.translation());
      if (burning) {
        if (d.fuse===FUSE) audio.current.sfx?.ignite(p);
        d.fuse-=dt;
        if (d.fuse<=0) detonate(i);
      }
      fire.visible=!d.spent && d.fuse<Infinity;
      if (fire.visible) {
        const k=1-d.fuse/FUSE, s=(.55+.75*k)*(.86+.14*Math.sin(t*31+i)+.1*Math.sin(t*53));
        fire.position.set(p.x+.03*Math.sin(t*19),p.y+.42+s*.6,p.z);
        fire.scale.set(s*.82,s*1.5,1);
        fire.material.rotation=Math.sin(t*5+i)*.07;
      }
      const low=p.y-d.floor;
      marks.shade.put(i,p.x,p.y-low+.006,p.z,low<.9 ? 1.05 : 0);
      frame.updateWorldMatrix(true,false);
      kit.place(i,frame.matrixWorld,d.spent);
    }
  });

  return <group>
    {spots.map((spot,i)=><RigidBody key={i} ref={b=>{ bodies.current[i]=b; }} colliders={false} userData={{ target:"gh9-drum-"+i,prop:true }}
      position={spot.at} rotation={spot.rotation} linearDamping={.35} angularDamping={.7} ccd>
      <CylinderCollider args={[DRUM.height/2*(spot.scale ?? 1),DRUM.radius*(spot.scale ?? 1)]} mass={42} friction={.75} restitution={.12} collisionGroups={DRUM_GROUPS} />
      <group ref={g=>{ frames.current[i]=g; }} scale={spot.scale ?? 1} />
    </RigidBody>)}
    <group userData={{ camExcludeCollision:true }}>
      {[...kit.meshes,marks.burn.mesh,marks.shade.mesh].map(m=><primitive key={m.uuid} object={m} dispose={null} />)}
      {spots.map((_,i)=><sprite key={i} ref={s=>{ fires.current[i]=s; }} visible={false}>
        <spriteMaterial map={fuel.map} color={[2.6,2.1,1.7]} transparent blending={AdditiveBlending} depthWrite={false} toneMapped={false} />
      </sprite>)}
    </group>
  </group>;
}
