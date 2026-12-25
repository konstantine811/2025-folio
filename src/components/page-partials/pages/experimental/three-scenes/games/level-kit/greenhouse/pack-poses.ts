import {
  BufferAttribute, BufferGeometry, DataArrayTexture, DataUtils, DynamicDrawUsage, HalfFloatType, InstancedBufferAttribute, Quaternion, Vector3,
  type AnimationClip, type Object3D, type SkinnedMesh,
} from "three";
import { MeshStandardNodeMaterial, type Node, type NodeBuilder } from "three/webgpu";
import { attribute, If, int, ivec2, mix, normalLocal, positionLocal, rotate, smoothstep, textureLoad,
  varyingProperty, vec3, vec4, vertexIndex } from "three/tsl";
import { placeElbow, rotateBoneWorld, setBoneWorldQuaternion } from "../../../character-controller/character-animation/ik-utils";
import { clawFrame, SPRINT_CYCLE } from "../enemies/stalker-motion";
import { stalkerRig } from "../enemies/stalker-rig";
import { CRAWL_STRIDE } from "./crawlway";
import { SWIPE } from "./pursuit";
import { FIRE_JOINTS } from "../../../character-controller/rifle/rifle-targets";

export const poses = {
  sprint: { first:0, count:18 },
  claw: { first:18, count:14 },
  idle: { first:32, count:4 },
  walk: { first:36, count:12 },
  crawl: { first:48, count:14 },
};

// A low, four-point scramble. Opposite hand and foot support the body
// together. During contact they travel backwards at the root's speed.
function scramble(model: Object3D) {
  const bone = (name: string) => model.getObjectByName("mixamorig"+name)!;
  const hips = bone("Hips"), spine = bone("Spine"), neck = bone("Neck");
  const veil = model.getObjectByName("Veil01")!;
  const sides = ["Left","Right"].map((side,i) => ({
    sign: i ? -1 : 1, thigh:bone(side+"UpLeg"), shin:bone(side+"Leg"), foot:bone(side+"Foot"),
    arm:bone(side+"Arm"), fore:bone(side+"ForeArm"), hand:bone(side+"Hand"), tip:bone(side+"HandMiddle4"),
  }));
  const rest = [hips,spine,neck,veil,...sides.flatMap(s=>[s.thigh,s.shin,s.foot,s.arm,s.fore,s.hand])]
    .map(joint=>({joint,rotation:joint.quaternion.clone()}));
  const x = new Vector3(1,0,0), q = new Quaternion(), flat = new Quaternion();
  const a = new Vector3(), b = new Vector3(), goal = new Vector3(), pole = new Vector3();
  function plant(root: Object3D, bend: Object3D, end: Object3D) {
    bend.getWorldPosition(a);
    const upper = root.getWorldPosition(b).distanceTo(a), lower = end.getWorldPosition(b).distanceTo(a);
    placeElbow(root,bend,end,upper,lower,goal,pole);
    bend.getWorldPosition(a);
    end.getWorldPosition(b).sub(a).normalize();
    rotateBoneWorld(bend,q.setFromUnitVectors(b,goal.sub(a).normalize()));
  }
  return (phase: number) => {
    for (const {joint,rotation} of rest) joint.quaternion.copy(rotation);
    const beat = phase*Math.PI*2;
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

// Each layer is one pose. Two adjacent texels hold the position and normal
// of a vertex. One shared half-float atlas keeps both draws independent of
// the number of distinct poses on screen.
export function bakePoses(scene: Object3D, clips: AnimationClip[]) {
  const rig = stalkerRig(scene,clips);
  const skin = rig.model.getObjectByProperty("isSkinnedMesh",true) as SkinnedMesh;
  const count = skin.geometry.attributes.position.count;
  const height = Math.ceil(count*2 / WIDTH), layers = poses.crawl.first+poses.crawl.count;
  const data = new Uint16Array(WIDTH*height*4*layers);
  const geometry = new BufferGeometry();
  const points = new BufferAttribute(new Float32Array(count*3),3);
  geometry.setAttribute("position",points);
  geometry.setIndex(skin.geometry.index);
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
    for (let i=0; i<count; i++) {
      skin.getVertexPosition(i,v).applyMatrix4(skin.matrixWorld);
      points.setXYZ(i,v.x,v.y,v.z);
    }
    geometry.computeVertexNormals();
    const normals = geometry.attributes.normal;
    for (let i=0, k=frame*WIDTH*height*4; i<count; i++,k+=8) {
      data[k]=half(points.getX(i)); data[k+1]=half(points.getY(i)); data[k+2]=half(points.getZ(i));
      data[k+3]=torso[i];
      data[k+4]=half(normals.getX(i)); data[k+5]=half(normals.getY(i)); data[k+6]=half(normals.getZ(i));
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
  const crawl = scramble(rig.model);
  for (let i=0; i<poses.crawl.count; i++) {
    crawl(i/poses.crawl.count);
    save(poses.crawl.first+i);
  }
  rig.dispose();
  geometry.dispose();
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
