import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useState } from "react";
import {
  Color, DodecahedronGeometry, DynamicDrawUsage, InstancedBufferGeometry, InstancedMesh, MeshStandardMaterial,
  Object3D, Vector3,
} from "three";
import { attribute, mix, vec3 } from "three/tsl";
import type { MeshStandardNodeMaterial } from "three/webgpu";
import { gridMaterial } from "../../grid-material";
import { useGroundMesh } from "../../landscape/use-rock-ground";
import type { LevelObject, Vec3 } from "../../level.types";
import { usePlaySession } from "../../play-session";
import { randomSequence } from "../geometry";
import { Fracture, MasonryField, panelGeometry } from "./fracture";

const chipped = new WeakMap<MeshStandardNodeMaterial,MeshStandardNodeMaterial>();
// One copy per finish, however many walls wear it. It goes with its original.
function chippedFinish(base: MeshStandardNodeMaterial) {
  const known = chipped.get(base);
  if (known) return known;
  const m = base.clone();
  chipped.set(base,m);
  function retire() {
    base.removeEventListener("dispose",retire);
    chipped.delete(base);
    m.dispose();
  }
  base.addEventListener("dispose",retire);
  const cut = attribute("spall","vec2");
  m.colorNode = mix(base.colorNode!,vec3(.86,.83,.77).mul(cut.y),cut.x);
  return m;
}

export function BreakableSurface({field,size,material}:{
  field:MasonryField; size:Vec3; material:MeshStandardNodeMaterial;
}) {
  const ref = useGroundMesh(true);
  const finish = useMemo(()=>chippedFinish(material),[material]);
  const [w,h,d] = size;
  const blank = useMemo(()=>panelGeometry([w,h,d],false),[w,h,d]);
  const [broken,setBroken] = useState<Fracture>();
  useLayoutEffect(()=>{
    let current:Fracture|undefined;
    const face = {
      mesh:ref.current!, size:[w,h,d] as Vec3,
      hit(p:Vector3,axis:"x"|"z",sign:number) {
        if(!current) {
          current=new Fracture([w,h,d]);
          setBroken(current);
        }
        current.strike(p,axis,sign);
      }
    };
    field.faces.add(face);
    return () => {
      field.faces.delete(face);
      current?.geometry.dispose();
      blank.dispose();
    };
  },[field,blank,w,h,d,ref]);
  return <mesh ref={ref} castShadow receiveShadow geometry={broken?.geometry ?? blank} material={finish} dispose={null} />;
}

export function BunkerSurface({field,object}:{field:MasonryField;object:LevelObject}) {
  return <BreakableSurface field={field} size={object.scale} material={gridMaterial(object.color ?? "#888888")}/>;
}

// Three r177 may use uniform matrices. Each draw must stay under 64 KiB.
const BATCH = 800, CAPACITY = 3*BATCH;
function fragmentMesh() {
  const g = new DodecahedronGeometry(1);
  const pos = g.attributes.position;
  for (let i=0;i<pos.count;i++) {
    const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
    pos.setXYZ(i,x+.19*y+.22*z, y*.48+.2*x*z+.13*Math.sin(6*z),z-.28*x*y);
  }
  g.computeVertexNormals();
  const instances = new InstancedBufferGeometry();
  for (const [key,attr] of Object.entries(g.attributes)) instances.setAttribute(key,attr);
  const mesh = new InstancedMesh(instances,new MeshStandardMaterial({roughness:.94,flatShading:true}),BATCH);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.name="Concrete · fragments";
  mesh.setColorAt(0,new Color());
  // Keep the shader's matrix array capacity fixed as the visible count grows.
  mesh.instanceColor!.setUsage(DynamicDrawUsage);
  mesh.raycast=()=>{};
  instances.instanceCount=0;
  mesh.frustumCulled=false;
  mesh.receiveShadow=true;
  return mesh;
}

function rubble(floor:number, review:boolean, origin?:Vec3) {
  const rand = randomSequence(711);
  const meshes=Array.from({length:CAPACITY/BATCH},fragmentMesh);
  const stamp=new Object3D();
  const paint=new Color();
  const active=new Map<number,{p:Vector3; v:Vector3; r:number; spin:number; angle:number}>();
  let cursor=0;
  function add(p:Vector3,r:number,v?:Vector3) {
    const slot=cursor++%CAPACITY, i=slot%BATCH;
    const mesh=meshes[Math.floor(slot/BATCH)];
    active.delete(slot);
    mesh.geometry.instanceCount=Math.max(mesh.geometry.instanceCount,i+1);
    mesh.setColorAt(i,paint.set(rand()<.19?"#516662":rand()<.43?"#847e72":"#cfc5af").multiplyScalar((v ? .59 : .26)+rand()*.6));
    const angle = rand()*6.28;
    if (v) active.set(slot,{p,v,r,angle,spin:rand()*24-12});
    stamp.position.copy(p);
    stamp.rotation.set(0,angle,0);
    stamp.scale.set(r,r*(.39+rand()*.78),r*(.42+rand()*.55));
    stamp.updateMatrix();
    mesh.setMatrixAt(i,stamp.matrix);
    mesh.instanceColor!.needsUpdate=mesh.instanceMatrix.needsUpdate=true;
  }
  if(review || origin) for(let i=0;i<390;i++) {
    const edge = i%3===0;
    const offset = .12+rand()**3*1.5;
    const r=.018+rand()**2*.175;
    const x=edge?rand()*9.4-4.7:(i%2 ? -1 : 1)*(4.82-offset);
    const z=edge?9.92-offset:1.6+rand()*8;
    add(origin ? new Vector3(origin[0]-z,origin[1]+r*.29,origin[2]+x) : new Vector3(x,r*.29,z),r);
  }
  function burst(point:Vector3,n:Vector3) {
    for(let i=0;i<14;i++) {
      const r = .016+rand()**1.65*(i<5 ? .155 : .068);
      const v = new Vector3(n.z,0,-n.x).multiplyScalar((rand()-.5)*5)
        .addScaledVector(n,.42+rand()**2*4.8);
      v.y = rand()*4.3-1;
      add(point.clone().addScaledVector(n,r+.018),r,v);
    }
  }
  function step(dt:number) {
    if(!active.size)return;
    for(const [i,piece] of active) {
      const {p,v,r}=piece;
      v.y -= 9.81*dt;
      p.addScaledVector(v,dt);
      piece.angle += piece.spin*dt;
      if(review) {
        if(Math.abs(p.x)>4.95-r){p.x=Math.sign(p.x)*(4.95-r);v.x*=-.4;}
        if(p.z<r||p.z>10-r){p.z=Math.max(r,Math.min(p.z,10-r));v.z*=-.4;}
      }
      if(p.y<=floor+r*.28) {
        p.y=floor+r*.28;
        v.y=Math.abs(v.y)*.33;
        v.x*=.58;v.z*=.58;
        piece.spin*=.6;
        if(v.y<.45)active.delete(i);
      }
      stamp.position.copy(p);
      stamp.rotation.set(active.has(i)?piece.angle:0,piece.angle,active.has(i)?piece.angle*.59:0);
      stamp.scale.set(r,r*.66,r*.77);
      stamp.updateMatrix();
      const mesh=meshes[Math.floor(i/BATCH)];
      mesh.setMatrixAt(i%BATCH,stamp.matrix);
      mesh.instanceMatrix.needsUpdate=true;
    }
  }
  return {meshes,burst,step};
}

export function Rubble({field,floor,review,origin}:{field:MasonryField;floor:number;review:boolean;origin?:Vec3}) {
  const pile=useMemo(()=>rubble(floor,review,origin),[floor,review,origin]);
  useLayoutEffect(()=>{
    field.onDebris=pile.burst;
    return ()=>{
      field.onDebris=undefined;
      for (const mesh of pile.meshes) {
        mesh.geometry.dispose();
        mesh.material.dispose();
        mesh.dispose();
      }
    };
  },[field,pile]);
  useFrame((_,dt)=>{
    const state=usePlaySession.getState();
    if(!state.playMenu && state.playStatus==="ready")pile.step(Math.min(.05,dt));
  });
  return <>{pile.meshes.map(mesh=><primitive key={mesh.uuid} object={mesh} dispose={null}/>)}</>;
}
