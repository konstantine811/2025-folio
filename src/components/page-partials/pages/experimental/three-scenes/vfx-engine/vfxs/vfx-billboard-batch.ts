import type { VFXEmitterSettings } from "@/types/three/vfx-particles.model";
import { Color, Vector3, type Camera } from "three";
import { Billboards } from "./billboards";
import { useVFXStore } from "./vfx-store";

// WebGPU path for the wizard game's emitter contract. Keep the particle
// clock in simulation time so pausing Play freezes both drift and fading.
export function billboardBatch(capacity:number, smoke:boolean, gravity:number, drag=0) {
  const batch=new Billboards(capacity,smoke);
  const mesh=batch.mesh;
  const pool=Array.from({length:capacity},()=>({
    origin:new Vector3(), velocity:new Vector3(), start:new Color(), end:new Color(),
    birth:0, life:0, width:0, height:0, angle:0, spin:0,
  }));
  const color=new Color(), p=new Vector3();
  let cursor=0,until=0;
  const receive=(count:number,setup:()=>VFXEmitterSettings)=>{
    for (let i=0;i<count;i++) {
      const s=setup(), a=pool[cursor++%capacity];
      a.origin.fromArray(s.position);
      a.velocity.fromArray(s.direction).multiplyScalar(s.speed);
      a.start.set(s.colorStart);
      a.end.set(s.colorEnd);
      [a.birth,a.life]=s.lifeTime;
      until=Math.max(until,a.birth+a.life);
      [a.width,a.height]=s.scale;
      a.angle=s.rotation[2]; a.spin=s.rotationSpeed[2];
    }
  };
  const name="level-kit-"+mesh.uuid;
  const store=useVFXStore.getState();
  function draw(camera:Camera,time:number) {
    if (time>=until) { batch.commit(); return; }
    for (const a of pool) {
      const age=time-a.birth;
      if (age<0 || age>=a.life) continue;
      const f=age/a.life;
      // Integrate linear drag analytically so fast sparks slow down the
      // same way at every frame rate. Zero drag is ordinary free fall.
      const travel=drag ? -Math.expm1(-age*drag)/drag : age;
      p.copy(a.origin).addScaledVector(a.velocity,travel);
      p.y+=gravity*(drag ? (age-travel)/drag : .5*age*age);
      const scale=smoke ? .35+f : 1-.62*f;
      color.copy(a.start).lerp(a.end,f).multiplyScalar(smoke ? 1 : 5);
      batch.add(camera,p.x,p.y,p.z,a.width*scale,a.height*scale,color.r,color.g,color.b,
        smoke ? .39*Math.sin(Math.PI*f) : 1-f*f,a.angle+age*a.spin);
    }
    batch.commit();
  }
  return {mesh,draw,connect() {
    store.registerEmitter(name,receive);
    return ()=>store.unRegisterEmitter(name);
  },emit(count:number,setup:()=>VFXEmitterSettings) {
    store.emit(name,count,setup);
  },dispose:()=>batch.dispose()};
}
