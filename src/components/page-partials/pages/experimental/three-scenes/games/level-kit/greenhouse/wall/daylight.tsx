import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import { useRoomResource } from "./use-room-resource";
import { AdditiveBlending, CanvasTexture, SRGBColorSpace, type Texture } from "three";
import { attribute, cos, materialColor, sin, texture, uniform, uv, vec3 } from "three/tsl";
import { SpriteNodeMaterial } from "three/webgpu";
import { usePlaySession } from "../../play-session";
import { randomSequence } from "../geometry";
import { spriteCloud } from "./sprite-cloud";

export function atmosphere(glass:boolean) {
  const rand=randomSequence(glass?387:79);
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=256;
  const ctx=canvas.getContext("2d")!;
  const pixels=ctx.createImageData(256,256);
  // Layer noise at several scales so that the mist has wispy, irregular edges.
  const values=new Float32Array(256*256);
  for(let size=4;size<=128;size*=2) {
    const grid=Float32Array.from({length:(size+1)**2},rand);
    for(let i=0;i<values.length;i++){
      const u=(i%256)*size/256, v=(i>>8)*size/256;
      const x=u%1,y=v%1,k=Math.floor(u)+Math.floor(v)*(size+1);
      values[i]+=((grid[k]*(1-x)+grid[k+1]*x)*(1-y)+(grid[k+size+1]*(1-x)+grid[k+size+2]*x)*y)/Math.sqrt(size);
    }
  }
  for(let i=0;i<values.length;i++) {
    const x=(i%256-128)/128,y=((i>>8)-128)/128;
    const edge=Math.max(0,1-x*x-y*y);
    const n=values[i];
    const base=glass ? 140+n*95+edge*32-(y+.65)**2*n*23 : 255;
    pixels.data.set([base*.94,base,base,glass?255:Math.max(0,n-.31)**2*edge*370],i*4);
  }
  ctx.putImageData(pixels,0,0);
  if(glass) {
    ctx.fillStyle="#29383b66";
    for(let i=0;i<2100;i++) {
      const x=rand()*256,y=rand()*256;
      if(rand()<.18 || y>192+Math.sin(x*.12)*27 || x<14 || x>241) ctx.fillRect(x,y,rand()*2.4,rand()*5);
    }
  }
  const map=new CanvasTexture(canvas);
  map.colorSpace=SRGBColorSpace;
  return map;
}

const WISPS=18;
/** Slow haze in the window light. Drifts on the GPU, one draw. */
function haze(map:Texture) {
  const seconds=uniform(0), seats=new Float32Array(WISPS*4), looks=new Float32Array(WISPS*4);
  for (let i=0;i<WISPS;i++) {
    seats.set([1.3,.46+i%5*.54,8.8-i%7*.62,i*8.61],i*4);
    looks.set([2.9+i%4*.43,1.45+i%3*.59,i%5===0 ? .135 : .058,0],i*4);
  }
  const seat=attribute("seat","vec4"), look=attribute("look","vec4"), t=seconds.mul(.15).add(seat.w);
  const wisp=texture(map,uv()), m=new SpriteNodeMaterial({ transparent:true,depthWrite:false,color:"#acc4c6" });
  m.positionNode=seat.xyz.add(vec3(cos(t).mul(1.56),sin(t.mul(.9)).mul(.32),0));
  m.rotationNode=sin(t.mul(.45)).mul(.68);
  m.scaleNode=look.xy;
  m.colorNode=materialColor.mul(wisp.rgb);
  m.opacityNode=wisp.a.mul(look.z);
  return Object.assign(spriteCloud("Start room · haze",m,{ seat:seats,look:looks }),{ seconds });
}

export function Daylight() {
  const sky=useMemo(()=>{
    const fog=atmosphere(false), pane=atmosphere(true), wisps=haze(fog);
    return { fog,pane,wisps,dispose() { for (const r of [wisps,fog,pane]) r.dispose(); } };
  },[]);
  useRoomResource(sky);
  useFrame((_,dt)=>{
    if (!usePlaySession.getState().playMenu) sky.wisps.seconds.value+=Math.min(.05,dt);
  });
  return <>
    <mesh position={[1.435,3.44,9.94]} rotation-y={Math.PI}>
      <planeGeometry args={[2.26,1.56]}/>
      <meshBasicMaterial map={sky.pane} color={[1.65,1.76,1.77]} toneMapped={false}/>
    </mesh>
    <pointLight position={[1.43,3.38,9.09]} intensity={16} color="#d0e4e7" distance={9}/>
    <pointLight position={[-2.59,2.8,6.87]} intensity={8} color="#b5cecc" distance={7}/>
    <pointLight position={[-.45,1.43,8.46]} intensity={1.47} color="#a5bbc0" distance={5} />
    <pointLight position={[2.72,2.1,6.23]} intensity={2.4} color="#a2afb0" distance={5} />
    <sprite position={[1.43,3.48,9.47]} scale={[5.8,4.2,1]}>
      <spriteMaterial map={sky.fog} transparent opacity={.37} blending={AdditiveBlending} depthWrite={false} color="#daefff" />
    </sprite>
    <primitive object={sky.wisps} dispose={null} />
  </>;
}
