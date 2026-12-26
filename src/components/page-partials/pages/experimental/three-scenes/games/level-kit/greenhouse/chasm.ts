import type { Vec3 } from "../level.types";
import { Batch, randomSequence } from "./geometry";
import { DEPTH } from "./landmarks";

const tau=2*Math.PI;
const polar=(a:number,r:number,y:number):Vec3=>[r*Math.cos(a),y,r*Math.sin(a)];

/** Metres above the lower landing, in the shaft landmark's local frame.
 * The well is hollow. Only the caisson narrows back to the square water seal. */
export function chasm() {
  const m=new Batch(),rand=randomSequence(9307);
  const basalt=["#364646","#263839","#45504b","#29393a","#3c4c49"];
  const stone=["#65726b","#757d70","#515f59","#566862","#879084"];
  const pick=(a:string[])=>a[Math.floor(rand()*a.length)];
  const cable="#171d1d";
  // Long joints in the rock follow slightly tilted seams. Reuse a whole row
  // at each break so the back wall remains closed even between outcrops.
  const count=112, rows=38;
  const seams=Array.from({length:count},()=>rand()*2);
  let last:Vec3[]=[];
  for(let j=0;j<=rows;j++) {
    const y=8.1+(DEPTH-11)*j/rows;
    const row=seams.map((step,i)=>{
      const a=i*tau/count+.049*Math.sin(y*.12)+rand()*.021;
      const r=17+Math.sin(a*7+y*.055)*1.8+Math.sin(a*3-y*.14)*1.5+step+rand()*1.4;
      return polar(a,r,y+(j && j<rows ? Math.sin(a*4)*1.2+rand()*.65 : 0));
    });
    for(let i=0;j && i<count;i++) {
      const k=(i+1)%count;
      m.face(pick(basalt),last[i],last[k],row[k],row[i]);
    }
    last=row;
  }
  // Close the pit around the rectangular landing without capping the car.
  for(let i=0;i<count;i++) {
    const a=i*tau/count,b=(i+1)*tau/count;
    const sill=(t:number)=>polar(t,3.55/Math.max(Math.abs(Math.cos(t)),Math.abs(Math.sin(t))),8.1);
    m.face("#172323",sill(a),sill(b),polar(b,24,8.1),polar(a,24,8.1));
  }
  for(let i=0;i<128;i++) {
    const a=rand()*tau, y=11+rand()*50;
    const r=14.8+rand()*3, height=2.2+rand()*6.5;
    m.oval(pick(basalt),polar(a,r,y),[1+rand()*2.6,Math.min(height,y-8.45),1+rand()*2.9],
      [rand()*.25-.13,1,rand()*.27-.14]);
  }

  // Vaulted aqueducts recede on opposite faces of the chasm.
  for(const [x,y,r] of [[9,12,6.9],[-10,26,7.8],[11,40,6.5]]) {
    const arch=(side:number,a:number,radius:number):Vec3=>[x+side*1.18,y+Math.sin(a)*radius,Math.cos(a)*radius];
    for(const s of [-1,1]) {
      const y0=x===9 ? 8.2 : y-14;
      m.box(pick(stone),x,(y+y0)/2,s*(r+1.3),2.36,y-y0,2.6);
      m.box("#48564e",x,y,s*(r+1.3),2.79,.49,3.1);
      m.box("#53605a",x,y+r+1.46,s*11,2.52,2.1,9);
    }
    for(let i=0;i<26;i++) {
      const a=i*Math.PI/26,b=(i+1)*Math.PI/26,thick=r+1.06+rand()*.13;
      m.face(pick(stone),arch(-1,a,r),arch(1,a,r),arch(1,b,r),arch(-1,b,r));
      for(const s of [-1,1]) {
        const u=arch(s,a,thick),v=arch(s,b,thick);
        m.face(pick(stone),arch(s,a,r),arch(s,b,r),v,u);
        m.face("#495854",u,v,[v[0],y+r+1.6,v[2]],[u[0],y+r+1.6,u[2]]);
      }
    }
    m.box("#657264",x,y+r+1.66,0,2.74,.44,20);
  }
  // Broken concentric service walks. Extruded voussoirs show the intrados
  // from below and the coping as the car passes through each opening.
  for(const [y,r,gap] of [[13,8.6,3.4],[30,7.5,1.6],[46,9,4.6],[60,6,2.45],[63,5.6,5.65]]) {
    for(let i=0;i<44;i++) {
      const a=i*tau/44,b=(i+1)*tau/44;
      if(Math.abs(a-gap)<.34 || (y===46 && a<1.8)) continue;
      const outer=r+2.2, h=y-.7-rand()*.38, lip=r-rand()*.13;
      const wall=(rad:number,lo:number,hi:number,color:string)=>
        m.face(color,polar(a,rad,lo),polar(b,rad,lo),polar(b,rad,hi),polar(a,rad,hi));
      wall(lip,h,y,pick(stone));
      wall(lip-.09,y-.16,y+.08,"#859080");
      wall(outer,h,y,"#38433f");
      m.face("#34433f",polar(a,lip,h),polar(b,lip,h),polar(b,outer,h),polar(a,outer,h));
      m.face(pick(stone),polar(a,lip,y),polar(b,lip,y),polar(b,outer,y),polar(a,outer,y));
      if(i%6===0) m.box("#45534b",...polar(a,(r+17)/2,y-.49),17-r,.95,1.6,-a);
      if(rand()<.31) {
        const long=.5+rand()*3.8;
        for(let k=0;k<6;k++) {
          const base=polar(a+rand()*.12,lip+.15,y-.21);
          m.tube(k%2 ? "#27372b" : "#475337",base,[base[0]+.12,Math.max(8.2,y-long*(.4+rand())),base[2]-.16],.036+rand()*.13,.009);
        }
      }
    }
  }
  // Irregular ledges cradle the lake and the mineral beds instead of
  // presenting a flat black underside to someone looking up from below.
  for(let i=0;i<58;i++) {
    const a=i*tau/58, r=11.8+rand()*2;
    const foot=polar(a,r,44+rand()*2);
    m.oval(pick(basalt),foot,[2+rand()*1.8,1.9+rand()*3.1,2.3+rand()*1.5],[.15,1,.18]);
    if(i%3===1) m.tube("#34413d",foot,[foot[0]-.42,foot[1]-4-rand()*4,foot[2]+.31],.84,.023);
  }
  for(let i=0;i<16;i++) {
    const a=rand()*tau,r=5.9+rand()*3;
    const start=polar(a,r,8.3),end=polar(a+.12,r+.3,64);
    m.tube(cable,start,end,i%3 ? .043 : .093);
    if(i%3===0) m.tube(cable,[start[0]+.22,start[1],start[2]],[end[0]+.22,end[1],end[2]],.032);
  }
  return m.build()!;
}
