import {
  CircleGeometry, Color, DynamicDrawUsage, Frustum, Group, InstancedBufferAttribute, InstancedBufferGeometry,
  InstancedMesh, MathUtils, Matrix4, MeshBasicMaterial, Object3D, Sphere, Vector3,
  type AnimationClip, type BufferGeometry, type Camera, type MeshStandardMaterial, type SkinnedMesh, type Vector3Like,
} from "three";
import { attribute } from "three/tsl";
import { SCENERY_QUERY } from "../physics-layers";
import { packFragments, type FragmentWorld } from "./pack-fragments";
import { bakePoses, PackMaterial, poseBuffers, poses, type PoseBuffers } from "./pack-poses";
import { fallPath, FALLS } from "./fall-take";
import { ATTACKS, PACK_LIMIT, Runner } from "./pursuit";
import { railFloor } from "./terrain";
import { thrownFrame } from "./thrown-take";
import type { BloodFx } from "../../../character-controller/rifle/rifle-blood";
import { FIRE_JOINTS } from "../../../character-controller/rifle/rifle-targets";

const tints = ["#bad29f","#c68365","#ccccbf","#8eaaa3","#cead77"].map(s => new Color(s));
const { smoothstep } = MathUtils;
// Ease through the edge of the camera corridor. A body beyond the pilot
// always stays solid, even if its feet are right beside the crosshair.
function opacity(eye: Vector3, pilot: Vector3Like, feet: Vector3) {
  const dx = eye.x-pilot.x, dz = eye.z-pilot.z;
  const x = feet.x-pilot.x, z = feet.z-pilot.z;
  const length = Math.max(.1, Math.hypot(dx,dz)), along = (x*dx+z*dz)/length;
  if (along<=0 || along>=length+.65) return 1;
  const across = Math.abs(x*dz-z*dx)/length;
  const above = pilot.y + (eye.y-pilot.y)*along/length - feet.y;
  return 1 - .85*smoothstep(along,0,.55)*(1-smoothstep(along,length,length+.65))
    *(1-smoothstep(across,.56,1.32))*(1-smoothstep(above,2.05,2.65));
}

type Clip = typeof poses.sprint;
const stances = [poses.idle,poses.prowl,poses.lean];
const strides = [poses.sprint,poses.reach,poses.run];
/** Bodies on their way down. They no longer count, so they get room of their own. */
const FALLERS = 12;
export const PACK_BODIES = PACK_LIMIT+FALLERS;
/** A killed body goes a little faster through the rest of the recording. */
const FALL_RATE = 1.2;
type Shot = { dir:Vector3; point:Vector3 };
type FallBlood = Pick<BloodFx,"landing"> & Partial<Pick<BloodFx,"rupture">>;

function sample(out: InstancedBufferAttribute, i: number, clip: Clip, phase: number, weight: number) {
  const frame = phase*(clip === poses.call || clip === poses.clawLeft || clip === poses.claw || clip === poses.bite || clip === poses.leap ? clip.count-1 : clip.count);
  const k = Math.floor(frame);
  out.setXYZW(i,clip.first+k,clip.first+(k+1)%clip.count,frame-k,weight);
}

function pose(r: Runner, buffers: PoseBuffers, i: number, alpha = 1) {
  const {poseA:a,poseB:b,tunnel,impact} = buffers;
  const {chest,catch: follow} = r.impact;
  if (Number.isFinite(r.passage)) tunnel.setXY(i,r.passage,r.size);
  else tunnel.setXY(i,2,0);
  impact.setXYZW(i,chest.x,chest.y,chest.z,follow.y);
  tunnel.setZ(i,follow.x);
  tunnel.setW(i,follow.z);
  const idle = (r.age/(3.4+1.5*r.paceVariation) + r.id*.37)%1;
  const stance = stances[r.strideStyle];
  const swing = r.swing || r.impact.swing;
  const sprint = r.strideStyle === 2 && !r.upright ? poses.sprint : strides[r.strideStyle];
  let first = r.gait < 1 ? stance : poses.walk;
  let second = r.gait < 1 ? poses.walk : sprint;
  let blend = r.gait < 1 ? r.gait : r.gait-1;
  let next = r.phase;
  if (r.thrownFor) {
    // The recorded body bends by itself. An extra lean would tilt it off the floor.
    impact.setXYZW(i,0,0,0,0);
    tunnel.setZ(i,0);
    tunnel.setW(i,0);
    const frame = thrownFrame(r.thrownFor), k = Math.floor(frame), { first: start } = poses.thrown;
    a.setXYZW(i,start+k,start+Math.min(k+1,poses.thrown.count-1),frame-k,alpha);
    const settle = 1-smoothstep(r.thrownFor,0,.1);
    if (settle) {
      sample(a,i,r.gait<.5 ? stance : sprint,r.gait<.5 ? idle : r.phase,alpha);
      b.setXYZW(i,start+k,start+Math.min(k+1,poses.thrown.count-1),frame-k,1-settle);
    } else b.setW(i,0);
    return;
  }
  if (r.reelWeight) {
    // The recorded body bends by itself, so the springs only add a little on top.
    const w = smoothstep(r.reelWeight,0,1), {take,land} = FALLS[r.fallSide], clip = poses[take], keep = 1-.7*w;
    const frame = Math.min(clip.count-1.001,r.reel/land*(clip.count-1)), k = Math.floor(frame);
    impact.setXYZW(i,chest.x*keep,chest.y*keep,chest.z*keep,follow.y*keep);
    tunnel.setZ(i,follow.x*keep);
    tunnel.setW(i,follow.z*keep);
    if (w===1) {
      a.setXYZW(i,clip.first+k,clip.first+k+1,frame-k,alpha);
      b.setW(i,0);
    } else {
      if (r.gallop > .5) sample(a,i,poses.gallop,r.gallopPhase,alpha);
      else sample(a,i,r.gait<.5 ? stance : r.gait<1.5 ? poses.walk : sprint,r.gait<.5 ? idle : r.phase,alpha);
      b.setXYZW(i,clip.first+k,clip.first+k+1,frame-k,w);
    }
    return;
  }
  if (r.call) {
    if (r.call<.78) {
      first = poses.feed;
      second = poses.call;
      next = r.call;
      blend = smoothstep(r.call,0,.11);
    } else {
      first = poses.call;
      second = poses.gallop;
      next = r.gallopPhase;
      blend = 1-r.kneel;
    }
  } else if (r.feeding) {
    first = poses.idle;
    second = poses.feed;
    next = (r.age/2.85)%1;
    blend = smoothstep(r.feeding,0,1);
  } else if (r.climb) {
    first = r.gait < 1 ? stance : sprint;
    second = poses.climb;
    blend = r.climb;
  } else if (r.gallop) {
    first = Number.isFinite(r.passage) ? poses.crawl : r.gait<.5 ? stance : r.gait<1.5 ? poses.walk : sprint;
    second = poses.gallop;
    next = r.gallopPhase;
    blend = r.gallop;
  } else if (r.crouch) {
    first = sprint;
    second = poses.crawl;
    blend = r.crouch;
  } else if (swing) {
    first = r.gait < .5 ? stance : r.gait < 1.5 ? poses.walk : sprint;
    const { end } = ATTACKS[r.attack];
    second = r.attack==="claw" && r.overhead ? poses.clawLeft : poses[r.attack];
    next = Math.min(1,swing/end);
    blend = smoothstep(Math.min(swing,end-swing),0,.125);
    if (r.attack==="bite") blend *= smoothstep(r.bite,0,1);
    // Cancel damage immediately, but let the raised arm finish its arc.
    if (!r.swing && r.hp) blend *= 1-smoothstep(r.impact.time,0,.16);
  }
  if (blend===1) {
    sample(a,i,second,next,alpha);
    b.setW(i,0);
  } else {
    const phase = first===poses.call ? r.call : first===poses.feed ? (r.age/2.85)%1 : first===stance || first===poses.idle ? idle : r.phase;
    sample(a,i,first,phase,alpha);
    sample(b,i,second,next,blend);
  }
}

export function packMesh(scene: Object3D, clips: AnimationClip[], physics: FragmentWorld, rises: Group[]) {
  const group = new Group();
  group.name = "Greenhouse · pursuit";
  group.userData.camExcludeCollision = true;
  const skin = scene.getObjectByProperty("isSkinnedMesh",true) as SkinnedMesh<BufferGeometry,MeshStandardMaterial>;
  const {atlas,anchors} = bakePoses(scene,clips,physics.rapier,rises);
  const samplePose=poseBuffers(1), first=new Vector3(), second=new Vector3();
  function firePoints(r: Runner, out: Vector3[]) {
    pose(r,samplePose,0);
    const {poseA:a,poseB:b}=samplePose;
    const joint=(v:Vector3,j:number,f:InstancedBufferAttribute)=>v
      .fromArray(anchors,3*(FIRE_JOINTS.length*f.getX(0)+j))
      .lerp(first.fromArray(anchors,3*(FIRE_JOINTS.length*f.getY(0)+j)),f.getZ(0));
    out.forEach((v,j)=>{
      joint(v,j,a);
      if (b.getW(0)) v.lerp(joint(second,j,b),b.getW(0));
      if (j!==6) {
        v.y-=1.46; v.z-=.07;
        v.applyEuler(object.rotation.set(r.impact.chest.x,r.impact.chest.y,r.impact.chest.z,"XYZ"));
        v.y+=1.46-r.impact.catch.y; v.z+=.07;
      }
      v.multiplyScalar(r.size).applyEuler(object.rotation.set(-r.pitch,r.yaw,0,"YXZ")).add(r.position);
    });
  }
  const batch = (geometry: InstancedBufferGeometry, mat: PackMaterial | MeshBasicMaterial) => {
    // Three r177 fixes the size of the matrix uniform on first draw.
    // Keep mesh.count at capacity and vary only geometry.instanceCount.
    const mesh = new InstancedMesh(geometry,mat,PACK_BODIES);
    mesh.frustumCulled = false;
    mesh.raycast = () => {};
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    geometry.instanceCount = 0;
    mesh.visible = false;
    group.add(mesh);
    return mesh;
  };
  function actors(transparent: boolean) {
    const material = new PackMaterial(atlas);
    material.map = skin.material.map;
    material.roughness = .86;
    material.emissiveMap = skin.material.emissiveMap;
    material.emissive.set("#ff6125");
    material.emissiveIntensity = 9;
    if (transparent) {
      material.transparent = true;
      material.depthWrite = false;
      material.opacityNode = attribute("poseA","vec4").w;
    }
    const geometry = new InstancedBufferGeometry();
    geometry.setIndex(skin.geometry.index);
    for (const key of ["position","normal","uv"]) geometry.setAttribute(key,skin.geometry.attributes[key]);
    const buffers = poseBuffers(PACK_BODIES);
    for (const [key,buffer] of Object.entries(buffers)) geometry.setAttribute(key,buffer);
    const mesh = batch(geometry,material);
    mesh.setColorAt(0,tints[0]);
    mesh.instanceColor!.setUsage(DynamicDrawUsage);
    return { mesh,buffers };
  }
  const solid = actors(false), foreground = actors(true);
  const shade = new MeshBasicMaterial({color:"#141a17",transparent:true,opacity:.43,depthWrite:false});
  const circle = new CircleGeometry(1,10).rotateX(-Math.PI/2);
  const disc = new InstancedBufferGeometry();
  disc.setIndex(circle.index);
  disc.setAttribute("position",circle.attributes.position);
  disc.setAttribute("normal",circle.attributes.normal);
  const shadow = batch(disc,shade);
  const all = [solid.mesh,foreground.mesh,shadow];
  const fragments = packFragments(physics,skin,atlas,pose);
  group.add(fragments.group,fragments.settled);
  const object = new Object3D(), projection = new Matrix4(), frustum = new Frustum();
  const sphere = new Sphere(new Vector3(),1.85);
  let firstDraw = true;
  const fallers: { body:Runner; shot:Shot; speed:number; pieces?:ReturnType<typeof shatter>; landed:boolean }[] = [];
  const ray = new physics.rapier.Ray(new Vector3(),new Vector3());

  function draw(camera: Camera, pack: Runner[], pilot?: Vector3Like) {
    for (const mesh of all) mesh.geometry.instanceCount = 0;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),camera.coordinateSystem);
    for (let n=0; n<pack.length+fallers.length; n++) {
      const r = n<pack.length ? pack[n] : fallers[n-pack.length].body;
      if (!r.alive) continue;
      sphere.center.copy(r.position).y += 1;
      if (!frustum.intersectsSphere(sphere)) continue;
      const alpha = pilot ? opacity(camera.position,pilot,r.position) : 1;
      const {mesh,buffers} = alpha<1 ? foreground : solid;
      const i = mesh.geometry.instanceCount++;
      pose(r,buffers,i,alpha);
      const k = r.size*(r.ground === undefined ? Math.min(1,r.age*5) : 1);
      object.position.copy(r.position);
      object.scale.setScalar(k);
      object.rotation.set(-r.pitch,r.yaw,0,"YXZ");
      object.updateMatrix();
      mesh.setColorAt(i,tints[r.id%tints.length]);
      mesh.setMatrixAt(i,object.matrix);

      if (r.passage<=0) continue;
      const off = Math.abs(r.side);
      object.position.y = (r.ground ?? railFloor(off)) + .046;
      object.rotation.set(off>2.3 && off<4.8 ? -.41*Math.sign(r.side) : 0, 0, 0);
      const radius = k*smoothstep(r.passage,0,.7);
      object.scale.set(.59*radius,1,.79*radius);
      object.updateMatrix();
      shadow.setMatrixAt(shadow.geometry.instanceCount++,object.matrix);
    }
    for (const mesh of all) {
      // Three builds the pipeline even for an empty draw. Prepare the
      // transparent pass here, before an attacker first crosses the camera.
      mesh.visible = firstDraw || mesh.geometry.instanceCount > 0;
      if (!mesh.geometry.instanceCount) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) {
        mesh.instanceColor.needsUpdate = true;
        mesh.geometry.attributes.poseA.needsUpdate = true;
        mesh.geometry.attributes.poseB.needsUpdate = true;
        mesh.geometry.attributes.tunnel.needsUpdate = true;
        mesh.geometry.attributes.impact.needsUpdate = true;
      }
    }
    fragments.draw();
    firstDraw = false;
  }

  function shatter(r: Runner, dir: Vector3, point: Vector3, damage: number) {
    return fragments.launch(r,dir,point,damage,tints[r.id%tints.length]);
  }

  /** Let a body killed by a round go down in its own time. It breaks up on the
   * floor. Undefined when there is no room for that. */
  function fell(r: Runner, dir: Vector3, point: Vector3) {
    const side = r.knocked(dir);
    if (!side || fallers.length>=FALLERS) return;
    const {land} = FALLS[side], going = r.reelWeight>0 && r.fallSide===side;
    const from = Math.max(.1,going ? r.reel : 0);
    const reach = (fallPath(side,land)-fallPath(side,from))*r.size, way = Math.sign(reach);
    ray.origin.x = r.position.x; ray.origin.y = r.position.y+.9; ray.origin.z = r.position.z;
    ray.dir.x = Math.sin(r.yaw)*way; ray.dir.y = 0; ray.dir.z = Math.cos(r.yaw)*way;
    // The head lands further out than the hips.
    if (physics.world.castRay(ray,Math.abs(reach)+1.1*r.size,true,undefined,SCENERY_QUERY)) return;
    const body = new Runner();
    Object.assign(body,{ id:r.id,active:true,hp:1,age:r.age,size:r.size,paceVariation:r.paceVariation,yaw:r.yaw,ground:r.ground,
      side:r.side,phase:r.phase,gait:r.gait,fallSide:side,reel:from,reelWeight:going ? r.reelWeight : .001 });
    body.position.copy(r.position);
    body.impact.chest.copy(r.impact.chest);
    body.impact.catch.copy(r.impact.catch);
    const faller: typeof fallers[number] = { body,shot:{dir:dir.clone(),point:point.clone()},speed:FALL_RATE,landed:false };
    fallers.push(faller);
    return (points: Vector3[]) => {
      if (faller.landed) return faller.pieces?.(points) ?? false;
      firePoints(body,points);
      return true;
    };
  }

  function step(dt: number, blood?: FallBlood|null) {
    for (let i=fallers.length-1; i>=0; i--) {
      const faller = fallers[i], {body:r,shot} = faller, {land} = FALLS[r.fallSide];
      r.impact.step(dt);
      r.reelWeight = Math.min(1,r.reelWeight+dt/.09);
      const from = r.reel;
      r.reel = Math.min(land,from+dt*faller.speed);
      const travel = (fallPath(r.fallSide,r.reel)-fallPath(r.fallSide,from))*r.size;
      r.position.x += Math.sin(r.yaw)*travel;
      r.position.z += Math.cos(r.yaw)*travel;
      if (r.reel<land) continue;
      // Struck from below by the floor, the pieces keep sliding the way it fell.
      const out = shot.dir.clone().setY(0).normalize();
      const under = r.position.clone().addScaledVector(out,.5*r.size);
      under.y += .05;
      faller.pieces = fragments.launch(r,out,under,10,tints[r.id%tints.length],.5);
      faller.landed = true;
      fallers.splice(i,1);
      blood?.rupture?.(under.clone().setY(r.position.y+.3),out);
    }
    fragments.step(dt,blood);
  }

  function clear() {
    fallers.length = 0;
    fragments.clear();
  }

  return { group, draw, shatter, fell, firePoints, step, clear, dispose() {
    fragments.dispose();
    for (const mesh of all) { mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose(); }
    atlas.dispose();
  } };
}
