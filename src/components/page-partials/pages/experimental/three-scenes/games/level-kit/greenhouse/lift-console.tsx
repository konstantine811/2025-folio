import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { CanvasTexture, SRGBColorSpace, type MeshBasicMaterial } from "three";
import type { LevelObject } from "../level.types";
import { Batch, randomSequence } from "./geometry";
import { IndustrialFinish } from "./industrial-finish";
import { BatchGeometry } from "./batch-geometry";
import type { GreenhouseRun } from "./run";
import { useRoomResource } from "./wall/use-room-resource";

function cabinet() {
  const m=new Batch(), steel="#a7997e", black="#242527", ochre="#d88628";
  m.box(black,0,0,-.15,.73,.63,.27);
  m.box(ochre,0,0,-.05,.746,.65,.074);
  m.box(steel,0,0,-.015,.71,.61,.04);
  m.box(black,0,.315,.018,.76,.037,.17);
  for (const s of [-1,1]) {
    m.box(ochre,s*.356,0,0,.034,.62,.104);
    m.tube(steel,[s*.37,-.22,.066],[s*.37,.2,.066],.014);
    for(const y of [-.22,.2]) m.tube(steel,[s*.37,y,-.085],[s*.37,y,.07],.018);
    for(const y of [-.266,.266,0]) m.tube(steel,[s*.31,y,0],[s*.31,y,.022],.014);
    m.box(black,s*.37,-.018,-.18,.024,.39,.114);
    for(let j=0;j<6;j++) m.box(steel,s*.384,j*.043-.118,-.18,.018,.019,.088);
  }
  // Three separate bezels, recessed selector switch, start lens and emergency mushroom.
  for(const x of [-.2,0,.2]) {
    const button=(color:string,z:number,length:number,r:number)=>m.tube(color,[x,-.086,z],[x,-.086,z+length],r);
    button(black,.007,.017,.087);
    button(x===.2 ? "#ffbd23" : steel,.024,.017,.078);
    button(black,.041,.015,.059);
    if (x<0) {
      button(steel,.056,.017,.044);
      m.box(black,x,-.086,.087,.023,.088,.033);
    } else if(x>0) {
      button("#62170f",.056,.047,.036);
      button("#c72013",.092,.033,.062);
      button("#fc3012",.125,.01,.053);
    }
  }
  for(const s of [-1,1]) {
    m.box(black,0,.133+s*.069,.018,.543,.014,.021);
    m.box(black,s*.266,.133,.018,.014,.14,.021);
  }
  m.box(black,0,.354,-.139,.41,.054,.095);
  return m.build()!;
}

// Upload the enamel markings once. Only the inset readout changes while travelling.
function display() {
  const canvas=document.createElement("canvas");
  canvas.width=640; canvas.height=560;
  const ctx=canvas.getContext("2d")!, rand=randomSequence(222);
  const map=new CanvasTexture(canvas);
  map.colorSpace=SRGBColorSpace;
  map.anisotropy=4;
  ctx.fillStyle="#424a45";ctx.fillRect(0,0,640,560);
  ctx.textAlign="center";
  ctx.fillStyle="#f2e4bc";ctx.font="bold 32px monospace";
  ctx.fillText("ЛІФТ    /    ШАХТА  09",320,48);
  for(const [i,name] of ["КЛЮЧ","ПІДЙОМ","СТОП"].entries()) {
    const x=120+i*200;
    ctx.fillStyle=i===2?"#932015":"#1b211f";ctx.fillRect(x-76,218,152,39);
    ctx.fillStyle="#f7ebcf";ctx.fillText(name,x,248);
  }
  for(let i=0;i<22;i++) {
    ctx.fillStyle=i%2 ? "#272622" : "#e0a23c";
    ctx.fillRect(56+i*24,499,24,16);
  }
  for(let i=0;i<8400;i++) {
    ctx.fillStyle=rand()<.5 ? "#19150960" : "#fcdfa032";
    ctx.fillRect(rand()*640,rand()*560,rand()**5*8+1,rand()*2.4);
  }
  let last="";
  const update=(run?:GreenhouseRun)=>{
    const locked=!run || run.stage==="wake" || run.stage==="purge";
    const depth=run ? Math.ceil(run.depth-run.lift) : 72;
    const line=(locked ? "БЛОК" : depth===0 ? "ВИХІД" : run.stage==="ascent" ? "↑ РУХ" : "ГОТОВО")+"   "+(depth ? "−" : "")+depth+" м";
    if(last!==line) {
      last=line;
      ctx.fillStyle="#101513";ctx.fillRect(59,78,522,136);
      ctx.font="bold 54px monospace";ctx.fillStyle=locked ? "#ff7345" : "#80ffc2";
      ctx.fillText(line,320,165,492);
      map.needsUpdate=true;
    }
    return locked;
  };
  return {map,update,dispose(){map.dispose();}};
}

export function LiftConsole({ object,run,editor }:{object:LevelObject;run?:GreenhouseRun;editor:boolean}) {
  const body=useMemo(cabinet,[]), dial=useMemo(display,[]);
  const lamp=useRef<MeshBasicMaterial>(null), beacon=useRef<MeshBasicMaterial>(null);
  useRoomResource(dial);
  useFrame(()=>{
    const locked=dial.update(run);
    lamp.current?.color.set(locked ? "#ff3414" : "#54ff98");
    if(lamp.current) beacon.current?.color.copy(lamp.current.color);
  });
  const [w,h,d]=object.scale;
  return <group scale={[w/.85,h/1.36,d/.8]} position={[0,h*.312,0]} rotation={[0,Math.PI+.46,0]}>
    <group rotation={[-.39,0,0]} position={[0,0,.134]}>
      <mesh castShadow receiveShadow>{editor ? <><BatchGeometry source={body}/><meshStandardMaterial vertexColors /></>
        : <IndustrialFinish source={body} metal />}</mesh>
      <mesh position={[0,0,.009]}><planeGeometry args={[.64,.56]} />
        <meshStandardMaterial map={dial.map} emissiveMap={dial.map} emissive="#ffffff" emissiveIntensity={.48} roughness={.51} />
      </mesh>
      <mesh position={[0,-.086,.065]} rotation={[Math.PI/2,0,0]}>
        <cylinderGeometry args={[.049,.055,.026,24]} />
        <meshBasicMaterial ref={lamp} toneMapped={false} />
      </mesh>
      <mesh position={[0,.392,-.138]}><boxGeometry args={[.358,.067,.07]}/>
        <meshBasicMaterial ref={beacon} toneMapped={false} />
      </mesh>
    </group>
  </group>;
}
