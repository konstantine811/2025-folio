import { BufferGeometry, Color, Float32BufferAttribute, Vector3 } from "three";
import type { Vec3 } from "../../level.types";
import { randomSequence } from "../geometry";

/** A pipe that collects slime underneath. `length` caps how far it may hang. */
export type Drip = { a:Vec3; b:Vec3; r:number; length:number; rate?:number };
const tones = ["#2a2010","#3b2c16","#191710","#46210f","#40361c","#2c110b"];

/** Rotten growth on pipes: crusts, torn curtains and strings with a drop at the
 * end. `sway` is the distance from the root, the finish bends it in the draught. */
export function rot(pipes:Drip[], seed:number) {
  const rand=randomSequence(seed), points:number[]=[], colors:number[]=[], sway:number[]=[];
  const c=new Color(), side=new Vector3(), dir=new Vector3(), at=new Vector3();
  const vertex=(p:Vec3,hang:number,k:number)=>{ points.push(...p); colors.push(c.r*k,c.g*k,c.b*k); sway.push(hang); };
  const quad=(p:Vec3[],h:number[],k:number[])=>{ for (const i of [0,1,2,0,2,3]) vertex(p[i],h[i],k[i]); };
  const tone=()=>c.set(tones[Math.floor(rand()*tones.length)]).multiplyScalar(1.3+rand()*1.3);

  function string(x:number,y:number,z:number,length:number,w:number) {
    tone();
    const n=5, bend=(rand()-.5)*.09, turn=rand()*6.28, rings:Vec3[][]=[], hang:number[]=[];
    for (let j=0;j<=n;j++) {
      const t=j/n, bead=j===n-1 ? 1.5+rand() : j===n ? .1 : 1-.72*t+.3*rand();
      hang.push(length*t);
      rings.push(Array.from({length:4},(_,i)=>{
        const a=turn+i*Math.PI/2;
        return [x+Math.cos(a)*w*bead+bend*t*t,y-length*t,z+Math.sin(a)*w*bead+bend*.6*t];
      }));
    }
    for (let j=0;j<n;j++) for (let i=0;i<4;i++) {
      const k=(i+1)%4;
      quad([rings[j][i],rings[j][k],rings[j+1][k],rings[j+1][i]],[hang[j],hang[j],hang[j+1],hang[j+1]],[1,1,1.3,1.3]);
    }
  }
  function crust(x:number,y:number,z:number,s:number) {
    tone();
    const n=7, turn=rand()*6.28;
    const rim=(k:number,drop:number)=>Array.from({length:n},(_,i):Vec3=>{
      const a=turn+i*6.283/n, r=s*k*(.75+rand()*.5);
      return [x+dir.x*Math.cos(a)*r*1.5+side.x*Math.sin(a)*r,y-drop,z+dir.z*Math.cos(a)*r*1.5+side.z*Math.sin(a)*r];
    });
    const top=rim(1,-s*.45), low=rim(.8,s*.22), tip:Vec3=[x,y-s*.62,z];
    for (let i=0;i<n;i++) {
      const j=(i+1)%n;
      quad([top[i],top[j],low[j],low[i]],[0,0,0,0],[.8,.8,1.1,1.1]);
      vertex(low[i],0,1.1); vertex(low[j],0,1.1); vertex(tip,0,1.25);
    }
  }
  function curtain(s:number,width:number,length:number,r:number) {
    tone();
    const columns=Math.max(4,Math.round(width/.055)), rows=4;
    const lengths=Array.from({length:columns+1},(_,i)=>{
      const u=i/columns;
      return length*Math.sin(Math.PI*u)**.55*(rand()<.14 ? .12 : .34+.66*rand());
    });
    const wave=rand()*6;
    const point=(i:number,j:number):Vec3=>{
      const q=s+(i/columns-.5)*width, out=.022*Math.sin(i*1.3+wave)*(j/rows)+.014*(rand()-.5);
      return [at.x+dir.x*q+side.x*out,at.y-r*.9-lengths[i]*j/rows,at.z+dir.z*q+side.z*out];
    };
    let previous=Array.from({length:rows+1},(_,j)=>point(0,j));
    for (let i=0;i<columns;i++) {
      const next=Array.from({length:rows+1},(_,j)=>point(i+1,j));
      for (let j=0;j<rows;j++) {
        const h=(k:number,m:number)=>lengths[k]*m/rows, tear=(m:number)=>.75+.8*m/rows;
        quad([previous[j],next[j],next[j+1],previous[j+1]],[h(i,j),h(i+1,j),h(i+1,j+1),h(i,j+1)],[tear(j),tear(j),tear(j+1),tear(j+1)]);
      }
      previous=next;
    }
  }
  for (const {a,b,r,length,rate=.62} of pipes) {
    at.set(...a);
    dir.set(...b).sub(at);
    const span=dir.length();
    dir.divideScalar(span);
    side.set(-dir.z,0,dir.x);
    for (let n=Math.max(1,Math.round(span*rate)),i=0;i<n;i++) {
      const s=(i+.1+rand()*.8)*span/n, weight=.35+rand()**1.6*.75, width=.25+rand()*.95*weight;
      for (let k=0;k<5+weight*9;k++) {
        const q=s+(rand()+rand()-1)*width*.8, over=(rand()-.5)*r*1.5;
        crust(at.x+dir.x*q+side.x*over,at.y+dir.y*q-Math.sqrt(Math.max(0,r*r-over*over))*.93,at.z+dir.z*q+side.z*over,.022+rand()**2*.075*(.6+weight));
      }
      if (rand()<.62) curtain(s,width*.75,length*weight*(.3+rand()*.45),r);
      for (let k=0;k<3+weight*8;k++) {
        const q=s+(rand()-.5)*width, over=(rand()-.5)*r;
        string(at.x+dir.x*q+side.x*over,at.y+dir.y*q-r*.8,at.z+dir.z*q+side.z*over,length*weight*(.12+rand()**2.2*.88),.004+rand()**2*.013);
      }
    }
  }
  const g=new BufferGeometry();
  g.setAttribute("position",new Float32BufferAttribute(points,3));
  g.setAttribute("color",new Float32BufferAttribute(colors,3));
  g.setAttribute("sway",new Float32BufferAttribute(sway,1));
  g.computeVertexNormals();
  return g;
}

/** Overhead pipes of the start room, in its own frame (see `structure.ts`). */
export const roomDrips:Drip[] = [
  { a:[-4.6,4.12,.36],b:[4.6,4.12,.36],r:.21,length:.52 },
  { a:[-2.8,4.33,.8],b:[-2.8,4.33,9.7],r:.236,length:.95 },
  { a:[-2.17,4.33,.8],b:[-2.17,4.33,9.7],r:.124,length:.6 },
  { a:[3.5,4.33,.8],b:[3.5,4.33,9.7],r:.124,length:.85 },
  { a:[-4.55,1.21,.6],b:[-4.55,1.21,8.3],r:.22,length:.42 },
];
