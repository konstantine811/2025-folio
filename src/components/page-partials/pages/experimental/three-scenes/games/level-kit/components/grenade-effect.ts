import {
  DynamicDrawUsage, Group, IcosahedronGeometry, InstancedMesh, MathUtils, MeshStandardMaterial,
  Object3D, PointLight, Vector3, type Camera, type Texture,
} from "three";
import { Billboards } from "../../../vfx-engine/vfxs/billboards";
import { billboardBatch } from "../../../vfx-engine/vfxs/vfx-billboard-batch";
import type { Grenade } from "../enemies/area-weapons";
import { GRENADE_LIMIT } from "../player-loadout";
import { shockWave, type BlastWorld } from "./shock-wave";

const {smoothstep,randFloat:rand}=MathUtils;
const TAU=Math.PI*2;
const CHIPS=21, SPARKS=196, PUFFS=38, FANS=35, LIFE=1.65;

function burst(physics:BlastWorld) {
  const wave=shockWave(physics);
  const at=new Vector3();
  const plumes=Array.from({length:PUFFS},()=>({
    offset:new Vector3(),size:0,spin:0,shade:0,life:0,skirt:false,
  }));
  const rays=Array.from({length:FANS*3},()=>({
    dir:new Vector3(),length:0,width:0,life:0,
  }));
  const chips=Array.from({length:CHIPS},()=>({
    v:new Vector3(),size:0,spin:0,range:0,
  }));
  function start(origin:Vector3) {
    at.copy(origin);
    const height=wave.start(at);
    const phase=rand(0,TAU);
    for (const [i,a] of plumes.entries()) {
      // A dense rolling core and a faster skirt kicked up at floor level.
      const skirt=a.skirt=i>=PUFFS/2 && height<2.8;
      const angle=phase+i*2.4;
      const r=Math.min(wave.reach(angle)*.88,skirt ? rand(1.55,2.22) : rand(.26,1.5));
      a.size=skirt ? rand(.68,1.13) : rand(1.06,1.59);
      const y=skirt ? .65*a.size-height : rand(.8,1.29)-Math.min(height*.46,.78);
      a.offset.set(Math.cos(angle)*r,y,Math.sin(angle)*r);
      a.shade=skirt ? rand(.35,.87) : rand(.16,.6);
      a.spin=rand(-1,1);
      a.life=skirt ? rand(.68,1.14) : rand(1.1,LIFE);
    }
    for (let i=0;i<FANS;i++) {
      const angle=phase+TAU*(i+Math.random())/FANS;
      const slope=rand(.18,.54), range=rand(2.65,3.57);
      for (let j=0;j<3;j++) {
        const a=rays[i*3+j], theta=angle+rand(-.042,.042);
        a.dir.set(Math.cos(theta),slope+rand(-.08,.08),Math.sin(theta));
        a.length=Math.min(wave.reach(theta),range*rand(.88,1.06));
        a.width=j ? rand(.021,.033) : rand(.048,.106);
        a.life=rand(.24,.41);
      }
    }
    for (const a of chips) {
      const angle=rand(0,TAU), speed=rand(14,30);
      a.v.set(Math.cos(angle)*speed,rand(1.2,6.1),Math.sin(angle)*speed);
      a.spin=rand(-26,26);
      a.size=rand(.026,.094);
      a.range=wave.reach(angle)/speed;
    }
    return height;
  }
  return {at,wave,plumes,rays,chips,start,age:Infinity,height:0};
}
type Burst=ReturnType<typeof burst>;

function casingFragment() {
  const shape=new IcosahedronGeometry();
  const points=shape.attributes.position;
  for (let i=0;i<points.count;i++) {
    const x=points.getX(i), y=points.getY(i), z=points.getZ(i);
    // A bent sliver with a tapered, torn end.
    points.setXYZ(i,x+.18*y,y+.97*x*x+.33*z,z*(1-.61*x));
  }
  shape.computeVertexNormals();
  return shape;
}

/** The flame and blast share the wizard game's WebGPU particle path.
 * All motion is sampled in simulation seconds, including the pressure front. */
export function grenadeEffect(physics:BlastWorld,dustMap:Texture) {
  const mesh=new Group();
  mesh.name="Grenade effects";
  const bursts=Array.from({length:GRENADE_LIMIT},()=>burst(physics));
  const dust=new Billboards(PUFFS*GRENADE_LIMIT,true,{map:dustMap,columns:1,rows:1});
  const glow=new Billboards((FANS*6+24)*GRENADE_LIMIT,false);
  const sparks=billboardBatch(SPARKS*GRENADE_LIMIT,false,-15,4.3);
  const chips=new InstancedMesh(casingFragment(),new MeshStandardMaterial({
    color:0x766557,emissive:0x231e18,roughness:.56,metalness:.24,
  }),CHIPS*GRENADE_LIMIT);
  chips.instanceMatrix.setUsage(DynamicDrawUsage);
  chips.raycast=()=>{};
  chips.frustumCulled=false;
  chips.count=0;
  dust.mesh.name="Grenade · dust";
  glow.mesh.name="Grenade · flash and trails";
  glow.mesh.renderOrder=1;
  sparks.mesh.name="Grenade · sparks";
  chips.name="Grenade · debris";
  sparks.mesh.renderOrder=4;
  const light=new PointLight(0xffca83,0,9,2);
  mesh.add(...bursts.map(b=>b.wave.mesh),dust.mesh,glow.mesh,sparks.mesh,chips,light);
  const p=new Vector3(),right=new Vector3(),up=new Vector3(),piece=new Object3D();
  let next=0,time=0;

  function blast(at:Vector3) {
    const b=bursts[next++%bursts.length];
    b.height=b.start(at);
    b.age=-1;
  }
  function scatter(at:Vector3) {
    sparks.emit(SPARKS,()=>{
      const angle=rand(0,TAU), speed=rand(1.6,17), lift=rand(5,30);
      const size=.012+.034*Math.random()**2;
      return {
        position:[at.x,at.y+.12,at.z],direction:[Math.cos(angle)*speed,lift,Math.sin(angle)*speed],
        speed:1,lifeTime:[time,Math.min(lift/15,rand(.39,1.22))],
        colorStart:"#ffac39",colorEnd:"#ff660b",scale:[size,size*1.12,1],
        rotation:[0,0,0],rotationSpeed:[0,0,0],
      };
    });
  }

  function cloud(camera:Camera,{at,age,plumes,height}:Burst) {
    const spread=1-Math.exp(-10*age), heat=1-smoothstep(age,.04,.38);
    const rise=1-smoothstep(age,.1,.89);
    const opacity=smoothstep(age,.005,.105);
    for (const a of plumes) {
      const t=age/a.life;
      if (t>=1) continue;
      const radius=a.size*(.23+.76*spread+.53*t);
      p.copy(at).addScaledVector(a.offset,spread+.31*t);
      // Flatten the base and keep the soft part of the sprite at the
      // contact plane. A hard depth cut through its centre reads as a line.
      const tall=radius*(a.skirt ? .76 : .93);
      p.y=Math.max(p.y+.56*t*t,at.y-height+tall*.89);
      const shade=a.shade*(.38+.62*rise);
      const warm=heat*a.shade*a.shade*(a.skirt ? 1 : .26);
      const angle=a.spin*(a.skirt ? .24+.42*t : 2.6+1.32*t);
      dust.add(camera,p.x,p.y,p.z,radius*1.08,tall,shade+warm*3.2,shade*.94+warm*1.19,
        shade*.94+warm*.55,.94*opacity*(1-smoothstep(t,.18,.92)),angle);
    }
  }

  function flash(camera:Camera,{age,at,rays,height}:Burst) {
    if (age>.48) return;
    const hot=Math.exp(-age*18);
    const size=.87+2.6*(1-Math.exp(-age*19));
    glow.add(camera,at.x,at.y+.15,at.z,size,size*.94,5.8,3.7,1.59,hot);
    const strength=hot*165;
    if (strength>light.intensity) {
      light.intensity=strength;
      light.position.copy(at).y+=.74;
    }
    // Project each jet into the camera plane to foreshorten the ones
    // travelling towards the viewer, keeping their tips radial as we turn.
    const spread=1-Math.exp(-11*age);
    const fall=Math.min(height*.52,.78)*spread;
    for (const a of rays) {
      const t=age/a.life;
      if (t>=1) continue;
      const distance=a.length*spread;
      const u=a.dir.dot(right),v=a.dir.dot(up),angle=Math.atan2(v,u);
      const width=a.width*(1-.19*t);
      const length=distance*Math.hypot(u,v)*(.36-.18*t);
      const alpha=(1-smoothstep(t,.26,1))*spread;
      p.copy(at).addScaledVector(a.dir,distance*.91);
      p.y+=.08-fall;
      glow.add(camera,p.x,p.y,p.z,length,width,1.65,.87,.21,alpha,angle);
      if (a.width>.04) {
        glow.add(camera,p.x,p.y,p.z,length*1.5,width*3.2,1,.48,.094,alpha*.54,angle);
      }
    }
  }

  function debris({age,at,height,chips:fragments}:Burst) {
    if (age>1.26) return;
    for (const a of fragments) {
      const scale=a.size*(1-smoothstep(age,.83,1.26));
      const flight=(a.v.y+Math.sqrt(a.v.y*a.v.y+36*height))/18;
      const bounce=Math.max(0,age-flight);
      const travel=.18*(1-Math.exp(-5.56*(age-.57*bounce)));
      piece.position.copy(at).addScaledVector(a.v,Math.min(travel,a.range));
      piece.position.y=at.y+scale*.39+(bounce>0
        ? -height+Math.max(0,bounce*(.31*(18*flight-a.v.y)-9*bounce))
        : age*(a.v.y-9*age));
      const spin=a.spin*Math.min(age,flight+.18);
      const tumble=1-smoothstep(bounce,.04,.26);
      piece.rotation.set(spin*tumble,spin*.77,spin*.37*tumble);
      piece.scale.set(scale*2.1,scale*.32,scale*.68);
      piece.updateMatrix();
      chips.setMatrixAt(chips.count++,piece.matrix);
    }
  }

  function draw(camera:Camera,dt:number,shells:readonly {flight:Grenade|null}[]) {
    time+=dt;
    right.setFromMatrixColumn(camera.matrixWorld,0);
    up.setFromMatrixColumn(camera.matrixWorld,1);
    chips.count=0;
    light.intensity=0;
    for (const {flight:g} of shells) {
      if (!g) continue;
      for (let j=0;j<5;j++) {
        p.copy(g.position).addScaledVector(g.velocity,-.007*j);
        const size=.19-.018*j;
        glow.add(camera,p.x,p.y+.055,p.z,size,size,2.1,1.05-.19*j,.12,1-.2*j);
        if (g.resting) break;
      }
    }
    for (const b of bursts) {
      if (b.age>=LIFE) continue;
      if (b.age<0) {
        b.age=0;
        // Back to front, once. Keep this order as the cloud rolls to
        // avoid sudden jumps in opacity during camera turns.
        p.setFromMatrixColumn(camera.matrixWorld,2);
        b.plumes.sort((a,c)=>p.dot(a.offset)-p.dot(c.offset));
        scatter(b.at);
      } else b.age+=dt;
      b.wave.draw(b.age);
      cloud(camera,b);
      flash(camera,b);
      debris(b);
    }
    chips.visible=chips.count>0;
    if (chips.visible) chips.instanceMatrix.needsUpdate=true;
    sparks.draw(camera,time);
    dust.commit();
    glow.commit();
  }
  return {mesh,draw,blast,connect:sparks.connect,dispose() {
    for (const b of bursts) b.wave.dispose();
    chips.geometry.dispose(); chips.material.dispose(); chips.dispose();
    dust.dispose(); glow.dispose(); sparks.dispose(); light.dispose();
  }};
}
