import type { RapierContext } from "@react-three/rapier";
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, DynamicDrawUsage, MathUtils,
  Mesh, MeshBasicMaterial, Vector3,
} from "three";
import { BLAST_RANGE } from "../enemies/area-weapons";
import { SCENERY_QUERY } from "../physics-layers";

const SEGMENTS = 72;
const TAU = Math.PI * 2;
// Radius, lift and opacity across the rolling front. The thin crest is
// brighter than the low veil of dust trailing it.
const profile = [
  [.38,.02,0], [.78,.05,.023], [.95,.085,.06], [.992,.062,.16], [1,.025,.087], [1.024,.015,0],
];
const stride = profile.length;

export type BlastWorld = Pick<RapierContext,"world"|"rapier">;

export function shockWave({world,rapier}: BlastWorld) {
  const positions=new BufferAttribute(new Float32Array(SEGMENTS*stride*3),3).setUsage(DynamicDrawUsage);
  const colors=new BufferAttribute(new Float32Array(SEGMENTS*stride*4),4);
  const geometry=new BufferGeometry();
  const indices:number[]=[];
  const directions=Array.from({length:SEGMENTS},(_,i)=>{
    for (let j=0;j<stride;j++) {
      const k=i*stride+j, next=(k+stride)%(SEGMENTS*stride);
      colors.setXYZW(k,1,.66,.27,profile[j][2]);
      if (j) indices.push(k-1,next-1,k,k,next-1,next);
    }
    const angle=i*TAU/SEGMENTS;
    return new Vector3(Math.cos(angle),0,Math.sin(angle));
  });
  geometry.setAttribute("position",positions);
  geometry.setAttribute("color",colors);
  geometry.setIndex(indices);
  const mesh=new Mesh(geometry,new MeshBasicMaterial({
    vertexColors:true,depthWrite:false,transparent:true,blending:AdditiveBlending,toneMapped:false,
  }));
  mesh.name="Grenade · pressure wave";
  mesh.visible=mesh.frustumCulled=false;
  mesh.renderOrder=1;
  mesh.raycast=()=>{};
  const distances=new Float32Array(SEGMENTS);
  const ray=new rapier.Ray(new Vector3(),new Vector3());
  const down=new Vector3(0,-1,0), origin=new Vector3();
  let height=0;

  // Probe scenery once at detonation, ignoring the player and enemy sensors.
  // A grenade hitting a chest still lifts dust from the ground below it.
  function start(at:Vector3) {
    ray.origin=at;
    ray.dir=down;
    const hit=world.castRayAndGetNormal(ray,BLAST_RANGE,true,undefined,SCENERY_QUERY);
    const normal=hit?.normal;
    height=hit && normal && normal.y>.55 ? hit.timeOfImpact : Infinity;
    mesh.visible=false;
    distances.fill(BLAST_RANGE);
    if (!normal || !Number.isFinite(height)) return height;
    mesh.position.copy(at);
    mesh.position.y-=height;
    origin.copy(mesh.position).y+=.09;
    ray.origin=origin;
    for (let i=0;i<SEGMENTS;i++) {
      const dir=directions[i];
      dir.y=-(normal.x*dir.x+normal.z*dir.z)/normal.y;
      ray.dir=dir;
      distances[i]=world.castRay(ray,BLAST_RANGE,true,undefined,SCENERY_QUERY)?.timeOfImpact ?? BLAST_RANGE;
    }
    return height;
  }
  function reach(angle:number) {
    return distances[(Math.round(angle*SEGMENTS/TAU)%SEGMENTS+SEGMENTS)%SEGMENTS];
  }
  function draw(age:number) {
    const travel=BLAST_RANGE*(1-Math.exp(-8*age));
    mesh.visible=age<.56 && travel>height;
    if (!mesh.visible) return;
    const radius=Math.sqrt(travel*travel-height*height);
    const fade=1-MathUtils.smoothstep(age,.14,.56);
    mesh.material.opacity=fade;
    for (let i=0;i<SEGMENTS;i++) {
      const dir=directions[i];
      for (let j=0;j<stride;j++) {
        const [fraction,lift]=profile[j];
        const r=Math.min(distances[i],radius*fraction);
        positions.setXYZ(i*stride+j,r*dir.x,r*dir.y+lift*fade+.018,r*dir.z);
      }
    }
    positions.needsUpdate=true;
  }
  return {mesh,start,draw,reach,dispose() {
    geometry.dispose();
    mesh.material.dispose();
  }};
}
