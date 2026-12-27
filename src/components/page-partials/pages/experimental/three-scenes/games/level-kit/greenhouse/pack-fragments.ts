import type { RapierContext, RapierRigidBody } from "@react-three/rapier";
import {
  Color, DataUtils, DoubleSide, DynamicDrawUsage, Group, InstancedBufferGeometry, InstancedMesh,
  MathUtils, Matrix4, Quaternion, Vector3, type BufferGeometry, type DataArrayTexture,
  type MeshStandardMaterial, type SkinnedMesh,
} from "three";
import { DROPPED_PROP_GROUPS } from "../physics-layers";
import type { BloodFx } from "../../../character-controller/rifle/rifle-blood";
import { settledFragments } from "./settled-fragments";
import { randomSequence } from "./geometry";
import { PackMaterial, PER_LAYER, poseBuffers, type PoseBuffers } from "./pack-poses";
import { PACK_LIMIT, type Runner } from "./pursuit";

export type FragmentWorld = Pick<RapierContext,"world"|"rapier">;
type Skin = SkinnedMesh<BufferGeometry,MeshStandardMaterial>;
type Capture = (r: Runner, buffers: PoseBuffers, i: number) => void;
const LIMIT = 50;
// A blast can catch the whole pack before earlier limbs have landed.
const CAPACITY = LIMIT + PACK_LIMIT;
const up = new Vector3(0,1,0);

// Each triangle belongs to exactly one branch. Keep the original vertex
// indices so every fragment can still read the shared animation atlas.
function partition(skin: Skin) {
  const { index, attributes:{skinIndex,skinWeight,position} } = skin.geometry;
  const branches = skin.skeleton.bones.map(b=>{
    const name = b.name.replace(/^mixamorig:?/,"");
    const side = name.startsWith("Left") ? 0 : 4;
    if (/ForeArm|Hand/.test(name)) return side+1;
    if (/Arm/.test(name)) return side;
    if (/UpLeg/.test(name)) return side+2;
    if (/Leg|Foot|Toe/.test(name)) return side+3;
    if (/Head|Neck/.test(name)) return 8;
    if (/Hips/.test(name)) return 9;
    if (/Veil/.test(name)) return 10;
    return 11;
  });
  const parts = [.12,.105,.15,.12,.12,.105,.15,.12,.21,.19,.075,.26]
    .map(radius=>({radius,faces:[] as number[]}));
  const sums = new Float32Array(parts.length);
  const vertex = (j:number) => index ? index.getX(j) : j;
  for (let j=0;j<(index?.count ?? position.count);j+=3) {
    sums.fill(0);
    for (let k=j;k<j+3;k++) {
      const v=vertex(k);
      for (let l=0;l<4;l++) sums[branches[skinIndex.getComponent(v,l)]]+=skinWeight.getComponent(v,l);
    }
    let winner=0;
    for (let k=1;k<sums.length;k++) if (sums[k]>sums[winner]) winner=k;
    parts[winner].faces.push(vertex(j),vertex(j+1),vertex(j+2));
  }
  return parts.filter(part=>part.faces.length);
}

// Fit a capsule to a sparse sample of the *current* bent limb. Only its
// physics proxy needs CPU coordinates. The skin stays on the GPU.
function capsuleFit(atlas: DataArrayTexture, {poseA:a,poseB:b}: PoseBuffers) {
  const {data,width,height}=atlas.image;
  const pixels=data as Uint16Array;
  const stride=width*height*4/PER_LAYER;
  const read=(frame:number,k:number)=>DataUtils.fromHalfFloat(pixels[frame*stride+k]);
  const points=Array.from({length:48},()=>new Vector3());
  const axis=new Vector3(), center=new Vector3(), rotation=new Quaternion();
  function farthest(from:Vector3) {
    let far=points[0], best=-1;
    for (const p of points) {
      const d=from.distanceToSquared(p);
      if (d>best) { far=p; best=d; }
    }
    return far;
  }
  return (faces:number[],i:number,radius:number,size:number)=>{
    const mix=MathUtils.lerp, weight=b.getW(i);
    const sample=(k:number)=>{
      const base=mix(read(a.getX(i),k),read(a.getY(i),k),a.getZ(i));
      return weight ? mix(base,mix(read(b.getX(i),k),read(b.getY(i),k),b.getZ(i)),weight) : base;
    };
    for (let n=0;n<points.length;n++) {
      const k=faces[Math.floor(n*faces.length/points.length)]*8;
      points[n].set(sample(k),sample(k+1),sample(k+2));
    }
    const start=farthest(points[0]), end=farthest(start);
    center.lerpVectors(start,end,.5);
    axis.subVectors(end,start);
    const half=Math.max(.01,axis.length()*.5-radius);
    rotation.setFromUnitVectors(up,axis.normalize());
    return {pivot:center.clone(),half:half*size,rotation};
  };
}

/** One fixed-size GPU batch per anatomical part, independent of the number
 * of kills. The living slot is free as soon as its pose has been copied. */
export function packFragments({world,rapier}: FragmentWorld, skin: Skin, atlas: DataArrayTexture, capture: Capture) {
  const group=new Group();
  group.name="Greenhouse · fragments";
  const material=new PackMaterial(atlas);
  material.map=skin.material.map;
  material.side=DoubleSide;
  material.roughness=.92;
  const buffers=poseBuffers(CAPACITY), fit=capsuleFit(atlas,buffers);
  const parts=partition(skin).map(({radius,faces})=>{
    const geometry=new InstancedBufferGeometry();
    geometry.setIndex(faces);
    for (const key of ["position","normal","uv"]) geometry.setAttribute(key,skin.geometry.attributes[key]);
    for (const [key,attr] of Object.entries(buffers)) geometry.setAttribute(key,attr);
    const mesh=new InstancedMesh(geometry,material,CAPACITY);
    mesh.setColorAt(0,new Color());
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.instanceColor!.setUsage(DynamicDrawUsage);
    mesh.frustumCulled=false;
    mesh.raycast=()=>{};
    geometry.instanceCount=0;
    group.add(mesh);
    return {radius,faces,mesh};
  });
  const settled=settledFragments();
  type Piece = {
    body:RapierRigidBody|null; pivot:Vector3; position:Vector3; orientation:Quaternion;
    radius:number; half:number; rotation:Quaternion; bled:boolean;
  };
  const active:{ pieces:Piece[]; size:number; tint:Color; age:number; resting:boolean; order:number }[]=[];
  const at=new Vector3(), velocity=new Vector3(), spin=new Vector3(), scale=new Vector3();
  const yaw=new Quaternion(), turn=new Quaternion(), matrix=new Matrix4();
  const stain=new Color("#c81d1e");
  let dirty=false, warm=true, order=0;
  function detach(p:Piece) {
    if (p.body && world.getRigidBody(p.body.handle)===p.body) world.removeRigidBody(p.body);
    p.body=null;
  }
  function release(i:number,archive=false) {
    for (const p of active[i].pieces) {
      if (archive && !p.body) {
        settled.add(p.position,turn.copy(p.orientation).multiply(p.rotation),p.radius,p.half);
      }
      detach(p);
    }
    const last=active.pop()!;
    if (i<active.length) {
      active[i]=last;
      for (const attr of Object.values(buffers)) attr.copyAt(i,attr,active.length);
    }
    dirty=true;
  }
  function compact(limit:number) {
    while (active.length>limit) {
      let oldest=0;
      for (let j=1;j<active.length;j++) if (active[j].order<active[oldest].order) oldest=j;
      if (!active[oldest].resting && active.length<CAPACITY) break;
      release(oldest,true);
    }
  }
  function launch(r:Runner,dir:Vector3,point:Vector3,damage:number,tint:Color,burst=1) {
    const size=r.size*(r.ground===undefined ? Math.min(1,r.age*5) : 1);
    if (size<=0) return;
    compact(LIMIT-1);
    const i=active.length, random=randomSequence(r.id*173);
    capture(r,buffers,i);
    buffers.tunnel.setXY(i,2,0);
    yaw.setFromAxisAngle(up,r.yaw);
    const force=1+MathUtils.smoothstep(damage,20,105)*.72;
    const pieces=parts.map(({radius,faces})=>{
      const {pivot,half,rotation}=fit(faces,i,radius,size);
      at.copy(pivot).multiplyScalar(size).applyQuaternion(yaw).add(r.position);
      // The hit carries the whole body forward, with a stronger radial kick
      // at the contact point and less acceleration on the heavier trunk.
      const impulse=force*(1.25-radius*2.1);
      const proximity=1-MathUtils.smoothstep(at.distanceTo(point),.1,1.65);
      const angle=random()*Math.PI*2;
      velocity.subVectors(at,point).normalize().multiplyScalar(2.4);
      velocity.x+=Math.cos(angle)*1.85;
      velocity.z+=Math.sin(angle)*1.85;
      velocity.y=2.3+random()*2.4+velocity.y*.45;
      velocity.addScaledVector(dir,2.7+2.3*proximity).multiplyScalar(impulse);
      velocity.y=Math.max(1.4,velocity.y);
      velocity.multiplyScalar(burst);
      spin.set(random()-.5,random()-.5,random()-.5).normalize().multiplyScalar((6+random()*8)*impulse*burst);
      const body=world.createRigidBody(rapier.RigidBodyDesc.dynamic()
        .setTranslation(at.x,at.y,at.z).setRotation(yaw)
        .setLinvel(velocity.x,velocity.y,velocity.z).setAngvel(spin)
        .setAngularDamping(1.25).setLinearDamping(.48).setCcdEnabled(true));
      world.createCollider(rapier.ColliderDesc.capsule(half,radius*size).setRotation(rotation)
        .setRestitution(.28).setFriction(.84).setCollisionGroups(DROPPED_PROP_GROUPS),body);
      return {body,pivot,position:at.clone(),orientation:yaw.clone(),radius:radius*size,half,rotation,bled:false};
    });
    const slot:typeof active[number]={pieces,size,tint:tint.clone().lerp(stain,.68),age:0,resting:false,order:order++};
    active.push(slot);
    dirty=true;
    return (points:Vector3[])=>{
      if (slot.resting || !active.includes(slot)) return false;
      // Keep embers attached to the separated pieces even after slot reuse.
      const indices=[pieces.length-1,0,4,8,1,5,9,3];
      points.forEach((p,j)=>{
        const piece=pieces[indices[j]%pieces.length];
        p.copy(piece.body?.translation() ?? piece.position);
      });
      return true;
    };
  }
  function step(dt:number,blood?:Pick<BloodFx,"landing">|null) {
    for (const slot of active) {
      if (slot.resting) continue;
      slot.age+=dt;
      slot.resting=true;
      for (const p of slot.pieces) {
        const body=p.body;
        if (!body) continue;
        p.position.copy(body.translation());
        p.orientation.copy(body.rotation());
        const slow=slot.age>.48 && velocity.copy(body.linvel()).lengthSq()<.64;
        if (slow && !p.bled && blood) p.bled=blood.landing(p.position,p.radius);
        // Keep the exact final transform on the GPU. Only retire the
        // collision proxy, and never freeze an airborne piece on a timer.
        if (body.isSleeping() || (slot.age>=4.5 && slow)) {
          detach(p);
          dirty=true;
        } else slot.resting=false;
      }
    }
    compact(LIMIT);
  }
  function draw() {
    if (!warm && !dirty && active.every(slot=>slot.resting)) return;
    if (dirty) for (const attr of Object.values(buffers)) attr.needsUpdate=true;
    for (let j=0;j<parts.length;j++) {
      const {mesh}=parts[j];
      mesh.visible=warm || !!active.length;
      mesh.geometry.instanceCount=active.length;
      if (!active.length) continue;
      for (let i=0;i<active.length;i++) {
        const {pieces,size,tint,resting}=active[i];
        if (resting && !dirty) continue;
        const {body,pivot,position,orientation}=pieces[j];
        turn.copy(body?.rotation() ?? orientation);
        at.copy(pivot).multiplyScalar(-size).applyQuaternion(turn).add(body?.translation() ?? position);
        mesh.setMatrixAt(i,matrix.compose(at,turn,scale.setScalar(size)));
        if (dirty) mesh.setColorAt(i,tint);
      }
      mesh.instanceMatrix.needsUpdate=true;
      if (dirty) mesh.instanceColor!.needsUpdate=true;
    }
    dirty=warm=false;
  }
  function clear() { while (active.length) release(active.length-1); settled.clear(); }
  return {group,settled:settled.group,launch,step,draw,clear,dispose() {
    clear();
    settled.dispose();
    for (const {mesh} of parts) { mesh.geometry.dispose(); mesh.dispose(); }
    material.dispose();
  }};
}
