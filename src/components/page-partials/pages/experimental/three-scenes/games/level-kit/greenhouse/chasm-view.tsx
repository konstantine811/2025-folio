import { useGLTF, useTexture } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, Object3D, RepeatWrapping,
  Vector3, type BufferGeometry, type Group, type MeshStandardMaterial, type Texture } from "three";
import { abs, attribute, cameraPosition, color, cos, dot, exp, float, fract, length, max, mix, modelWorldMatrix, normalMap, normalWorld,
  positionGeometry, positionView, positionWorld, sin, smoothstep, step, texture, transformedNormalWorld, uniform, uv, varying, vec2, vec3, vec4 } from "three/tsl";
import { MeshBasicNodeMaterial, SpriteNodeMaterial } from "three/webgpu";
import { depthsLook } from "../level-environment";
import type { LevelObject } from "../level.types";
import { useLevelSource, usePlaySession } from "../play-session";
import { carved, GORGE, NEAR, openAir, pitFloor, weld } from "./chasm";
import { randomSequence } from "./geometry";
import { DEPTH, isCarved, isFigure, isScan, SHAFT, type Figure, type Scan } from "./landmarks";
import { atmosphere } from "./wall/daylight";
import { spriteCloud } from "./wall/sprite-cloud";
import { useRoomResource, useSharedResource } from "./wall/use-room-resource";

const MODEL="/3d-models/greenhouse-9/shaft.glb", TILE="/textures/greenhouse-9/shaft-rock.webp";
type V3=ReturnType<typeof vec3>;
type V1=ReturnType<typeof float>;

// The author's numbers from World Settings. One gorge at a time is on screen.
const thickness=uniform(1), glow=uniform(1), tint=uniform(color("#ffffff"));
/** The frame of the shaft. Pieces stand anywhere in the world, light and mist stay put. */
const inShaft=(world:V3)=>world.sub(vec3(SHAFT[0],-DEPTH,SHAFT[1]));

/** Colour of the air at a height: murk at the foot, pale daylight under the roof. */
const air=(y:V1)=>mix(mix(vec3(.030,.046,.044),vec3(.098,.142,.130),smoothstep(6,38,y)),vec3(.235,.305,.272),smoothstep(26,70,y)).mul(tint);

/** Light the stone from the opening above and sink it into the mist. No lamp
 * reaches these walls, so they stay out of the scene's lighting altogether. */
function shade(albedo:V3,n:V3,p:V3) {
  const toSky=vec3(0,86,0).sub(p.mul(vec3(.55,1,.9))).normalize();
  const sky=n.y.mul(.5).add(.5), key=max(dot(n,toSky),0);
  const depth=smoothstep(4,68,p.y);
  const lit=vec3(.045,.058,.056).add(vec3(.19,.24,.225).mul(sky.mul(sky))).add(vec3(.86,.96,.84).mul(key.mul(key).mul(depth.mul(.8).add(.12)))).mul(depth.mul(.42).add(.5));
  const range=length(positionView), mist=float(1).sub(exp(range.mul(thickness).div(36).pow(1.7).negate()));
  return mix(albedo.mul(lit).mul(glow),air(p.y.add(range.mul(.12))),mist);
}
/** The same light for the finds in the walls, which live in their own frames. */
export function GorgeFinish() {
  const material=useMemo(()=>{
    const m=new MeshBasicNodeMaterial({ side:DoubleSide,fog:false });
    m.colorNode=shade(attribute("color","vec3").mul(.8),normalWorld,inShaft(positionWorld));
    return m;
  },[]);
  useRoomResource(material);
  return <primitive object={material} attach="material" dispose={null} />;
}
/** Pull the warm scans towards the wet grey-green of the gorge. */
const grade=(c:V3)=>mix(vec3(dot(c,vec3(.3,.59,.11))),c,.34).mul(vec3(.80,.96,.90));
const streaks=(map:Texture,p:V3)=>{
  const run=texture(map,vec2(p.x.add(p.z).mul(.071),p.y.mul(.009))).r;
  return smoothstep(.22,.72,run).mul(.62).add(.48);
};

type Hanging={ knot:[x:number,y:number,z:number]; rope:number; yaw:number; size:number; id:string; still?:boolean };
/** Bodies of one kind in one draw. The knot is the origin of the figure. */
function hangers(source:BufferGeometry,items:Hanging[]) {
  const g=new InstancedBufferGeometry();
  g.index=source.index;
  for(const key of ["position","normal","color"]) g.setAttribute(key,source.attributes[key]);
  const knots:number[]=[], swings:number[]=[];
  for(const { knot,rope,yaw,size,id,still } of items) {
    // The name of the object decides how it hangs, so a copy hangs its own way.
    const rand=randomSequence(1+[...id].reduce((h,c)=>(h*31+c.charCodeAt(0))%65521,7));
    knots.push(...knot,rope);
    swings.push(rand()*6.28,yaw+(rand()-.5)*2.6,still ? 0 : (.012+rand()*.02)*Math.min(1,30/rope),size*(.94+rand()*.12));
  }
  g.setAttribute("knot",new InstancedBufferAttribute(new Float32Array(knots),4));
  g.setAttribute("swing",new InstancedBufferAttribute(new Float32Array(swings),4));
  g.instanceCount=items.length;
  return g;
}
function hangingFinish(seconds:V1) {
  const knot=attribute("knot","vec4"), swing=attribute("swing","vec4"), q=positionGeometry;
  const rope=step(.0001,q.y), stand=length(modelWorldMatrix.mul(vec4(knot.xyz,1)).xyz.sub(cameraPosition));
  // The rope keeps at least a pixel of width far away. The body slowly turns
  // on it, and both lean from the anchor like one long pendulum.
  const wide=mix(swing.w,max(1,stand.mul(.045)),rope), y=mix(q.y.mul(swing.w),q.y.mul(knot.w),rope).sub(knot.w);
  const yaw=swing.y.add(sin(seconds.mul(.21).add(swing.x)).mul(.7)), c=cos(yaw), s=sin(yaw);
  const turn=(v:V3)=>vec3(v.x.mul(c).add(v.z.mul(s)),v.y,v.z.mul(c).sub(v.x.mul(s)));
  const flat=turn(vec3(q.x.mul(wide),0,q.z.mul(wide)));
  const lean=vec2(sin(seconds.mul(.62).add(swing.x)),cos(seconds.mul(.55).add(swing.y))).mul(swing.z);
  const m=new MeshBasicNodeMaterial({ side:DoubleSide,fog:false });
  const place=vec3(flat.x.sub(y.mul(lean.x)),y.add(knot.w),flat.z.sub(y.mul(lean.y))).add(knot.xyz);
  m.positionNode=place;
  const world=(v:V3,w:number)=>modelWorldMatrix.mul(vec4(v,w)).xyz;
  m.colorNode=shade(attribute("color","vec3").mul(.95),varying(world(turn(attribute("normal","vec3")),0)).normalize(),inShaft(varying(world(place,1))));
  return m;
}

/** Water that breaks into spray on its way down, seen from where it springs. */
function fallSeats(rand:()=>number,seats:number[],looks:number[],[x,y,z]:readonly number[]=[0,0,0]) {
  for(let i=0;i<26;i++) {
    seats.push(x+rand()*1.4-.7,y,z+rand()*1.4-.7,rand()*6.28);
    looks.push(.8+rand()*.9,2.6+rand()*2.6,.3+rand()*.3,1);
  }
}
/** Mist between the arches. */
function mistSeats(rand:()=>number,seats:number[],looks:number[]) {
  for(let i=0;i<34;i++) {
    const side=i%2 ? 1 : -1, x=side*(11+rand()*40);
    seats.push(x,9+rand()**1.4*46,(rand()*2-1)*13,rand()*6.28);
    looks.push(13+rand()*15,5+rand()*8,.13+rand()*.2,0);
  }
}
/** Both share one finish: `look.w` tells the water from the mist. */
function vapour(map:Texture,seconds:V1) {
  const s=attribute("seat","vec4"), look=attribute("look","vec4"), fall=look.w;
  const phase=seconds.mul(.11).add(s.w), t=fract(seconds.mul(.21).add(s.w)), spread=t.mul(fall);
  const m=new SpriteNodeMaterial({ transparent:true,depthWrite:false,fog:false });
  m.positionNode=s.xyz.add(vec3(cos(phase).mul(2.2).mul(float(1).sub(fall)).sub(spread.mul(1.6)),sin(phase).mul(.6).sub(spread.mul(t).mul(27)),sin(phase.mul(.8)).mul(1.1)));
  m.scaleNode=look.xy.mul(spread.mul(3.4).add(1));
  m.rotationNode=sin(phase).mul(.24);
  const height=inShaft(modelWorldMatrix.mul(vec4(s.xyz,1)).xyz).y.sub(spread.mul(t).mul(27));
  m.colorNode=air(height.add(10)).mul(mix(1.25,2.1,fall));
  m.opacityNode=texture(map,uv()).a.mul(look.z).mul(mix(thickness.min(3),1,fall)).mul(smoothstep(4,13,length(positionView)))
    .mul(float(1).sub(smoothstep(.5,1,spread))).mul(mix(float(1),smoothstep(0,.1,t),fall));
  return m;
}

/** Twice the usual number, for a full slider in World Settings. */
const MOTES=3800, BOX=vec3(24,18,24), climbed=uniform(0), seat3=new Vector3(), cameraSeat=uniform(seat3);
/** Dust, ash and spores around the camera. Each mote has the height where it
 * wakes, so the air fills up as the car climbs into the light. */
function motes(seconds:V1) {
  const rand=randomSequence(619), seats=new Float32Array(MOTES*4), looks=new Float32Array(MOTES*4);
  for(let i=0;i<MOTES;i++) {
    seats.set([rand(),rand(),rand(),rand()*6.28],i*4);
    const flake=rand()<.24;
    // Any first part of the list wakes evenly over the whole climb.
    looks.set([flake ? .035+rand()*.05 : .016+rand()*.028,(i*.618034%1)**.7,.35+rand()*.65,flake ? 1 : 0],i*4);
  }
  const s=attribute("seat","vec4"), look=attribute("look","vec4"), t=seconds.mul(.5).add(s.w);
  // Dust rises with the draught of the shaft, flakes of ash sink through it.
  const drift=vec3(sin(t).mul(.5),seconds.mul(mix(.34,-.42,look.w)).mul(look.z),cos(t.mul(.8)).mul(.5));
  const cell=fract(s.xyz.add(drift.sub(cameraSeat).div(BOX))).sub(.5);
  const m=new SpriteNodeMaterial({ transparent:true,depthWrite:false,fog:false });
  m.positionNode=cameraSeat.add(cell.mul(BOX));
  const awake=smoothstep(look.y,look.y.add(.06),climbed.mul(1.06));
  m.scaleNode=vec2(look.x,look.x.mul(mix(float(1),abs(sin(t.mul(3.1))).mul(.8).add(.2),look.w))).mul(awake).mul(climbed.mul(.6).add(1));
  m.rotationNode=t.mul(look.w);
  m.colorNode=mix(vec3(1,1.16,.98),vec3(.13,.15,.14),look.w).mul(climbed.mul(1.2).add(.7));
  const edge=float(1).sub(smoothstep(.36,.5,max(abs(cell.x),max(abs(cell.y),abs(cell.z)))));
  const dot2=length(uv().sub(.5)).mul(2);
  m.opacityNode=float(1).sub(smoothstep(mix(.1,.72,look.w),1,dot2)).mul(varying(edge)).mul(look.z).mul(varying(sin(t.mul(2.3)).mul(.3).add(.7)))
    .mul(smoothstep(.5,1.4,length(positionView)));
  return spriteCloud("Shaft · motes",m,{ seat:seats,look:looks });
}

/** Finishes shared by every piece of the gorge, however many are drawn. */
function finishes(scene:Group,tile:Texture) {
  const seconds=uniform(0), time=seconds as unknown as V1, stock:{ dispose():void }[]=[];
  const keep=<T extends { dispose():void }>(item:T)=>{ stock.push(item); return item; };
  const map=keep(tile.clone());
  map.wrapS=map.wrapT=RepeatWrapping;
  map.needsUpdate=true;
  const part=(name:string)=>scene.getObjectByName(name) as Mesh<BufferGeometry,MeshStandardMaterial>;
  const p=inShaft(positionWorld);
  const scan=(kind:Scan)=>{
    const skin=part(kind).material, stone=keep(new MeshBasicNodeMaterial({ side:DoubleSide,fog:false }));
    stone.normalNode=normalMap(texture(skin.normalMap!),vec2(1.3));
    stone.colorNode=shade(grade(texture(skin.map!).rgb).mul(streaks(map,p)),transformedNormalWorld,p);
    return stone;
  };
  const stone={ blocks:scan("blocks"),crag:scan("crag") };

  const rockface=keep(new MeshBasicNodeMaterial({ side:DoubleSide,fog:false }));
  const n=normalWorld, w=abs(n).pow(4), at=p.mul(.115);
  const weigh=(a:V1,b:V1,c:V1)=>a.mul(w.x).add(b.mul(w.y)).add(c.mul(w.z)).div(w.x.add(w.y).add(w.z));
  const rock=weigh(texture(map,at.zy).r,texture(map,at.xz).r,texture(map,at.xy).r);
  const fine=weigh(texture(map,at.zy.mul(3.7)).r,texture(map,at.xz.mul(3.7)).r,texture(map,at.xy.mul(3.7)).r);
  const moss=smoothstep(.35,.9,n.y).mul(smoothstep(.35,.7,rock));
  rockface.colorNode=shade(mix(vec3(.20,.225,.205),vec3(.13,.17,.095),moss).mul(rock.mul(.9).add(.3)).mul(fine.mul(.7).add(.6)).mul(streaks(map,p)),n,p);

  // Open air behind everything, brightest where the roof has fallen in.
  const beyond=keep(new MeshBasicNodeMaterial({ side:DoubleSide,fog:false }));
  const cloud=texture(map,vec2(p.x.add(p.z.mul(.6)).mul(.006),p.y.mul(.008))).r;
  const breach=float(1).sub(smoothstep(2,30,length(vec2(abs(p.x).sub(40).mul(.55),p.z)))).mul(smoothstep(42,72,p.y));
  beyond.colorNode=air(p.y.add(8)).mul(cloud.mul(.35).add(.85)).add(vec3(.52,.60,.52).mul(breach).mul(glow));

  return { seconds,time,part,stone,rockface,beyond,hanging:keep(hangingFinish(time)),vapour:keep(vapour(keep(atmosphere(false)),time)),
    dispose() { for(const item of stock) item.dispose(); } };
}
type Finishes=ReturnType<typeof finishes>;

const shared=new WeakMap<Group,Finishes>();
/** In the editor every piece asks for them. */
function useFinishes() {
  const { scene }=useGLTF(MODEL), tile=useTexture(TILE);
  return useSharedResource(shared,scene,useCallback((model:Group)=>finishes(model,tile),[tile]));
}

const stamp=new Object3D(), roofWorld=GORGE.roof-DEPTH;
function matrixOf(o:LevelObject) {
  stamp.position.set(o.position[0]-SHAFT[0],o.position[1]+DEPTH,o.position[2]-SHAFT[1]);
  stamp.rotation.set(...o.rotation);
  stamp.scale.set(...o.scale);
  stamp.updateMatrix();
  return stamp.matrix.clone();
}
const copyOf=(kind:Scan,{ position:[x,,z] }:LevelObject)=>Math.hypot(x-SHAFT[0],z-SHAFT[1])>NEAR ? kind+"_far" : kind;
const ropeOf=(o:LevelObject)=>Math.max(.5,roofWorld-o.position[1]);

/** All pieces in as few draws as there are finishes. */
function gorge(kit:Finishes,objects:LevelObject[]) {
  const stock:{ dispose():void }[]=[], group:Mesh[]=[];
  const keep=<T extends { dispose():void }>(item:T)=>{ stock.push(item); return item; };
  const add=(name:string,mesh:Mesh)=>{ mesh.name="Shaft · "+name; mesh.frustumCulled=false; mesh.raycast=()=>{}; group.push(mesh); return mesh; };

  for(const kind of ["blocks","crag"] as const) for(const copy of [kind,kind+"_far"]) {
    const set=objects.filter(o=>o.landmark===kind && copyOf(kind,o)===copy);
    if(!set.length) continue;
    const mesh=keep(new InstancedMesh(kit.part(copy).geometry,kit.stone[kind],set.length));
    set.forEach((o,i)=>mesh.setMatrixAt(i,matrixOf(o)));
    add(copy,mesh);
  }
  const carvings=objects.flatMap(o=>isCarved(o.landmark) ? [{ geometry:carved(o.landmark),matrix:matrixOf(o) }] : []);
  const floor=pitFloor();
  add("carved",new Mesh(keep(weld([{ geometry:floor,matrix:new Matrix4() },...carvings])),kit.rockface));
  floor.dispose();
  add("air",new Mesh(keep(openAir()),kit.beyond)).renderOrder=-1;

  for(const kind of ["hanged","slumped","caught"] as Figure[]) {
    const set=objects.filter(o=>o.landmark===kind);
    if(set.length) add(kind,new Mesh(keep(hangers(kit.part(kind).geometry,set.map(o=>({
      knot:[o.position[0]-SHAFT[0],o.position[1]+DEPTH,o.position[2]-SHAFT[1]],rope:ropeOf(o),yaw:o.rotation[1],size:o.scale[1],id:o.id })))),kit.hanging));
  }
  const rand=randomSequence(73), seats:number[]=[], looks:number[]=[];
  mistSeats(rand,seats,looks);
  for(const { position:[x,y,z] } of objects.filter(o=>o.landmark==="waterfall")) fallSeats(rand,seats,looks,[x-SHAFT[0],y+DEPTH,z-SHAFT[1]]);
  const mist=spriteCloud("Shaft · mist",kit.vapour,{ seat:new Float32Array(seats),look:new Float32Array(looks) });
  stock.push(mist.geometry);
  const dust=keep(motes(kit.time));
  group.push(mist,dust);
  return { group,dust:dust.geometry as InstancedBufferGeometry,dispose() { for(const item of stock) item.dispose(); } };
}

const NONE:LevelObject[]=[];
/** The gorge the lift climbs through. Everything here is unlit and static, so
 * its price does not depend on the lamps. Near and far rock share a material.
 * `roam` is for the editor: the camera flies anywhere in it, and the pieces are
 * objects of the level that draw themselves, see `GorgePiece`. */
export function Chasm({ roam=false }: { roam?: boolean }) {
  const root=useRef<Group>(null), kit=useFinishes(), { level }=useLevelSource();
  const objects=roam ? NONE : level.objects;
  const view=useMemo(()=>gorge(kit,objects),[kit,objects]);
  const look=useMemo(()=>depthsLook(level.environment),[level.environment]);
  const warm=useRef(0);
  useRoomResource(view);
  useEffect(()=>{
    thickness.value=look.mist;
    glow.value=look.light;
    tint.value.set(look.tint);
    view.dust.instanceCount=Math.round(MOTES/2*Math.min(2,look.motes));
  },[look,view]);
  useFrame(({ camera },dt)=>{
    if(!root.current) return;
    const at=root.current.matrixWorld.elements, x=camera.position.x-at[12], y=camera.position.y-at[13], z=camera.position.z-at[14];
    // Draw one piece at a time while the player is still far away, behind the
    // walls: otherwise every shader is built in the frame the shaft comes into view.
    const near=roam || (y<72 && Math.hypot(x,z)<18), fresh=!near && warm.current<view.group.length*2 ? view.group[warm.current++>>1] : undefined;
    for(const mesh of view.group) mesh.visible=!fresh || mesh===fresh;
    root.current.visible=near || !!fresh;
    if(!root.current.visible) return;
    seat3.set(x,y,z);
    climbed.value=Math.max(0,Math.min(1,(y-3)/62));
    if(!usePlaySession.getState().playMenu) kit.seconds.value+=Math.min(.05,dt);
  });
  return <group ref={root}>{view.group.map(mesh=><primitive key={mesh.uuid} object={mesh} dispose={null} />)}</group>;
}

const noRay=()=>{};
/** One piece of the gorge for the editor, inside the object's own group. */
export function GorgePiece({ object,selected }:{ object:LevelObject; selected:boolean }) {
  const kit=useFinishes(), { landmark,id }=object, size=object.scale[1], rope=ropeOf(object)/size;
  const copy=isScan(landmark) ? copyOf(landmark,object) : "";
  const { mesh,dispose }=useMemo(()=>{
    if(isFigure(landmark)) {
      const g=hangers(kit.part(landmark).geometry,[{ knot:[0,0,0],rope,yaw:0,size:1,id,still:selected }]);
      const mesh=new Mesh(g,kit.hanging);
      mesh.frustumCulled=false;
      mesh.raycast=noRay;
      return { mesh,dispose:()=>g.dispose() };
    }
    if(landmark==="waterfall") {
      const seats:number[]=[], looks:number[]=[];
      fallSeats(randomSequence(73),seats,looks);
      const mesh=spriteCloud("Waterfall",kit.vapour,{ seat:new Float32Array(seats),look:new Float32Array(looks) });
      return { mesh:mesh as Mesh,dispose:()=>mesh.geometry.dispose() };
    }
    return { mesh:isScan(landmark) ? new Mesh(kit.part(copy).geometry,kit.stone[landmark])
      : new Mesh(isCarved(landmark) ? carved(landmark) : undefined,kit.rockface),dispose:noRay };
  },[kit,landmark,copy,rope,id,selected]);
  const piece=useMemo(()=>({ dispose }),[dispose]);
  useRoomResource(piece);
  return <primitive key={mesh.uuid} object={mesh} dispose={null} />;
}
