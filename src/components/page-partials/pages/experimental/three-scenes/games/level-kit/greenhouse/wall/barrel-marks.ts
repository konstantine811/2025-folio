import {
  CanvasTexture, DynamicDrawUsage, InstancedMesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, SRGBColorSpace,
  type Material, type Texture,
} from "three";
import { randomSequence } from "../geometry";

function draw(width:number, height:number, paint:(c:CanvasRenderingContext2D)=>void) {
  const canvas=document.createElement("canvas");
  canvas.width=width;
  canvas.height=height;
  paint(canvas.getContext("2d")!);
  return new CanvasTexture(canvas);
}

const scorch=()=>draw(256,256,c=>{
  c.translate(128,128);
  const g=c.createRadialGradient(0,0,8,0,0,124);
  g.addColorStop(0,"rgba(4,3,2,.97)"); g.addColorStop(.42,"rgba(7,5,4,.8)"); g.addColorStop(1,"rgba(9,7,5,0)");
  c.fillStyle=g;
  c.fillRect(-128,-128,256,256);
  c.fillStyle="rgba(4,3,2,.4)";
  for (let i=0;i<90;i++) {
    const a=i*2.4, r=60+(i*37%64), w=.02+(i%5)*.012;
    c.beginPath(); c.moveTo(0,0); c.lineTo(Math.cos(a-w)*r,Math.sin(a-w)*r); c.lineTo(Math.cos(a+w)*r,Math.sin(a+w)*r); c.fill();
  }
});

const contact=()=>draw(64,64,c=>{
  const g=c.createRadialGradient(32,32,10,32,32,32);
  g.addColorStop(0,"#000e"); g.addColorStop(.5,"#0009"); g.addColorStop(1,"#0000");
  c.fillStyle=g;
  c.fillRect(0,0,64,64);
});

/** Flat marks on the floor, one slot per drum, all in one draw. */
function stamps(material:Material, count:number) {
  const plane=new PlaneGeometry(1,1).rotateX(-Math.PI/2), stamp=new Object3D();
  const mesh=new InstancedMesh(plane,material,count);
  mesh.frustumCulled=false;
  mesh.raycast=()=>{};
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  function put(i:number, x:number, y:number, z:number, size:number, yaw=0) {
    stamp.position.set(x,y,z);
    stamp.rotation.y=yaw;
    stamp.scale.set(size,1,size);
    stamp.updateMatrix();
    mesh.setMatrixAt(i,stamp.matrix);
    mesh.instanceMatrix.needsUpdate=true;
  }
  for (let i=0;i<count;i++) put(i,0,0,0,0);
  return { mesh,put,dispose() { plane.dispose(); material.dispose(); mesh.dispose(); } };
}

/** Soot left by a blast, and the contact shadow under every standing drum. */
export function floorMarks(count:number) {
  const soot=scorch(), soft=contact(), flat={ transparent:true,depthWrite:false,polygonOffset:true };
  const burn=stamps(new MeshStandardMaterial({ ...flat,map:soot,roughness:1,polygonOffsetFactor:-2 }),count);
  const shade=stamps(new MeshBasicMaterial({ ...flat,map:soft,color:"#000",fog:false,polygonOffsetFactor:-1 }),count);
  return { burn,shade,dispose() { for (const r of [burn,shade,soot,soft]) r.dispose(); } };
}

const FRAMES=8;
/** Drawn frames of burning fuel in one strip: tongues that lean and split. */
export function flames() {
  const W=128, H=256, rand=randomSequence(77);
  const map:Texture=draw(W*FRAMES,H,c=>{
    c.globalCompositeOperation="lighter";
    for (let f=0;f<FRAMES;f++) {
      c.save();
      c.beginPath(); c.rect(f*W,0,W,H); c.clip();
      c.translate(f*W,0);
      for (let k=0;k<9;k++) {
        const x=64+(rand()-.5)*56, tall=(90+rand()*135)*(1-Math.abs(x-64)/70), lean=(rand()-.5)*34, wave=rand()*6.28, w=11+rand()*9;
        for (let t=0;t<1;t+=.03) {
          const r=w*(1-t)**.8+1.5, px=x+(64-x)*t*.5+lean*t*t+Math.sin(wave+t*7)*8*t, py=H-24-tall*t;
          const g=c.createRadialGradient(px,py,0,px,py,r*1.5);
          g.addColorStop(0,`rgba(255,${190-120*t|0},${70-62*t|0},.17)`); g.addColorStop(1,"rgba(120,16,0,0)");
          c.fillStyle=g;
          c.fillRect(px-r*1.5,py-r*1.5,r*3,r*3);
        }
      }
      c.restore();
    }
  });
  map.colorSpace=SRGBColorSpace;
  map.repeat.x=1/FRAMES;
  return { map,play(seconds:number) { map.offset.x=Math.floor(seconds*15)%FRAMES/FRAMES; },dispose:()=>map.dispose() };
}
