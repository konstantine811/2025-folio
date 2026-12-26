import { CanvasTexture, SRGBColorSpace } from "three";
import { randomSequence } from "../geometry";
import type { HallRoom } from "./hall";
import { pools } from "./hall-dressing";

// Soft fields only: R blood, G water, B contact shade. The shader cuts crisp
// edges with noise, so 32 px per metre is enough for the whole floor.
export function floorMask(hall:HallRoom) {
  const { x0,x1,z0,z1 }=hall.area, k=32;
  const canvas=document.createElement("canvas");
  canvas.width=Math.min(2048,Math.round((x1-x0)*k));
  canvas.height=Math.min(2048,Math.round((z1-z0)*k));
  const c=canvas.getContext("2d")!, rand=randomSequence(1409);
  c.scale(canvas.width/(x1-x0),canvas.height/(z1-z0));
  c.translate(-x0,-z0);
  c.fillStyle="#000";
  c.fillRect(x0,z0,x1-x0,z1-z0);
  c.globalCompositeOperation="lighter";
  function spot(x:number,z:number,r:number,long:number,turn:number,color:string,power:number) {
    c.save();
    c.translate(x,z);
    c.rotate(turn);
    c.scale(r*long,r);
    const g=c.createRadialGradient(0,0,0,0,0,1);
    g.addColorStop(0,`rgba(${color},${power})`);
    g.addColorStop(.55,`rgba(${color},${power*.62})`);
    g.addColorStop(1,`rgba(${color},0)`);
    c.fillStyle=g;
    c.fillRect(-1,-1,2,2);
    c.restore();
  }
  for (const p of pools(hall)) spot(p.x,p.z,p.r*1.7,p.long ?? 1,p.turn ?? 0,"255,0,0",p.long===2.6 ? .5 : .95);
  for (let i=0;i<95;i++) spot(x0+rand()*(x1-x0),z0+rand()*(z1-z0),.5+rand()**2*2.7,1+rand(),rand()*3,"0,255,0",.35+rand()*.5);
  for (const z of [z0,z1]) spot((x0+x1)/2,z,1.5,(x1-x0)/2.4,0,"0,0,255",.95);
  for (const x of [x0,x1]) spot(x,(z0+z1)/2,1.4,(z1-z0)/2.4,Math.PI/2,"0,0,255",.95);
  for (const o of [...hall.pillars,...hall.crates]) for (let j=0;j<2;j++)
    spot(o.position[0],o.position[2],o.scale[2]*(.86+j*.24),o.scale[0]/o.scale[2],0,"0,0,255",.72);
  const map=new CanvasTexture(canvas);
  map.flipY=false;
  map.anisotropy=4;
  return map;
}

export function paperAtlas() {
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=512;
  const c=canvas.getContext("2d")!, rand=randomSequence(66);
  for (let k=0;k<4;k++) {
    c.save();
    c.beginPath();
    c.rect(k%2*256,(k>>1)*256,256,256);
    c.clip();
    c.translate(k%2*256,(k>>1)*256);
    c.fillStyle=["#c9bd9c","#b5ad98","#d0c8b2","#a89468"][k];
    c.fillRect(0,0,256,256);
    c.fillStyle="#2a2620d0";
    if (k<3) {
      if (k<2) c.fillRect(18,16,220,24);
      for (let col=0;col<(k ? 2 : 3);col++) for (let y=k===2 ? 24 : 54;y<240;y+=9)
        if (rand()<.9) c.fillRect(18+col*(k ? 114 : 76),y,(k ? 100 : 64)*(.55+rand()*.45),3.4);
      if (!k) c.fillRect(96,70,140,72);
    } else {
      c.lineWidth=7;
      c.strokeStyle="#7c1d12";
      c.strokeRect(18,18,220,220);
      c.font="900 74px Arial";
      c.fillStyle="#7c1d12";
      c.textAlign="center";
      c.fillText("Б-2",128,152);
    }
    for (let i=0;i<24;i++) {
      const x=rand()*256,y=rand()*256,r=12+rand()*66,g=c.createRadialGradient(x,y,r*.2,x,y,r);
      g.addColorStop(0,"#3f2a1455"); g.addColorStop(.85,"#37230f4a"); g.addColorStop(1,"#37230f00");
      c.fillStyle=g;
      c.fillRect(0,0,256,256);
    }
    if (k%2) for (let i=0;i<26;i++) {
      c.fillStyle="#560609d0";
      c.beginPath();
      c.arc(60+rand()*90,170+rand()*60,rand()**3*21+1,0,7);
      c.fill();
    }
    c.restore();
  }
  const map=new CanvasTexture(canvas);
  map.colorSpace=SRGBColorSpace;
  return map;
}

/** Four wall stains: a burst, a slide down, a hand dragged aside and a spray. */
export function stains() {
  const canvas=document.createElement("canvas"), S=512;
  canvas.width=canvas.height=2*S;
  const c=canvas.getContext("2d")!, rand=randomSequence(909);
  const dot=(x:number,y:number,r:number,s=1)=>{ c.beginPath(); c.ellipse(x,y,r,r*s,0,0,7); c.fill(); };
  const run=(x:number,y:number,w:number,l:number)=>{
    let px=x;
    for (let t=0;t<l;t+=2) { px+=(rand()-.5)*.9; dot(px,y+t,w*(1-.55*t/l),1.3); }
    dot(px,y+l,w*1.05,1.5);
  };
  for (let k=0;k<4;k++) {
    c.save();
    c.beginPath();
    c.rect(k%2*S,(k>>1)*S,S,S);
    c.clip();
    c.translate(k%2*S,(k>>1)*S);
    const ink=()=>{ c.fillStyle=`rgba(${70+rand()*46|0},${rand()*7|0},${4+rand()*6|0},${.75+rand()*.25})`; };
    ink();
    if (k===0 || k===3) {
      const cx=256, cy=k ? 190 : 205;
      for (let i=0;i<(k ? 26 : 60);i++) { ink(); const a=rand()*6.28,r=rand()*(k ? 46 : 74); dot(cx+Math.cos(a)*r,cy+Math.sin(a)*r*.8,14+rand()*30); }
      for (let i=0;i<360;i++) {
        ink();
        const a=rand()*6.28,r=60+rand()**1.7*185;
        dot(cx+Math.cos(a)*r*(k ? 1.2 : 1),cy+Math.sin(a)*r*.8,1+rand()**4*11,.7+rand()*.7);
      }
      for (let i=0;i<(k ? 7 : 15);i++) { ink(); run(cx+(rand()-.5)*170,cy+rand()*45,2+rand()*5,50+rand()*190); }
    } else if (k===1) {
      // A back slid down here.
      for (let i=0;i<220;i++) { ink(); const t=i/220; dot(238+Math.sin(t*3)*16+(rand()-.5)*(80+60*t),90+t*380,4+rand()*17,1.9); }
      c.globalCompositeOperation="destination-out";
      for (let i=0;i<46;i++) { c.fillStyle="rgba(0,0,0,.6)"; c.fillRect(170+rand()*150,80+rand()*150,1+rand()*3,130+rand()*230); }
    } else {
      for (let f=0;f<4;f++) for (let t=0;t<300;t+=2) {
        ink();
        if (rand()<t/420) continue;
        dot(96+t,150+f*31+Math.sin(t*.011+f*.15)*42+(rand()-.5)*3,11*(1-t/430)+rand()*2);
      }
      ink(); dot(92,205,44,1.2);
      for (let f=0;f<4;f++) run(100+f*30,170+f*31,3,70+rand()*90);
    }
    c.restore();
  }
  const map=new CanvasTexture(canvas);
  map.colorSpace=SRGBColorSpace;
  map.anisotropy=4;
  return map;
}
