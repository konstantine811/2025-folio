import { useFrame, useLoader } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { DoubleSide, RepeatWrapping, TextureLoader, type Group } from "three";
import { abs, attribute, cos, dot, float, fract, mix, normalLocal, positionLocal, positionView,
  sin, smoothstep, texture, uniform, uv, vec3 } from "three/tsl";
import { MeshBasicNodeMaterial, SpriteNodeMaterial } from "three/webgpu";
import { usePlaySession } from "../play-session";
import { BatchGeometry } from "./batch-geometry";
import { chasm } from "./chasm";
import { randomSequence } from "./geometry";
import { atmosphere } from "./wall/daylight";
import { spriteCloud } from "./wall/sprite-cloud";
import { useRoomResource } from "./wall/use-room-resource";

function spray() {
  const rand=randomSequence(73), seconds=uniform(0),map=atmosphere(false);
  const seats:number[]=[], looks:number[]=[];
  for(let i=0;i<84;i++) {
    const a=rand()*6.28,r=6.8+rand()*7;
    seats.push(r*Math.cos(a),9+rand()*50,r*Math.sin(a),rand()*6.28);
    looks.push(7+rand()*12,3+rand()*5,.22+rand()*.33,0);
  }
  // Water escaping from the galleries breaks into widening, falling spray.
  for(const [x,y,z] of [[8,28,-6],[7,45,9],[-10,54,-3]]) {
    for(let i=0;i<42;i++) {
      seats.push(x+rand()-.5,y,z+rand()-.5,rand()*6.28);
      looks.push(.46+rand()*.71,1.8+rand()*2,.36+rand()*.42,1);
    }
  }
  const s=attribute("seat","vec4"), look=attribute("look","vec4");
  const phase=seconds.mul(.14).add(s.w), fall=fract(seconds.mul(.36).add(s.w));
  const spray=look.w, spread=fall.mul(spray);
  const m=new SpriteNodeMaterial({transparent:true,depthWrite:false,fog:false});
  m.positionNode=s.xyz.add(vec3(cos(phase).mul(1.3).sub(spread.mul(2)),sin(phase).mul(.5).sub(fall.mul(spread).mul(13)),sin(phase).mul(.74)));
  m.scaleNode=look.xy.mul(spread.mul(2).add(1));
  m.rotationNode=sin(phase).mul(.3);
  m.colorNode=mix(vec3(.13,.21,.21),vec3(.58,.71,.69),spray);
  m.opacityNode=texture(map,uv()).a.mul(look.z).mul(smoothstep(1,5,positionView.length()))
    .mul(float(1).sub(smoothstep(.48,1,spread))).mul(mix(float(1),smoothstep(0,.13,fall),spray));
  const mesh=spriteCloud("Shaft · spray",m,{seat:new Float32Array(seats),look:new Float32Array(looks)});
  return {mesh,seconds,dispose(){mesh.dispose();map.dispose();}};
}

// One static draw for the distant walls. Use the packed landscape relief
// and cool skylight through the well, independent of the lamp on the deck.
export function Chasm() {
  const group=useRef<Group>(null);
  const tile=useLoader(TextureLoader,"/textures/rock-strata.webp");
  const cave=useMemo(()=>{
    const map=tile.clone();
    map.wrapS=map.wrapT=RepeatWrapping;
    map.needsUpdate=true;
    const material=new MeshBasicNodeMaterial({side:DoubleSide,fog:false});
    const p=positionLocal, n=normalLocal, weights=abs(n).pow(4);
    const uvw=p.mul(vec3(.18,.12,.18));
    const grain=texture(map,uvw.zy).rgb.mul(weights.x).add(texture(map,uvw.xz).rgb.mul(weights.y))
      .add(texture(map,uvw.xy).rgb.mul(weights.z)).div(weights.x.add(weights.y).add(weights.z));
    const fine=texture(map,p.xz.mul(.43).add(p.y.mul(.3))).rgb;
    const lit=dot(n,vec3(.36,.81,-.45)).abs().mul(.77).add(.35);
    const wash=smoothstep(9,65,p.y);
    const diffuse=attribute("color","vec3").mul(lit).mul(grain.r.add(fine.g.mul(.38))).mul(grain.b).mul(wash.mul(1.6).add(.53));
    const haze=smoothstep(2,56,positionView.length()).mul(.67);
    const sky=mix(vec3(.042,.075,.079),vec3(.24,.35,.32),wash.mul(wash));
    material.colorNode=mix(diffuse,sky,haze);
    // Backlight the spray from the throat of the caisson. Fade out as
    // the car nears the lip so the actual water and daylight take over.
    const light=new MeshBasicNodeMaterial({transparent:true,depthWrite:false,fog:false});
    const radius=uv().sub(.5).length().mul(2);
    const core=float(1).sub(smoothstep(.14,.59,radius));
    light.colorNode=mix(vec3(.25,.42,.41),vec3(.99,1.18,1.03),core);
    light.opacityNode=float(1).sub(smoothstep(.26,1,radius)).mul(smoothstep(4,21,positionView.length()));
    return {material,light,geometry:chasm(),dispose(){material.dispose();light.dispose();map.dispose();}};
  },[tile]);
  useRoomResource(cave);
  const air=useMemo(spray,[]);
  useRoomResource(air);
  useFrame(({camera},dt)=>{
    if(!group.current) return;
    const origin=group.current.matrixWorld.elements;
    group.current.visible=camera.position.y<origin[13]+72 && Math.hypot(camera.position.x-origin[12],camera.position.z-origin[14])<18;
    if(group.current.visible && !usePlaySession.getState().playMenu) air.seconds.value+=Math.min(.05,dt);
  });
  return <group ref={group}>
    <mesh material={cave.material} raycast={()=>{}}><BatchGeometry source={cave.geometry}/></mesh>
    <mesh material={cave.light} position={[0,59,0]} rotation={[Math.PI/2,0,0]} raycast={()=>{}}>
      <planeGeometry args={[31,31]}/>
    </mesh>
    <primitive object={air.mesh} dispose={null}/>
  </group>;
}
