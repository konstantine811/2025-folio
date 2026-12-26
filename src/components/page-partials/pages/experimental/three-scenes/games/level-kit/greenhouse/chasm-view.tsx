import { useGLTF, useTexture } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Mesh, RepeatWrapping,
  Vector3, type BufferGeometry, type Group, type MeshStandardMaterial, type Texture } from "three";
import { abs, attribute, cos, dot, exp, float, fract, length, max, mix, normalMap, normalWorld, positionGeometry, positionLocal,
  positionView, positionWorld, sin, smoothstep, step, texture, transformedNormalWorld, uniform, uv, varying, vec2, vec3 } from "three/tsl";
import { MeshBasicNodeMaterial, SpriteNodeMaterial } from "three/webgpu";
import { usePlaySession } from "../play-session";
import { chasm, GORGE, HANGED, openAir, outcrops, type Scan } from "./chasm";
import { randomSequence } from "./geometry";
import { DEPTH, SHAFT } from "./landmarks";
import { atmosphere } from "./wall/daylight";
import { spriteCloud } from "./wall/sprite-cloud";
import { useRoomResource } from "./wall/use-room-resource";

const MODEL="/3d-models/greenhouse-9/shaft.glb", TILE="/textures/greenhouse-9/shaft-rock.webp";
type V3=ReturnType<typeof vec3>;
type V1=ReturnType<typeof float>;

/** Colour of the air at a height: murk at the foot, pale daylight under the roof. */
const air=(y:V1)=>mix(mix(vec3(.030,.046,.044),vec3(.098,.142,.130),smoothstep(6,38,y)),vec3(.235,.305,.272),smoothstep(26,70,y));

/** Light the stone from the opening above and sink it into the mist. No lamp
 * reaches these walls, so they stay out of the scene's lighting altogether. */
function shade(albedo:V3,n:V3,p:V3) {
  const toSky=vec3(0,86,0).sub(p.mul(vec3(.55,1,.9))).normalize();
  const sky=n.y.mul(.5).add(.5), key=max(dot(n,toSky),0);
  const depth=smoothstep(4,68,p.y);
  const lit=vec3(.045,.058,.056).add(vec3(.19,.24,.225).mul(sky.mul(sky))).add(vec3(.86,.96,.84).mul(key.mul(key).mul(depth.mul(.8).add(.12)))).mul(depth.mul(.42).add(.5));
  const range=length(positionView), mist=float(1).sub(exp(range.div(36).pow(1.7).negate()));
  return mix(albedo.mul(lit),air(p.y.add(range.mul(.12))),mist);
}
/** The same light for the finds in the walls, which live in their own frames. */
export function GorgeFinish() {
  const material=useMemo(()=>{
    const m=new MeshBasicNodeMaterial({ side:DoubleSide,fog:false });
    m.colorNode=shade(attribute("color","vec3").mul(.8),normalWorld,positionWorld.sub(vec3(SHAFT[0],-DEPTH,SHAFT[1])));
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

function hangers(geometry:BufferGeometry,kind:"hanged"|"caught",seconds:V1) {
  const rand=randomSequence(kind==="hanged" ? 51 : 87), group=HANGED.filter(h=>h[4]===kind);
  const g=new InstancedBufferGeometry();
  g.index=geometry.index;
  for(const key of ["position","normal","color"]) g.setAttribute(key,geometry.attributes[key]);
  g.setAttribute("knot",new InstancedBufferAttribute(new Float32Array(group.flatMap(([x,y,z,l])=>[x,y,z,Math.min(l,GORGE.roof-y)])),4));
  g.setAttribute("swing",new InstancedBufferAttribute(new Float32Array(group.flatMap(()=>[rand()*6.28,rand()*6.28,.012+rand()*.02,.94+rand()*.12])),4));
  g.instanceCount=group.length;
  const knot=attribute("knot","vec4"), swing=attribute("swing","vec4"), q=positionGeometry;
  const rope=step(.001,q.y), stand=length(knot.xyz.sub(cameraSeat));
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
  m.colorNode=shade(attribute("color","vec3").mul(.42),varying(turn(attribute("normal","vec3"))).normalize(),varying(place));
  const mesh=new Mesh(g,m);
  mesh.name="Shaft · "+kind;
  mesh.frustumCulled=false;
  mesh.raycast=()=>{};
  return Object.assign(mesh,{ dispose() { g.dispose(); m.dispose(); } });
}

/** Mist between the arches, and water that breaks into spray on its way down. */
function vapour(map:Texture,seconds:V1) {
  const rand=randomSequence(73), seats:number[]=[], looks:number[]=[];
  for(let i=0;i<34;i++) {
    const side=i%2 ? 1 : -1, x=side*(11+rand()*40);
    seats.push(x,9+rand()**1.4*46,(rand()*2-1)*13,rand()*6.28);
    looks.push(13+rand()*15,5+rand()*8,.13+rand()*.2,0);
  }
  for(const [x,y,z] of [[17,57,-12],[-21,50,11],[36,60,9]]) for(let i=0;i<26;i++) {
    seats.push(x+rand()*1.4-.7,y,z+rand()*1.4-.7,rand()*6.28);
    looks.push(.8+rand()*.9,2.6+rand()*2.6,.3+rand()*.3,1);
  }
  const s=attribute("seat","vec4"), look=attribute("look","vec4"), fall=look.w;
  const phase=seconds.mul(.11).add(s.w), t=fract(seconds.mul(.21).add(s.w)), spread=t.mul(fall);
  const m=new SpriteNodeMaterial({ transparent:true,depthWrite:false,fog:false });
  m.positionNode=s.xyz.add(vec3(cos(phase).mul(2.2).mul(float(1).sub(fall)).sub(spread.mul(1.6)),sin(phase).mul(.6).sub(spread.mul(t).mul(27)),sin(phase.mul(.8)).mul(1.1)));
  m.scaleNode=look.xy.mul(spread.mul(3.4).add(1));
  m.rotationNode=sin(phase).mul(.24);
  const height=s.y.sub(spread.mul(t).mul(27));
  m.colorNode=air(height.add(10)).mul(mix(1.25,2.1,fall));
  m.opacityNode=texture(map,uv()).a.mul(look.z).mul(smoothstep(4,13,length(positionView)))
    .mul(float(1).sub(smoothstep(.5,1,spread))).mul(mix(float(1),smoothstep(0,.1,t),fall));
  return spriteCloud("Shaft · mist",m,{ seat:new Float32Array(seats),look:new Float32Array(looks) });
}

const MOTES=1900, BOX=vec3(24,18,24), climbed=uniform(0), seat3=new Vector3(), cameraSeat=uniform(seat3);
/** Dust, ash and spores around the camera. Each mote has the height where it
 * wakes, so the air fills up as the car climbs into the light. */
function motes(seconds:V1) {
  const rand=randomSequence(619), seats=new Float32Array(MOTES*4), looks=new Float32Array(MOTES*4);
  for(let i=0;i<MOTES;i++) {
    seats.set([rand(),rand(),rand(),rand()*6.28],i*4);
    const flake=rand()<.24;
    looks.set([flake ? .035+rand()*.05 : .016+rand()*.028,(i/MOTES)**.7,.35+rand()*.65,flake ? 1 : 0],i*4);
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

function gorge(scene:Group,tile:Texture) {
  const seconds=uniform(0), time=seconds as unknown as V1, stock:{ dispose():void }[]=[], group:Mesh[]=[];
  const keep=<T extends { dispose():void }>(item:T)=>{ stock.push(item); return item; };
  const map=keep(tile.clone());
  map.wrapS=map.wrapT=RepeatWrapping;
  map.needsUpdate=true;
  const add=(mesh:Mesh)=>{ mesh.raycast=()=>{}; group.push(mesh); };
  const part=(name:string)=>scene.getObjectByName(name) as Mesh<BufferGeometry,MeshStandardMaterial>;

  const sets=outcrops();
  for(const kind of ["blocks","crag"] as const) {
    const skin=part(kind).material, stone=keep(new MeshBasicNodeMaterial({ side:DoubleSide,fog:false }));
    stone.normalNode=normalMap(texture(skin.normalMap!),vec2(1.3));
    stone.colorNode=shade(grade(texture(skin.map!).rgb).mul(streaks(map,positionLocal)),transformedNormalWorld,positionLocal);
    for(const key of [kind,`${kind}_far`] as Scan[]) {
      const mesh=keep(new InstancedMesh(part(key).geometry,stone,sets[key].length));
      sets[key].forEach((matrix,i)=>mesh.setMatrixAt(i,matrix));
      mesh.name="Shaft · "+key;
      mesh.frustumCulled=false;
      add(mesh);
    }
  }

  const carved=keep(new MeshBasicNodeMaterial({ side:DoubleSide,fog:false }));
  const p=positionLocal, n=normalWorld, w=abs(n).pow(4), at=p.mul(.115);
  const weigh=(a:V1,b:V1,c:V1)=>a.mul(w.x).add(b.mul(w.y)).add(c.mul(w.z)).div(w.x.add(w.y).add(w.z));
  const rock=weigh(texture(map,at.zy).r,texture(map,at.xz).r,texture(map,at.xy).r);
  const fine=weigh(texture(map,at.zy.mul(3.7)).r,texture(map,at.xz.mul(3.7)).r,texture(map,at.xy.mul(3.7)).r);
  const moss=smoothstep(.35,.9,n.y).mul(smoothstep(.35,.7,rock));
  const stone=mix(vec3(.20,.225,.205),vec3(.13,.17,.095),moss).mul(rock.mul(.9).add(.3)).mul(fine.mul(.7).add(.6)).mul(streaks(map,p));
  carved.colorNode=shade(stone,n,p);
  add(new Mesh(keep(chasm()),carved));

  // Open air behind everything, brightest where the roof has fallen in.
  const beyond=keep(new MeshBasicNodeMaterial({ side:DoubleSide,fog:false }));
  const cloud=texture(map,vec2(p.x.add(p.z.mul(.6)).mul(.006),p.y.mul(.008))).r;
  const breach=float(1).sub(smoothstep(2,30,length(vec2(abs(p.x).sub(40).mul(.55),p.z)))).mul(smoothstep(42,72,p.y));
  beyond.colorNode=air(p.y.add(8)).mul(cloud.mul(.35).add(.85)).add(vec3(.52,.60,.52).mul(breach));
  const shell=new Mesh(keep(openAir()),beyond);
  shell.renderOrder=-1;
  add(shell);

  for(const kind of ["hanged","caught"] as const) group.push(keep(hangers(part(kind).geometry,kind,time)));
  const puff=keep(atmosphere(false));
  group.push(keep(vapour(puff,time)),keep(motes(time)));
  return { group,seconds,dispose() { for(const item of stock) item.dispose(); } };
}

/** The gorge the lift climbs through. Everything here is unlit and static, so
 * its price does not depend on the lamps. Near and far rock share a material. */
export function Chasm() {
  const root=useRef<Group>(null), { scene }=useGLTF(MODEL), tile=useTexture(TILE);
  const view=useMemo(()=>gorge(scene,tile),[scene,tile]);
  const warm=useRef(0);
  useRoomResource(view);
  useFrame(({ camera },dt)=>{
    if(!root.current) return;
    const at=root.current.matrixWorld.elements, x=camera.position.x-at[12], y=camera.position.y-at[13], z=camera.position.z-at[14];
    // Draw one piece at a time while the player is still far away, behind the
    // walls: otherwise every shader is built in the frame the shaft comes into view.
    const near=y<72 && Math.hypot(x,z)<18, fresh=!near && warm.current<view.group.length*2 ? view.group[warm.current++>>1] : undefined;
    for(const mesh of view.group) mesh.visible=!fresh || mesh===fresh;
    root.current.visible=near || !!fresh;
    if(!root.current.visible) return;
    seat3.set(x,y,z);
    climbed.value=Math.max(0,Math.min(1,(y-3)/62));
    if(!usePlaySession.getState().playMenu) view.seconds.value+=Math.min(.05,dt);
  });
  return <group ref={root}>{view.group.map(mesh=><primitive key={mesh.name || mesh.uuid} object={mesh} dispose={null} />)}</group>;
}
