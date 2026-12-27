import {
  Matrix4, DataArrayTexture, DataUtils, DynamicDrawUsage, HalfFloatType, InstancedBufferAttribute, MathUtils, Quaternion, Vector3,
  type AnimationClip, type Group, type Object3D, type SkinnedMesh,
} from "three";
import { MeshStandardNodeMaterial, type Node, type NodeBuilder } from "three/webgpu";
import { attribute, If, int, ivec2, mix, normalLocal, positionLocal, rotate, smoothstep, textureLoad,
  varyingProperty, vec3, vec4, vertexIndex } from "three/tsl";
import { rotateBoneWorld, setBoneWorldQuaternion } from "../../../character-controller/character-animation/ik-utils";
import { BITE, clawFrame, IDLE_CYCLE, RUN_CYCLE, SPRINT_CYCLE, WALK_CYCLE } from "../enemies/stalker-motion";
import { clipPlayer, takeBuild, takeSeconds, zombieClip, type ZombieTake } from "../enemies/zombie-takes";
import { limb } from "../enemies/climb-pose";
import { stalkerRig } from "../enemies/stalker-rig";
import { CRAWL_STRIDE, GALLOP_STRIDE, HIND_PLANT } from "./crawlway";
import { falls, FALLS } from "./fall-take";
import { ATTACKS, LEAP, PREY, SWIPE } from "./pursuit";
import type { Physics } from "../enemies/enemy-fall";
import { bakeThrow } from "./thrown-take";
import { FIRE_JOINTS } from "../../../character-controller/rifle/rifle-targets";

let used = 0;
const range = (count: number) => ({ first: (used += count) - count, count });
export const poses = {
  sprint: range(18),
  claw: range(22),
  /** The same recorded swipe with the other arm. */
  clawLeft: range(22),
  idle: range(12),
  walk: range(30),
  crawl: range(14),
  bite: range(28),
  leap: range(16),
  feed: range(16),
  reach: range(14),
  run: range(20),
  climb: range(20),
  prowl: range(8),
  lean: range(8),
  call: range(16),
  gallop: range(24),
  thrown: range(28),
  death: range(28),
  dying: range(28),
};
const FRAMES = used;
/** WebGPU stops at 256 layers. Two poses share one. */
export const PER_LAYER = 2;

// Keep the original planted feet and root. Restore the mixer sample after
// each take, including bones that have no key on the following frame.
function runningStyles(model: Object3D) {
  const bone = (name: string) => model.getObjectByName("mixamorig"+name)!;
  const spine = bone("Spine"), neck = bone("Neck");
  const sides = ["Left","Right"].map((name,i)=>({
    sign:i ? -1 : 1, arm:bone(name+"Arm"), fore:bone(name+"ForeArm"),
    hand:bone(name+"Hand"), tip:bone(name+"HandMiddle4"),
  }));
  const joints = [spine,neck,...sides.flatMap(s=>[s.arm,s.fore,s.hand])];
  const q = new Quaternion(), x = new Vector3(1,0,0), z = new Vector3(0,0,1);
  const aim = new Vector3(), pole = new Vector3(), bend = limb();
  return (phase:number, reaching:boolean, waiting=false) => {
    const original = joints.map(j=>j.quaternion.clone());
    const beat = phase*2*Math.PI, rock = Math.sin(beat);
    // One stalker leads low with its left hand. Another lists to one
    // side, with a slack wrist and a wide counter-swing for balance.
    const pitch = waiting ? (reaching ? .38 : .15)+.09*rock : reaching ? .32+.06*rock : -.21+.09*rock;
    rotateBoneWorld(spine,q.setFromAxisAngle(x,pitch));
    rotateBoneWorld(spine,q.setFromAxisAngle(z,reaching ? -.11 : .19+.14*rock));
    rotateBoneWorld(neck,q.setFromAxisAngle(x,-.8*pitch));
    rotateBoneWorld(neck,q.setFromAxisAngle(z,reaching ? .21 : -.37));
    for (const {sign,arm,fore,hand,tip} of sides) {
      if (reaching && sign<0) continue;
      const swing = Math.cos(beat-.36)*sign*(waiting ? .38 : 1);
      if (waiting && reaching) aim.set(.43+.11*rock,1.23+.18*rock,.92-.4*swing);
      else if (reaching) aim.set(.43+.12*rock,1.66+.17*rock,1.28-.15*swing);
      else if (sign<0) aim.set(-.41,1.03+.08*rock,.04-.33*swing);
      else aim.set(.95+.1*rock,1.52-.18*swing,.32-.63*swing);
      bend(arm,fore,hand,aim,pole.set(sign,-.45,-.65));
      tip.getWorldPosition(aim).sub(hand.getWorldPosition(pole)).normalize();
      rotateBoneWorld(hand,q.setFromUnitVectors(aim,pole.set(-sign*.13,reaching ? -.25 : -.88,reaching ? 1 : .45).normalize()));
    }
    return () => joints.forEach((j,i)=>j.quaternion.copy(original[i]));
  };
}

// Source frames of the Stalker's pounce: crouch, push, contact, recovery.
function leapFrame(t: number) {
  const { take, land } = LEAP, crouch = take*.62, { mapLinear } = MathUtils;
  if (t < crouch) return 10*t/crouch;
  if (t < take) return mapLinear(t,crouch,take,10,16);
  if (t < land) return mapLinear(t,take,land,16,40);
  return mapLinear(t,land,ATTACKS.leap.end,40,64);
}

// The stance travels back at ground speed. During flight a smooth return
// carries the limb from trailing extension to the next plant.
function boundStep(phase:number, contact:number, span:number) {
  const t = (phase-contact+1)%1;
  const swing = Math.max(0,(t-span)/(1-span));
  return {
    reach:GALLOP_STRIDE*(span*.5-t+MathUtils.smoothstep(swing,0,1)),
    lift:Math.sin(swing*Math.PI),
  };
}

// A low, four-point scramble. Opposite hand and foot support the body
// together. During contact they travel backwards at the root's speed.
function scramble(model: Object3D) {
  const bone = (name: string) => model.getObjectByName("mixamorig"+name)!;
  const hips = bone("Hips"), spine = bone("Spine"), neck = bone("Neck"), head = bone("Head");
  const veil = model.getObjectByName("Veil01")!;
  const sides = ["Left","Right"].map((side,i) => ({
    sign: i ? -1 : 1, thigh:bone(side+"UpLeg"), shin:bone(side+"Leg"), foot:bone(side+"Foot"),
    arm:bone(side+"Arm"), fore:bone(side+"ForeArm"), hand:bone(side+"Hand"), tip:bone(side+"HandMiddle4"),
  }));
  const rest = [hips,spine,neck,head,veil,...sides.flatMap(s=>[s.thigh,s.shin,s.foot,s.arm,s.fore,s.hand])]
    .map(joint=>({joint,rotation:joint.quaternion.clone()}));
  const x = new Vector3(1,0,0), q = new Quaternion(), flat = new Quaternion();
  const a = new Vector3(), b = new Vector3(), goal = new Vector3(), pole = new Vector3();
  const bend = limb();
  const plant = (root: Object3D, joint: Object3D, end: Object3D) => bend(root,joint,end,goal,pole);
  return (phase:number, motion:"crawl"|"call"|"gallop") => {
    for (const {joint,rotation} of rest) joint.quaternion.copy(rotation);
    const beat = phase*Math.PI*2;
    if (motion==="gallop") {
      // Hands land just apart. The hind legs fold under the pelvis, push
      // together and trail during suspension, with a slight leading side.
      const load = Math.cos(beat-1.27), stretch = Math.cos(beat+.82);
      hips.position.set(.045*Math.sin(beat),.88+.14*load,-.11-.1*stretch).divideScalar(model.scale.x);
      rotateBoneWorld(spine,q.setFromAxisAngle(x,1.31+.26*load));
      rotateBoneWorld(neck,q.setFromAxisAngle(x,-1.13-.2*load));
      rotateBoneWorld(veil,q.setFromAxisAngle(x,1+.12*Math.sin(beat)));
      for (const {sign,thigh,shin,foot,arm,fore,hand,tip} of sides) {
        const leg = boundStep(phase,HIND_PLANT+(sign>0 ? 0 : .1),.245);
        const paw = boundStep(phase,sign>0 ? .1 : 0,.26);
        foot.getWorldQuaternion(flat);
        goal.set(sign*(.28+.11*leg.lift),.255+.53*leg.lift,-.38+leg.reach);
        pole.set(sign*.63,.09,1);
        plant(thigh,shin,foot);
        setBoneWorldQuaternion(foot,flat);
        rotateBoneWorld(foot,q.setFromAxisAngle(x,leg.lift*(.83-.55*leg.reach)));
        goal.set(sign*(.39+.1*paw.lift),.285+.48*paw.lift,.62+paw.reach);
        pole.set(sign,.36,-1);
        plant(arm,fore,hand);
        tip.getWorldPosition(a).sub(hand.getWorldPosition(b)).normalize();
        rotateBoneWorld(hand,q.setFromUnitVectors(a,goal.set(sign*.09,-.32-.5*paw.lift,1).normalize()));
      }
      return;
    }
    if (motion==="call") {
      // The feeder answers the pilot from its knees. Both knees and palms stay
      // where they were and only the gaze snaps round. The neck unwinds as the
      // whole body pivots for push-off.
      const {smoothstep} = MathUtils;
      hips.position.set(0,.56,-.045).divideScalar(model.scale.x);
      const glance = smoothstep(phase,0,.14);
      const voice = smoothstep(phase,.09,.26)*(1-smoothstep(phase,.63,.83));
      const push = smoothstep(phase,.78,1);
      const yaw = -1.46*glance*(1-push);
      const shake = .056*voice*Math.sin(beat*6);
      rotateBoneWorld(spine,q.setFromAxisAngle(x,1.63-.28*glance-.09*voice));
      rotateBoneWorld(neck,q.setFromAxisAngle(x,.2-1.15*glance));
      rotateBoneWorld(head,q.setFromAxisAngle(x,-.43*glance-.43*voice+shake));
      rotateBoneWorld(neck,q.setFromAxisAngle(pole.set(0,1,0),yaw*.54));
      rotateBoneWorld(head,q.setFromAxisAngle(pole,yaw*.46+shake));
      rotateBoneWorld(veil,q.setFromAxisAngle(x,.92+.04*glance));
      for (const {sign,thigh,shin,foot,arm,fore,hand,tip} of sides) {
        foot.getWorldQuaternion(flat);
        goal.set(sign*.35,.25,-.5);
        pole.set(sign*.7,-1,.58);
        plant(thigh,shin,foot);
        setBoneWorldQuaternion(foot,flat);
        goal.set(sign*.35,.39,.78+sign*.1);
        pole.set(sign,.36,-1);
        plant(arm,fore,hand);
        hand.getWorldPosition(a);
        tip.getWorldPosition(b).sub(a).normalize();
        rotateBoneWorld(hand,q.setFromUnitVectors(b,goal.set(-sign*.7,-.58,.44).normalize()));
      }
      return;
    }
    // Low enough for the lintel of the duct. The recorded scramble is not.
    hips.position.set(.055*Math.sin(beat),.8+.04*Math.cos(2*beat),-.13).divideScalar(model.scale.x);
    rotateBoneWorld(spine,q.setFromAxisAngle(x,1.34));
    rotateBoneWorld(neck,q.setFromAxisAngle(x,-.87));
    rotateBoneWorld(veil,q.setFromAxisAngle(x,.86+.05*Math.cos(beat)));
    for (const { sign,thigh,shin,foot,arm,fore,hand,tip } of sides) {
      const t = (phase+(sign<0 ? .5 : 0))%1;
      const lift = Math.sin(Math.max(0,t-.5)*2*Math.PI);
      const reach = CRAWL_STRIDE*(t<.5 ? .25-t : t-.75);
      foot.getWorldQuaternion(flat);
      goal.set(sign*.26,.255+.3*lift,-.43+reach);
      pole.set(sign*.56,0,1);
      plant(thigh,shin,foot);
      setBoneWorldQuaternion(foot,flat);
      const swing = Math.sin(Math.min(.5,t)*2*Math.PI);
      goal.set(sign*.48,.285+.22*swing,.6-reach);
      pole.set(sign,.25,-1);
      plant(arm,fore,hand);
      hand.getWorldPosition(a);
      tip.getWorldPosition(b).sub(a).normalize();
      rotateBoneWorld(hand,q.setFromUnitVectors(b,goal.set(sign*.1,-.32,1).normalize()));
    }
  };
}

const WIDTH = 1024;

// Bake the fixed stalker skin only. The bind-space vertices and the four
// influences are constant across the entire atlas. Each pose needs just
// one world transform per bone, instead of four matrix products per vertex.
function poseSkin(skin:SkinnedMesh) {
  const {index,attributes:{position,skinIndex,skinWeight}}=skin.geometry;
  const {bones,boneInverses}=skin.skeleton;
  const rest=new Float64Array(position.count*3), weights=new Float64Array(position.count*4);
  const offsets=new Uint32Array(weights.length), matrices=new Float64Array(bones.length*16);
  const points=new Float32Array(rest.length), normals=new Float32Array(rest.length);
  const base=new Vector3(), transform=new Matrix4(), world=new Matrix4();
  for(let i=0;i<position.count;i++) {
    base.fromBufferAttribute(position,i).applyMatrix4(skin.bindMatrix).toArray(rest,i*3);
    for(let j=0;j<4;j++) {
      weights[i*4+j]=skinWeight.getComponent(i,j);
      offsets[i*4+j]=16*skinIndex.getComponent(i,j);
    }
  }
  const faces=index?.array ?? Uint32Array.from({length:position.count},(_,i)=>i);
  function sample() {
    world.multiplyMatrices(skin.matrixWorld,skin.bindMatrixInverse);
    for(let i=0;i<bones.length;i++)
      transform.multiplyMatrices(bones[i].matrixWorld,boneInverses[i]).premultiply(world).toArray(matrices,i*16);
    for(let i=0,k=0;i<points.length;i+=3,k+=4) {
      const x=rest[i],y=rest[i+1],z=rest[i+2];
      let px=0,py=0,pz=0;
      for(let j=k;j<k+4;j++) {
        const w=weights[j], b=offsets[j];
        if(!w) continue;
        px+=(x*matrices[b]+y*matrices[b+4]+z*matrices[b+8]+matrices[b+12])*w;
        py+=(x*matrices[b+1]+y*matrices[b+5]+z*matrices[b+9]+matrices[b+13])*w;
        pz+=(x*matrices[b+2]+y*matrices[b+6]+z*matrices[b+10]+matrices[b+14])*w;
      }
      points[i]=px;points[i+1]=py;points[i+2]=pz;
    }
    // Same area-weighted normals as computeVertexNormals, with no temporary
    // BufferGeometry. Normalize once while writing out the half floats.
    normals.fill(0);
    for(let i=0;i<faces.length;i+=3) {
      const a=faces[i]*3,b=faces[i+1]*3,c=faces[i+2]*3;
      const x=points[c]-points[b],y=points[c+1]-points[b+1],z=points[c+2]-points[b+2];
      const u=points[a]-points[b],v=points[a+1]-points[b+1],w=points[a+2]-points[b+2];
      const nx=y*w-z*v, ny=z*u-x*w, nz=x*v-y*u;
      for(let j=i;j<i+3;j++) {
        const p=faces[j]*3;
        normals[p]+=nx; normals[p+1]+=ny; normals[p+2]+=nz;
      }
    }
  }
  return {points,normals,sample};
}

// Each half of a layer is one pose. Two adjacent texels hold the position and normal
// of a vertex. One shared half-float atlas keeps both draws independent of
// the number of distinct poses on screen.
export function bakePoses(scene: Object3D, clips: AnimationClip[], rapier: Physics["rapier"], rises: Group[]) {
  const rig = stalkerRig(scene,clips);
  const skin = rig.model.getObjectByProperty("isSkinnedMesh",true) as SkinnedMesh;
  const count = skin.geometry.attributes.position.count;
  const height = Math.ceil(count*2 / WIDTH), layers = Math.ceil(FRAMES/PER_LAYER);
  const data = new Uint16Array(WIDTH*height*4*PER_LAYER*layers);
  const {points,normals,sample}=poseSkin(skin);
  const v = new Vector3(), half = DataUtils.toHalfFloat;
  // Retain the skin weights of the two branches in the spare W channels.
  // A hand beside the hip still travels with its shoulder, not the leg.
  const { skinIndex,skinWeight } = skin.geometry.attributes;
  const torso = new Uint16Array(count), head = new Uint16Array(count);
  const bones = skin.skeleton.bones.map(b => b.name.replace("mixamorig",""));
  // Joint trajectories for the particle emitters. No extra animated rig per runner.
  const joints = FIRE_JOINTS
    .map(name=>rig.model.getObjectByName("mixamorig"+name)!);
  const anchors = new Float32Array(FRAMES*joints.length*3);
  for (let i=0; i<count; i++) {
    let chest = 0, neck = 0;
    for (let j=0; j<4; j++) {
      const name = bones[skinIndex.getComponent(i,j)], w = skinWeight.getComponent(i,j);
      if (/Spine|Arm|Shoulder|Hand|Neck|Head/.test(name)) chest += w*(name==="Spine" ? .55 : 1);
      if (/Neck|Head/.test(name)) neck += w*(name==="Neck" ? .45 : 1);
    }
    torso[i] = half(chest);
    head[i] = half(neck);
  }
  function save(frame: number) {
    rig.model.updateMatrixWorld(true);
    joints.forEach((joint,j)=>v.setFromMatrixPosition(joint.matrixWorld).toArray(anchors,(frame*joints.length+j)*3));
    sample();
    for (let i=0, k=frame*WIDTH*height*4; i<count; i++,k+=8) {
      const j=i*3;
      data[k]=half(points[j]); data[k+1]=half(points[j+1]); data[k+2]=half(points[j+2]);
      data[k+3]=torso[i];
      v.fromArray(normals,j).normalize();
      data[k+4]=half(v.x); data[k+5]=half(v.y); data[k+6]=half(v.z);
      data[k+7]=head[i];
    }
  }
  const prey = { chest:new Vector3(0,PREY.chest,PREY.range), head:new Vector3(0,PREY.head,PREY.range) };
  for (const [clip,range,cycle] of [
    ["Sprint",poses.sprint,SPRINT_CYCLE], ["Claw",poses.claw,SWIPE], ["Bite",poses.bite,BITE.end],
    ["Idle",poses.idle,IDLE_CYCLE], ["SandWalk",poses.walk,WALK_CYCLE],
  ] as const) {
    for (let i=0; i<range.count; i++) {
      const once = i/(range.count-1)*cycle;
      const time = clip==="Claw" ? clawFrame(once)/30 : clip==="Bite" ? BITE.frame(once)/30 : i/range.count*cycle;
      rig.pose(clip,time,1,clip==="Bite" ? prey : undefined);
      save(range.first+i);
    }
  }
  bakeThrow(rapier,rig,rises,poses.thrown.count,i => save(poses.thrown.first+i));
  const style = runningStyles(rig.model);
  for (let i=0; i<poses.reach.count; i++) {
    const phase = i/poses.reach.count;
    rig.pose("Sprint",phase*SPRINT_CYCLE,1);
    const restore = style(phase,true);
    save(poses.reach.first+i);
    restore();
  }
  for (const range of [poses.prowl,poses.lean]) {
    for (let i=0; i<range.count; i++) {
      const phase = i/range.count;
      rig.pose("Idle",phase*IDLE_CYCLE,1);
      const restore = style(phase,range===poses.prowl,true);
      save(range.first+i);
      restore();
    }
  }
  for (let i=0; i<poses.leap.count; i++) {
    const t = i/(poses.leap.count-1)*ATTACKS.leap.end, air = MathUtils.clamp((t-LEAP.take)/(LEAP.land-LEAP.take),0,1);
    rig.pose("Pounce",leapFrame(t)/30,1);
    // The runner itself flies the arc, so the recorded rise comes out here.
    rig.model.position.y = -4*air*(1-air)*LEAP.lift;
    save(poses.leap.first+i);
  }
  rig.model.position.y = 0;
  // The model's own takes stand flat on both feet. The recordings are measured
  // against one of them, and the poses built by hand start from the other.
  const own = (name: string) => clipPlayer(rig.model,clips.find(c => c.name===name)!)(0);
  rig.pose("Idle",0,1);
  own("Stalker_Idle");
  const build = takeBuild(rig.model);
  own("Stalker_SandWalk");
  const crawl = scramble(rig.model);
  for (const motion of ["crawl","call","gallop"] as const) {
    const clip = poses[motion];
    for (let i=0; i<clip.count; i++) {
      crawl(i/(motion==="call" ? clip.count-1 : clip.count),motion);
      save(clip.first+i);
    }
  }
  // Straight from the recordings. Last, because they bypass the mixer of the rig.
  function record(take: ZombieTake, clip: typeof poses.run, at: (share: number) => number, once = false, sway: "gait"|"none"|"free" = "gait") {
    const show = clipPlayer(rig.model,zombieClip(rig.model,take,take,build,sway));
    for (let i=0; i<clip.count; i++) {
      show(at(i/(once ? clip.count-1 : clip.count)));
      save(clip.first+i);
    }
  }
  // The left foot lands at the start of the cycle, as it does in the sprint.
  record("run",poses.run,k => (k+.38)%1*RUN_CYCLE);
  record("scramble",poses.climb,k => k*takeSeconds("scramble"));
  record("attackLeft",poses.clawLeft,k => clawFrame(k*SWIPE)/30,true,"free");
  // The recorded prey lies to the right of the one who feeds.
  rig.model.rotation.y = .88;
  record("feed",poses.feed,k => k*takeSeconds("feed"));
  rig.model.rotation.y = 0;
  for (const {take,land} of Object.values(FALLS)) record(take,poses[take],k => k*land,true,"none");
  falls.standing = build.standing;
  rig.dispose();
  const atlas = new DataArrayTexture(data,WIDTH,height*PER_LAYER,layers);
  atlas.type = HalfFloatType;
  atlas.needsUpdate = true;
  return {atlas,anchors};
}

// Each pass uses the same four instance attributes, including the detached
// parts. The second half of the tunnel attribute carries the neck rotation.
export function poseBuffers(count: number) {
  const vector = () => new InstancedBufferAttribute(new Float32Array(count*4),4).setUsage(DynamicDrawUsage);
  return { poseA:vector(), poseB:vector(), tunnel:vector(), impact:vector() };
}
export type PoseBuffers = ReturnType<typeof poseBuffers>;

// Interpolate in model space, before Three applies the instance transform.
// Most vertices only need two poses. A change of gait blends two pairs.
export class PackMaterial extends MeshStandardNodeMaterial {
  private readonly light = varyingProperty("float");

  constructor(private readonly atlas: DataArrayTexture) { super(); }

  override setupPosition(builder: NodeBuilder) {
    const index = int(vertexIndex).mul(2);
    const y = index.div(int(WIDTH)), x = index.sub(y.mul(int(WIDTH)));
    const height = this.atlas.image.height/PER_LAYER;
    const point = (frame: Node, offset: number) => {
      const k = int(frame), layer = k.div(int(PER_LAYER));
      const row = y.add(k.sub(layer.mul(int(PER_LAYER))).mul(int(height)));
      return textureLoad(this.atlas,ivec2(x.add(int(offset)),row)).depth(layer);
    };
    const base = attribute("poseA","vec4"), next = attribute("poseB","vec4");
    const sample = (pose: typeof base, offset: number) => mix(point(pose.x,offset),point(pose.y,offset),pose.z);
    const p = sample(base,0).toVar(), n = sample(base,1).toVar();
    positionLocal.assign(p.xyz);
    normalLocal.assign(n.xyz);
    If(next.w.greaterThan(0), () => {
      positionLocal.assign(mix(positionLocal,sample(next,0).xyz,next.w));
      normalLocal.assign(mix(normalLocal,sample(next,1).xyz,next.w));
    });
    const impact = attribute("impact","vec4"), tunnel = attribute("tunnel","vec4");
    If(impact.w.greaterThan(0), () => {
      // TSL rotate uses inverse Euler angles. Bend in the local frame
      // from the neck down, moving the normals with the same joints.
      const nod = vec3(tunnel.z,0,tunnel.w).negate(), turn = impact.xyz.negate();
      const collar = vec3(0,2.08,.32), waist = vec3(0,1.46,.07);
      positionLocal.assign(mix(positionLocal,rotate(positionLocal.sub(collar),nod).add(collar),n.w));
      normalLocal.assign(mix(normalLocal,rotate(normalLocal,nod),n.w));
      positionLocal.assign(mix(positionLocal,rotate(positionLocal.sub(waist),turn).add(waist),p.w));
      normalLocal.assign(mix(normalLocal,rotate(normalLocal,turn),p.w));
      const load = smoothstep(.23,1.48,positionLocal.y).toVar();
      positionLocal.z.addAssign(load.mul(load.oneMinus()).mul(impact.w).mul(3));
      positionLocal.y.subAssign(load.mul(impact.w));
    });
    // Fade each claw, the head and the torso out of black at their own
    // depth. The plane at the back of the tunnel must not slice a lit face.
    this.light.assign(smoothstep(.08,1.45,positionLocal.z.mul(tunnel.y).add(tunnel.x)));
    return super.setupPosition(builder);
  }

  override setupOutput(builder: NodeBuilder, outputNode: Node) {
    const color = vec4(outputNode);
    return super.setupOutput(builder,vec4(color.rgb.mul(this.light),color.a));
  }
}
