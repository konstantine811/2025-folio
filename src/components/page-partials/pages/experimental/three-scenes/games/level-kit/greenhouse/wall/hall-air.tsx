import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { AdditiveBlending, Vector3 } from "three";
import { attribute, cameraWorldMatrix, cos, dot, float, fract, positionView, sin, smoothstep, texture, uniform, uv, vec2, vec3, vec4 } from "three/tsl";
import { SpriteNodeMaterial } from "three/webgpu";
import { hallPower, type Fixture } from "../emergency-power";
import type { GreenhouseRun } from "../run";
import { depthsLook } from "../../level-environment";
import { useLevelSource, usePlaySession } from "../../play-session";
import { randomSequence } from "../geometry";
import { atmosphere } from "./daylight";
import type { HallRoom } from "./hall";
import { hallStrips, pools } from "./hall-dressing";
import { spriteCloud } from "./sprite-cloud";
import { useRoomResource } from "./use-room-resource";

const MIST=54, DUST=640, FLIES=150;

/** Mist, dust and flies: three draws, all motion on the GPU. Each sprite keeps
 * how much every lamp circuit lights it, so the haze dims with the lamps. */
function air(hall:HallRoom, lamps:Fixture[]) {
  const { area:{x0,x1,z0,z1}, floor, roof }=hall, rand=randomSequence(4021);
  const seconds=uniform(0), power=uniform(new Vector3()), haze=uniform(1);
  const overhead=lamps.filter(l=>l.circuit<3), strips=hallStrips(hall), map=atmosphere(false);
  const meshes:ReturnType<typeof spriteCloud>[]=[];
  function cloud(name:string,count:number,seat:(i:number)=>[x:number,y:number,z:number,size:number],material:SpriteNodeMaterial) {
    const seats=new Float32Array(count*4), glow=new Float32Array(count*4);
    for (let i=0;i<count;i++) {
      const [x,y,z,size]=seat(i);
      seats.set([x,y,z,size],i*4);
      for (const { position:[lx,ly,lz],circuit } of overhead) glow[i*4+circuit]+=1/(1+((x-lx)**2+(y-ly)**2*.35+(z-lz)**2)*.085);
      for (const { at:[lx,ly,lz] } of strips) glow[i*4+3]+=.8/(1+((x-lx)**2+(y-ly)**2+(z-lz)**2)*.15);
    }
    meshes.push(spriteCloud("Hall · "+name,material,{ seat:seats,glow }));
  }
  const seat=attribute("seat","vec4"), glow=attribute("glow","vec4");
  const phase=fract(seat.x.mul(7.13).add(seat.z.mul(3.71))).mul(6.283), t=seconds;
  const lit=vec3(1,.62,.3).mul(dot(glow.xyz,power)).add(vec3(.45,.62,.64).mul(glow.w));
  // A sprite's own `positionWorld` is its centre: take the fragment from the view.
  const nearby=smoothstep(.7,3.4,positionView.length()), above=cameraWorldMatrix.mul(vec4(positionView,1)).y.sub(floor);

  const mist=new SpriteNodeMaterial({ transparent:true,depthWrite:false });
  mist.positionNode=seat.xyz.add(vec3(sin(t.mul(.11).add(phase)).mul(1.7),sin(t.mul(.17).add(phase.mul(2))).mul(.16),cos(t.mul(.09).add(phase)).mul(1.4)));
  mist.scaleNode=vec2(seat.w,seat.w.mul(.42));
  mist.rotationNode=sin(t.mul(.05).add(phase)).mul(.22);
  mist.colorNode=lit.mul(.52).add(vec3(.018,.024,.024));
  mist.opacityNode=texture(map,uv()).a.mul(.3).mul(haze).mul(nearby).mul(smoothstep(0,.9,above));
  cloud("mist",MIST,()=>[x0+2.4+rand()*(x1-x0-4.8),floor+.5+rand()**2*2.1,z0+2.4+rand()*(z1-z0-4.8),4.6+rand()*4.6],mist);

  const dust=new SpriteNodeMaterial({ transparent:true,depthWrite:false,blending:AdditiveBlending });
  const fall=fract(seat.y.sub(t.mul(.035).mul(phase.mul(.12).add(.6))));
  dust.positionNode=vec3(seat.x.add(sin(t.mul(.21).add(phase)).mul(.8)),fall.mul(roof-1).add(floor+.1),seat.z.add(cos(t.mul(.17).add(phase.mul(1.7))).mul(.8)));
  // Flakes of ash turn over as they drift down.
  dust.scaleNode=vec2(seat.w,seat.w.mul(sin(t.mul(1.3).add(phase.mul(5))).abs().mul(.8).add(.2)));
  dust.rotationNode=phase.add(t.mul(.4));
  dust.colorNode=lit.mul(1.5);
  dust.opacityNode=smoothstep(.5,.16,uv().sub(.5).length()).mul(smoothstep(0,.04,fall)).mul(float(1).sub(smoothstep(.95,1,fall))).mul(.5);
  cloud("dust",DUST,()=>[x0+rand()*(x1-x0),rand(),z0+rand()*(z1-z0),.008+rand()**4*.034],dust);
  // The lamp weights above used the seat's 0–1 height: close enough for specks.

  const swarms=pools(hall).filter(p=>p.r>.62);
  const flies=new SpriteNodeMaterial({ transparent:true,depthWrite:false });
  const q=t.mul(phase.mul(.21).add(1.5)).add(phase.mul(9));
  flies.positionNode=seat.xyz.add(vec3(
    sin(q).mul(.42).add(sin(q.mul(2.7).add(phase)).mul(.19)),
    sin(q.mul(1.6).add(phase)).mul(.24).add(sin(q.mul(4.3)).mul(.06)),
    cos(q.mul(1.2)).mul(.42).add(cos(q.mul(3.1).add(phase)).mul(.17))));
  flies.scaleNode=vec2(seat.w,seat.w.mul(sin(t.mul(47).add(phase)).mul(.3).add(.7)));
  flies.rotationNode=q.mul(1.4);
  flies.colorNode=lit.mul(.055).add(vec3(.002));
  flies.opacityNode=smoothstep(.5,.3,uv().sub(.5).length());
  cloud("flies",FLIES,i=>{
    const p=swarms[i%swarms.length];
    return [p.x+(rand()-.5)*.8,floor+.45+rand()*.95,p.z+(rand()-.5)*.8,.016+rand()*.012];
  },flies);
  return { meshes,seconds,power,haze,dispose() {
    for (const m of [...meshes,map]) m.dispose();
  }};
}

export function HallAir({ hall,lamps,run,still }:{ hall:HallRoom; lamps:Fixture[]; run:GreenhouseRun; still:boolean }) {
  const cloud=useMemo(()=>air(hall,lamps),[hall,lamps]);
  useRoomResource(cloud);
  const { level }=useLevelSource(), { haze }=depthsLook(level.environment);
  useEffect(()=>{ cloud.haze.value=haze; },[cloud,haze]);
  useFrame((_,dt)=>{
    if (!usePlaySession.getState().playMenu) cloud.seconds.value+=Math.min(.05,dt)*(still ? .25 : 1);
    for (const i of [0,1,2]) cloud.power.value.setComponent(i,hallPower(i,run.hallSeconds,run.lift,still));
  });
  return <>{cloud.meshes.map(m=><primitive key={m.uuid} object={m} dispose={null} />)}</>;
}
