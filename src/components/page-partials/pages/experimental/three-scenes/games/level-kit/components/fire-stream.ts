import { AdditiveBlending, Group, MathUtils, PointLight, Vector3, type Camera } from "three";
import { Billboards } from "../../../vfx-engine/vfxs/billboards";
import { billboardBatch } from "../../../vfx-engine/vfxs/vfx-billboard-batch";
import { FLAME_RANGE, type Burning } from "../enemies/area-weapons";
import { fireSheet } from "./fire-sheet";

const rand=()=>Math.random()-.5;
const {smoothstep}=MathUtils;
const up=new Vector3(0,1,0);

export function fireStream() {
  const mesh=new Group();
  mesh.name="Flamethrower";
  const fire=new Billboards(1024,true,fireSheet());
  fire.mesh.renderOrder=4;
  fire.mesh.material.toneMapped=false;
  const glow=new Billboards(960,false);
  glow.mesh.renderOrder=5;
  glow.mesh.material.blending=AdditiveBlending;
  const sparks=billboardBatch(1800,false,-1.2), smoke=billboardBatch(320,true,1.5);
  sparks.mesh.renderOrder=6;
  // Keep light count stable through ignition and extinction on WebGPU.
  const light=new PointLight(0xff7226,0,5,2);
  mesh.add(smoke.mesh,fire.mesh,glow.mesh,sparks.mesh,light);
  const parcels=Array.from({length:80},()=>({
    p:new Vector3(),v:new Vector3(),age:1,life:0,seed:0,
  }));
  const muzzle=new Vector3(), axis=new Vector3(), p=new Vector3(), gust=new Vector3();
  let fuel=0,reach=0,next=0,time=0,feed=0;
  function spray(from:Vector3,heading:Vector3,length:number) {
    muzzle.copy(from);
    axis.copy(heading);
    reach=length;
    fuel=.12;
  }
  function embers(pos:Vector3,count:number,jet=false) {
    if (!count) return;
    sparks.emit(count,()=>{
      const size=jet ? .013+Math.random()*.024 : .007+.025*Math.random()**2;
      gust.set(rand()*1.65,1.3+Math.random()*2,rand()*1.65);
      if (jet) gust.addScaledVector(axis,4+Math.random()*10);
      return {
        position:[pos.x+rand()*.2,pos.y+rand()*.19,pos.z+rand()*.2],
        direction:gust.toArray(),speed:1,lifeTime:[time,jet ? .16+Math.random()*.22 : .25+Math.random()*.75],
        colorStart:Math.random()<.16 ? "#ffce64" : "#ff5b13",colorEnd:"#b51d06",
        scale:[size,size*(1.1+Math.random()*2),1],rotation:[0,0,rand()*.9],rotationSpeed:[0,0,rand()*3],
      };
    });
  }
  function soot(pos:Vector3) {
    const size=.39+Math.random()*.41;
    smoke.emit(1,()=>({
      position:[pos.x,pos.y+.22,pos.z],direction:[rand()*.86,.76+Math.random()*.7,rand()*.86],
      speed:1,lifeTime:[time,.62+Math.random()*.64],colorStart:"#372e2c",colorEnd:"#707789",
      scale:[size,size*1.23,1],rotation:[0,0,rand()*3],rotationSpeed:[0,0,rand()*2],
    }));
  }
  function draw(camera:Camera,dt:number,burning:Iterable<Burning>) {
    time+=dt;
    let nearest=Infinity;
    const e=camera.matrixWorld.elements;
    const angle=Math.atan2(-axis.dot(p.set(e[0],e[1],e[2])),axis.dot(p.set(e[4],e[5],e[6])));
    const frame=Math.floor(time*36);
    if (fuel>0 && dt>0) {
      feed+=Math.min(fuel,dt)*114;
      fuel-=dt;
      while (feed>=1) {
        feed--;
        const a=parcels[next++%parcels.length];
        const speed=23+Math.random()*5;
        a.age=feed/114; a.life=reach/speed;
        a.seed=Math.random()*32;
        gust.set(rand(),rand(),rand()).projectOnPlane(axis).multiplyScalar(4.1);
        a.v.copy(axis).multiplyScalar(speed).add(gust);
        a.p.copy(muzzle).addScaledVector(a.v,a.age);
        if (a.age<a.life && Math.random()<.48) embers(a.p,1,true);
      }
    }
    if (fuel>0) {
      for (let i=0;i<10;i++) {
        const d=i*.078;
        if (d>=reach) break;
        p.copy(muzzle).addScaledVector(axis,d);
        const s=.06+d*.16;
        glow.add(camera,p.x,p.y,p.z,s,s*1.5,d<.18 ? .34 : 1,.48,1-d,.75,angle);
      }
    }
    for (const a of parcels) {
      if (a.age>=a.life) continue;
      const t=a.age/a.life;
      const width=.07+Math.sqrt(a.age)*.71;
      const alpha=(1-smoothstep(t,.63,1))*.79;
      const {x,y,z}=a.p;
      const tilt=angle*(1-t*.38)+.65*Math.sin(a.seed+time*7);
      fire.add(camera,x,y,z,width,width*1.69,1,.91-.47*t,.8,alpha,tilt,frame+Math.floor(a.seed));
      glow.add(camera,x,y,z,width*1.32,width*1.55,1,.18*(1-t),.008,alpha*.31,tilt);
      if (dt && a.age+dt>=a.life && reach<FLAME_RANGE-.05) {
        embers(a.p,2);
        if (Math.random()<.18) soot(a.p);
      }
      a.p.addScaledVector(a.v,dt);
      a.v.y+=dt*11;
      a.age+=dt;
    }
    for (const b of burning) {
      const fade=smoothstep(b.remaining,0,b.pieces ? .8 : .52);
      const hot=b.pieces ? .42*fade : smoothstep(b.remaining,1.91,2.4);
      const distance=b.points[0].distanceToSquared(camera.position);
      if (distance<nearest) {
        nearest=distance;
        light.position.copy(b.points[0]).addScaledVector(up,.3).addScaledVector(b.dir,-.44);
        light.intensity=(4+3*hot+Math.sin(time*28)*1.2)*fade;
      }
      for (let j=0;j<b.points.length;j++) {
        const pos=b.points[j];
        const phase=b.age*11+j*9.7;
        const s=(j===0 ? .24 : j===3 ? .13 : .18)*(.65+.38*hot+.23*Math.sin(phase))*fade;
        const h=s*(1.5+.33*Math.cos(phase*1.4));
        // Rooted flames move with the animated joints. Detached cinders
        // stay in world space and trail behind a runner or flying limb.
        p.copy(pos).addScaledVector(b.dir,-s*.51);
        p.y+=h*.53;
        fire.add(camera,p.x,p.y,p.z,s,h,1,.83+.14*hot,.9,fade*(.72+.25*hot),.24*Math.sin(phase),frame+7*j);
        glow.add(camera,p.x,p.y-.04,p.z,s*2.7,s*2.7,1,.065+.06*hot,.006,.46*fade);
        if (dt>0) {
          embers(pos,Math.floor((18+6*hot)*dt*fade+Math.random()));
          if (j<4 && Math.random()<dt*3.8*fade) soot(pos);
        }
      }
    }
    if (nearest===Infinity) light.intensity=0;
    smoke.draw(camera,time); sparks.draw(camera,time);
    fire.commit(); glow.commit();
    return Math.min(1,light.intensity/7)*(1-smoothstep(nearest,25,256));
  }
  return {mesh,draw,spray,get active(){ return fuel>0; },connect() {
    const stopSparks=sparks.connect(), stopSmoke=smoke.connect();
    return ()=>{stopSparks();stopSmoke();};
  },dispose() {
    sparks.dispose(); smoke.dispose(); fire.dispose(); glow.dispose(); light.dispose();
  }};
}
