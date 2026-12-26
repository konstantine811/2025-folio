import {
  Matrix4, DataArrayTexture, DataUtils, DynamicDrawUsage, HalfFloatType, InstancedBufferAttribute, MathUtils, Quaternion, Vector3,
  type AnimationClip, type Group, type Object3D, type SkinnedMesh,
} from "three";
import { MeshStandardNodeMaterial, type Node, type NodeBuilder } from "three/webgpu";
import { attribute, If, int, ivec2, mix, normalLocal, positionLocal, rotate, smoothstep, textureLoad,
  varyingProperty, vec3, vec4, vertexIndex } from "three/tsl";
import { placeElbow, rotateBoneWorld, setBoneWorldQuaternion } from "../../../character-controller/character-animation/ik-utils";
import { clawFrame, SPRINT_CYCLE } from "../enemies/stalker-motion";
import { stalkerRig } from "../enemies/stalker-rig";
import { CRAWL_STRIDE, GALLOP_STRIDE, HIND_PLANT } from "./crawlway";
import { ATTACKS, LEAP, SWIPE } from "./pursuit";
import type { Physics } from "../enemies/enemy-fall";
import { bakeThrow } from "./thrown-take";
import { FIRE_JOINTS } from "../../../character-controller/rifle/rifle-targets";

export const poses = {
  sprint: { first:0, count:18 },
  claw: { first:18, count:14 },
  idle: { first:32, count:4 },
  walk: { first:36, count:12 },
  crawl: { first:48, count:14 },
  bite: { first:62, count:16 },
  leap: { first:78, count:16 },
  feed: { first:94, count:16 },
  reach: { first:110, count:14 },
  lurch: { first:124, count:14 },
  overhead: { first:138, count:14 },
  climb: { first:152, count:20 },
  prowl: { first:172, count:8 },
  lean: { first:180, count:8 },
  call: { first:188, count:16 },
  gallop: { first:204, count:24 },
  // A texture array holds at most 256 layers, and this fills it.
  thrown: { first:228, count:28 },
};
const LAYERS = Math.max(...Object.values(poses).map(p=>p.first+p.count));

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

// Rear up with open arms, seize the pilot, sink the teeth in and tear.
// The feet stay planted while the body falls onto the leading leg.
function maul(model: Object3D) {
  const bone = (name: string) => model.getObjectByName("mixamorig"+name)!;
  const hips = bone("Hips"), spine = bone("Spine"), chest = bone("Spine2"), neck = bone("Neck"), head = bone("Head");
  const sides = ["Left","Right"].map((side,i) => ({
    sign: i ? -1 : 1, thigh:bone(side+"UpLeg"), shin:bone(side+"Leg"), foot:bone(side+"Foot"),
    arm:bone(side+"Arm"), fore:bone(side+"ForeArm"), hand:bone(side+"Hand"), tip:bone(side+"HandMiddle4"),
  }));
  const rest = [hips,spine,chest,neck,head,...sides.flatMap(s=>[s.thigh,s.shin,s.foot,s.arm,s.fore,s.hand])]
    .map(joint=>({joint,rotation:joint.quaternion.clone()}));
  const stand = hips.position.clone();
  const x = new Vector3(1,0,0), y = new Vector3(0,1,0), q = new Quaternion(), flat = new Quaternion();
  const goal = new Vector3(), pole = new Vector3(), a = new Vector3(), b = new Vector3();
  const plant = limb();
  const { smoothstep, lerp } = MathUtils;
  return (t: number, overhead = false) => {
    for (const {joint,rotation} of rest) joint.quaternion.copy(rotation);
    hips.position.copy(stand);
    const { hit, end } = overhead ? ATTACKS.claw : ATTACKS.bite;
    if (overhead) {
      const load = smoothstep(t,0,.18)*(1-smoothstep(t,.18,hit));
      const drop = smoothstep(t,.18,hit)*(1-smoothstep(t,.43,end));
      rotateBoneWorld(spine,q.setFromAxisAngle(x,.56*drop-.27*load));
      rotateBoneWorld(neck,q.setFromAxisAngle(x,-.32*drop+.19*load));
      for (const {sign,arm,fore,hand,tip} of sides) {
        const w = Math.min(1,load+drop);
        hand.getWorldPosition(a);
        goal.set(sign*(.44-.2*drop),2.95-1.6*drop,.22+1.14*drop);
        plant(arm,fore,hand,a.lerp(goal,w),pole.set(sign,.2,-.5));
        tip.getWorldPosition(b).sub(hand.getWorldPosition(a)).normalize();
        rotateBoneWorld(hand,q.setFromUnitVectors(b,a.copy(b).lerp(goal.set(-.16*sign,.45-drop,1),w).normalize()));
      }
      return;
    }
    const rear = smoothstep(t,0,.24)*(1-smoothstep(t,.26,hit));
    const grab = smoothstep(t,.16,hit)*(1-smoothstep(t,.78,end));
    const tear = smoothstep(t,hit,hit+.05)*(1-smoothstep(t,.72,.86))*Math.sin((t-hit)*26);
    const feet = sides.map(s => s.foot.getWorldPosition(new Vector3()));
    hips.position.addScaledVector(goal.set(0,-.14*grab-.05*rear,.34*grab-.12*rear),1/model.scale.x);
    rotateBoneWorld(spine,q.setFromAxisAngle(x,.42*grab-.2*rear));
    rotateBoneWorld(chest,q.setFromAxisAngle(x,.3*grab-.16*rear));
    rotateBoneWorld(neck,q.setFromAxisAngle(x,.22*grab-.42*rear));
    rotateBoneWorld(neck,q.setFromAxisAngle(y,.3*tear));
    rotateBoneWorld(head,q.setFromAxisAngle(x,-.3*grab-.2*rear+.12*Math.abs(tear)));
    sides.forEach(({ sign,thigh,shin,foot,arm,fore,hand,tip },i) => {
      foot.getWorldQuaternion(flat);
      // The left foot takes a short step into the lunge.
      goal.copy(feet[i]);
      if (sign>0) { goal.z += .3*grab; goal.y += .12*Math.sin(Math.PI*smoothstep(t,.18,.4)); }
      plant(thigh,shin,foot,goal,pole.set(sign*.3,0,1));
      setBoneWorldQuaternion(foot,flat);
      const weight = Math.max(rear,grab);
      if (!weight) return;
      hand.getWorldPosition(a);
      goal.set(sign*lerp(.98,.3,grab),lerp(1.86,1.52,grab),lerp(.42,1.22,grab)-.05*tear*sign);
      plant(arm,fore,hand,goal.lerpVectors(a,b.copy(goal),weight),pole.set(sign,-.35,-.4));
      hand.getWorldPosition(a);
      tip.getWorldPosition(b).sub(a).normalize();
      goal.set(-sign*lerp(-.3,.45,grab),lerp(.75,-.2,grab),1).normalize();
      rotateBoneWorld(hand,q.setFromUnitVectors(b,a.copy(b).lerp(goal,weight).normalize()));
    });
  };
}

/** Bend a two-bone limb so that its end reaches the goal. */
function limb() {
  const a = new Vector3(), b = new Vector3(), aim = new Vector3(), q = new Quaternion();
  return (root: Object3D, bend: Object3D, end: Object3D, goal: Vector3, pole: Vector3) => {
    bend.getWorldPosition(a);
    const upper = root.getWorldPosition(b).distanceTo(a), lower = end.getWorldPosition(b).distanceTo(a);
    placeElbow(root,bend,end,upper,lower,goal,pole);
    bend.getWorldPosition(a);
    end.getWorldPosition(b).sub(a).normalize();
    rotateBoneWorld(bend,q.setFromUnitVectors(b,aim.copy(goal).sub(a).normalize()));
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
  return (phase:number, motion:"crawl"|"feed"|"call"|"gallop"|"climb") => {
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
    if (motion==="climb") {
      // Alternate a hooked hand with the opposite knee, dragging the other
      // leg clear of the shoulders below. The whole cycle travels forward.
      const rock = Math.sin(beat), load = Math.cos(beat*2);
      hips.position.set(.09*rock,.81+.095*load,-.1).divideScalar(model.scale.x);
      rotateBoneWorld(spine,q.setFromAxisAngle(x,1.15+.16*load));
      rotateBoneWorld(spine,q.setFromAxisAngle(pole.set(0,1,0),.24*rock));
      rotateBoneWorld(neck,q.setFromAxisAngle(x,-.75-.12*load));
      rotateBoneWorld(veil,q.setFromAxisAngle(x,1.1));
      for (const {sign,thigh,shin,foot,arm,fore,hand,tip} of sides) {
        const t = (phase+(sign<0 ? .5 : 0))%1;
        const reach = CRAWL_STRIDE*(t<.5 ? .25-t : t-.75);
        const kick = Math.sin(Math.max(0,t-.5)*2*Math.PI);
        const hook = Math.sin(Math.min(.5,t)*2*Math.PI);
        foot.getWorldQuaternion(flat);
        goal.set(sign*(.32+.12*kick),.16+.54*kick,-.62+reach);
        pole.set(sign*.83,.36,1);
        plant(thigh,shin,foot);
        setBoneWorldQuaternion(foot,flat);
        rotateBoneWorld(foot,q.setFromAxisAngle(x,.48+.66*kick));
        goal.set(sign*(.38+.18*hook),.25+.65*hook,.64-reach+.25*hook);
        pole.set(sign,.38,-1);
        plant(arm,fore,hand);
        tip.getWorldPosition(a).sub(hand.getWorldPosition(b)).normalize();
        rotateBoneWorld(hand,q.setFromUnitVectors(a,goal.set(-sign*.23,-.7+.48*hook,1).normalize()));
      }
      return;
    }
    if (motion==="feed" || motion==="call") {
      // Kneel astride the body, brace with the left hand and tug twice
      // before lifting the head. The support points stay in world space.
      const {smoothstep} = MathUtils;
      const call = motion==="call";
      const pull = call ? 0 : smoothstep(phase,.16,.29)*(1-smoothstep(phase,.29,.42))
        + .68*smoothstep(phase,.47,.55)*(1-smoothstep(phase,.55,.63));
      const look = call ? 0 : smoothstep(phase,.64,.83)*(1-smoothstep(phase,.84,1));
      const rise = .55*pull+look;
      hips.position.set(call ? 0 : .035*Math.sin(beat),.56+.08*rise,-.045-.08*rise).divideScalar(model.scale.x);
      if (call) {
        // Keep both knees and palms where they were. Only the gaze snaps
        // round. Unwind the neck as the whole body pivots for push-off.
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
      } else {
        rotateBoneWorld(spine,q.setFromAxisAngle(x,1.63-.62*rise));
        rotateBoneWorld(neck,q.setFromAxisAngle(x,.23-.66*look+.1*Math.sin(beat*5)));
        rotateBoneWorld(neck,q.setFromAxisAngle(pole.set(0,1,0),.28*pull-.52*look));
        rotateBoneWorld(veil,q.setFromAxisAngle(x,.92-.35*rise));
      }
      for (const {sign,thigh,shin,foot,arm,fore,hand,tip} of sides) {
        foot.getWorldQuaternion(flat);
        goal.set(sign*.35,.25,-.5);
        pole.set(sign*.7,-1,.58);
        plant(thigh,shin,foot);
        setBoneWorldQuaternion(foot,flat);
        const tug = sign<0 ? pull : 0;
        goal.set(sign*(.35-.16*tug),.39+.29*tug,.78-.1*tug+sign*.1);
        pole.set(sign,.36,-1);
        plant(arm,fore,hand);
        hand.getWorldPosition(a);
        tip.getWorldPosition(b).sub(a).normalize();
        rotateBoneWorld(hand,q.setFromUnitVectors(b,goal.set(-sign*.7,-.58,.44).normalize()));
      }
      return;
    }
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

// Each layer is one pose. Two adjacent texels hold the position and normal
// of a vertex. One shared half-float atlas keeps both draws independent of
// the number of distinct poses on screen.
export function bakePoses(scene: Object3D, clips: AnimationClip[], rapier: Physics["rapier"], rises: Group[]) {
  const rig = stalkerRig(scene,clips);
  const skin = rig.model.getObjectByProperty("isSkinnedMesh",true) as SkinnedMesh;
  const count = skin.geometry.attributes.position.count;
  const height = Math.ceil(count*2 / WIDTH), layers = LAYERS;
  const data = new Uint16Array(WIDTH*height*4*layers);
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
  const anchors = new Float32Array(layers*joints.length*3);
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
  for (const [clip,range,cycle] of [
    ["Sprint",poses.sprint,SPRINT_CYCLE], ["Claw",poses.claw,SWIPE],
    ["Idle",poses.idle,3.2], ["SandWalk",poses.walk,2.4],
  ] as const) {
    for (let i=0; i<range.count; i++) {
      const time = clip==="Claw" ? clawFrame(i/(range.count-1)*cycle)/30 : i/range.count*cycle;
      rig.pose(clip,time,1);
      save(range.first+i);
    }
  }
  bakeThrow(rapier,rig,rises,poses.thrown.count,i => save(poses.thrown.first+i));
  const style = runningStyles(rig.model);
  for (const range of [poses.reach,poses.lurch]) {
    for (let i=0; i<range.count; i++) {
      const phase = i/range.count;
      rig.pose("Sprint",phase*SPRINT_CYCLE,1);
      const restore = style(phase,range===poses.reach);
      save(range.first+i);
      restore();
    }
  }
  for (const range of [poses.prowl,poses.lean]) {
    for (let i=0; i<range.count; i++) {
      const phase = i/range.count;
      rig.pose("Idle",phase*3.2,1);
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
  rig.pose("Idle",0,1);
  rig.model.updateMatrixWorld(true);
  const bite = maul(rig.model);
  for (let i=0; i<poses.bite.count; i++) {
    bite(i/(poses.bite.count-1)*ATTACKS.bite.end);
    save(poses.bite.first+i);
  }
  for (let i=0; i<poses.overhead.count; i++) {
    bite(i/(poses.overhead.count-1)*SWIPE,true);
    save(poses.overhead.first+i);
  }
  rig.pose("SandWalk",0,1);
  const crawl = scramble(rig.model);
  for (const motion of ["crawl","feed","climb","call","gallop"] as const) {
    const clip = poses[motion];
    for (let i=0; i<clip.count; i++) {
      crawl(i/(motion==="call" ? clip.count-1 : clip.count),motion);
      save(clip.first+i);
    }
  }
  rig.dispose();
  const atlas = new DataArrayTexture(data,WIDTH,height,layers);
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
    const point = (frame: Node, offset: number) =>
      textureLoad(this.atlas,ivec2(x.add(int(offset)),y)).depth(int(frame));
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
