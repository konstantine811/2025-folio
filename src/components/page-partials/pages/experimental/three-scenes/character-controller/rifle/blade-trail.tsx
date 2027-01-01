import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import { AdditiveBlending, BufferAttribute, DoubleSide, Vector3, type Group } from "three";
import { edgeTurn } from "./leading-edge";
import { rifleRuntime as r, useRifle } from "./rifle-store";
import { bladeModel } from "./weapons";

const HANDLE = new Vector3(0,0,1), ACROSS = new Vector3(1,0,0);

/** World-space afterimage of the last 95–140 ms of the cutting edge. */
export function BladeTrail({socket,pair,left=false}:{socket:Group;pair:boolean;left?:boolean}) {
  const strip = useMemo(()=>{
    const samples = Array.from({length:16},()=>({point:new Vector3(),base:new Vector3(),age:1}));
    const positions = new BufferAttribute(new Float32Array(samples.length*9),3);
    const colors = new BufferAttribute(new Float32Array(samples.length*9),3);
    const index:number[]=[];
    for(let i=0;i<samples.length-1;i++) for(const a of [3*i,3*i+1]) index.push(a,a+1,a+3,a+3,a+1,a+4);
    return {samples,positions,colors,index:new BufferAttribute(new Uint16Array(index),1),serial:0};
  },[]);
  const life = pair ? .095 : .14;
  useFrame((_,dt)=>{
    const {samples,positions,colors}=strip;
    // The arc hangs in the air while the edge is stopped by a body.
    if(r.bite>0) dt*=.25;
    for(const sample of samples) sample.age+=dt;
    if(strip.serial!==r.blades.serial) {
      for(const sample of samples) sample.age=1;
      strip.serial=r.blades.serial;
    }
    const { hand } = r.blades.move;
    const active = !pair || !hand || hand === (left ? "left" : "right");
    if (active && socket.visible && !r.kick && r.sinceShot>.17 && r.sinceShot<.78) {
      const head = samples.pop()!;
      head.age=0;
      const [base,tip] = bladeModel(pair ? "dual" : "sword", useRifle.getState().look).trail, ahead = pair && !left ? .06 : 0;
      const turn = edgeTurn(socket), over = Math.PI*r.blades.flip;
      socket.localToWorld(head.point.set(tip[0],tip[1],tip[2]+ahead).applyAxisAngle(HANDLE,turn).applyAxisAngle(ACROSS,over));
      socket.localToWorld(head.base.set(base[0],base[1],base[2]+ahead).applyAxisAngle(HANDLE,turn).applyAxisAngle(ACROSS,over));
      samples.unshift(head);
      const {edge,serial}=r.blades;
      edge.base.copy(head.base);
      edge.tip.copy(head.point);
      edge.serial=serial;
    }
    if(samples[0].age>life+dt) return;
    for (let i=0;i<samples.length;i++) {
      const s = samples[i], k=i*3;
      const intensity = Math.max(0,1-s.age/life)**2;
      if (i && !intensity) {
        s.base.copy(samples[i-1].base);
        s.point.copy(samples[i-1].point);
      }
      const a=s.base,b=s.point;
      positions.setXYZ(k,a.x,a.y,a.z);
      positions.setXYZ(k+1,.1*a.x+.9*b.x,.1*a.y+.9*b.y,.1*a.z+.9*b.z);
      positions.setXYZ(k+2,b.x,b.y,b.z);
      colors.setXYZ(k,0,0,0);
      colors.setXYZ(k+1,.09*intensity,.17*intensity,.22*intensity);
      colors.setXYZ(k+2,.72*intensity,.81*intensity,.85*intensity);
    }
    positions.needsUpdate=colors.needsUpdate=true;
  });
  return <mesh frustumCulled={false} raycast={()=>{}}>
    <bufferGeometry attributes={{position:strip.positions,color:strip.colors}} index={strip.index}/>
    <meshBasicMaterial transparent vertexColors depthWrite={false} side={DoubleSide} fog={false}
      blending={AdditiveBlending} toneMapped={false}/>
  </mesh>;
}
