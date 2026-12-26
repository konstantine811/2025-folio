import { BufferAttribute, BufferGeometry, Float32BufferAttribute, PlaneGeometry } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Vec3 } from "../../level.types";
import { randomSequence } from "../geometry";
import { clear, type HallRoom } from "./hall";
import type { Drip } from "./rot";
import { Solids } from "./solids";

const iron="#5b5c57", edge="#7d7968", black="#24272a", rust="#7a4129", ochre="#8f6a35";
/** Strip lamps of the start room carried on along the side walls. */
export type Strip = { at:Vec3; facing:Vec3 };

export function hallStrips({ area, floor, vents, door }:HallRoom):Strip[] {
  const x=area.x0+.06, mid=(area.x0+area.x1)/2;
  const free=(px:number)=>vents.every(v=>Math.abs(v.x-px)>4);
  return [
    { at:[x,floor+3.3,door-9.5], facing:[1,0,0] }, { at:[x,floor+3.3,door+9.5], facing:[1,0,0] },
    ...[[mid-4,area.z0+.06,1],[mid-5,area.z1-.06,-1]].filter(([px])=>free(px))
      .map(([px,pz,s]):Strip=>({ at:[px,floor+3.3,pz], facing:[0,0,s] })),
  ];
}

/** Everything static that dresses the hall, merged by finish. */
export function dressing(hall:HallRoom) {
  const { area, floor, roof, pillars, vents, door } = hall;
  const { x0,x1,z0,z1 } = area, rand=randomSequence(5113), pick=<T,>(list:T[])=>list[Math.floor(rand()*list.length)];
  const metal=new Solids(), junk=new Solids(), drips:Drip[]=[];
  const ceiling=floor+roof;

  // Three service pipes run round both long walls, with flanges and hangers.
  for (const [z,s] of [[z0,1],[z1,-1]]) {
    const lines=[[4.35,.21,.36,iron],[4.86,.095,.22,black],[3.92,.06,.17,rust]] as const;
    for (const [h,r,off,color] of lines) {
      const a:Vec3=[x0+.1,floor+h,z+s*off], b:Vec3=[x1-.1,floor+h,z+s*off];
      metal.tube(color,a,b,r,r>.1 ? 22 : 10);
      drips.push({ a:[x0+.5,a[1],a[2]],b:[x1-.5,b[1],b[2]],r,length:r>.1 ? 1.15 : .42,rate:r>.1 ? .6 : .22 });
    }
    for (let x=x0+1.4;x<x1-.6;x+=3.1) {
      const y=floor+4.35, zz=z+s*.36;
      for (const d of [-.07,.07]) metal.tube(edge,[x+d-.018,y,zz],[x+d+.018,y,zz],.285,20);
      for (let k=0;k<8;k++) {
        const a=k*Math.PI/4, dy=.247*Math.sin(a), dz=.247*Math.cos(a);
        metal.tube(rust,[x-.11,y+dy,zz+dz],[x+.11,y+dy,zz+dz],.019,6);
      }
      metal.box(black,[x+.6,y+.04,z+s*.1],[.09,1.5,.13]);
      metal.box(black,[x+.6,y-.25,z+s*.3],[.09,.06,.5]);
    }
    // Risers drop from the main pipe into the floor, one with a hand wheel.
    for (const [i,x] of [x0+3.2,x0+13.6,x0+24.4,x1-3.1].entries()) {
      if (vents.some(v=>Math.abs(v.x-x)<3.6 && Math.abs(v.z-z)<3)) continue;
      const zz=z+s*.36, y=floor+4.35, r=i%2 ? .13 : .085;
      metal.curve(i%2 ? rust : iron,[[x-.9,y,zz],[x-.35,y-.04,zz],[x-.04,y-.36,zz],[x,y-1,zz],[x,floor+2,zz],[x,floor-.05,zz]],r,14);
      for (const h of [.09,1.24,2.7]) metal.tube(edge,[x,floor+h,zz],[x,floor+h+.05,zz],r+.055,16);
      if (i%2) continue;
      metal.tube(black,[x,floor+1.5,zz],[x,floor+1.5,zz+s*.24],.03,8);
      metal.ring(rust,[x,floor+1.5,zz+s*.25],.15,.018,[0,0,0]);
      for (let k=0;k<3;k++) {
        const a=k*Math.PI/3;
        metal.tube(rust,[x-.15*Math.cos(a),floor+1.5-.15*Math.sin(a),zz+s*.25],[x+.15*Math.cos(a),floor+1.5+.15*Math.sin(a),zz+s*.25],.011,6);
      }
    }
    metal.box(black,[(x0+x1)/2,floor+.06,z+s*.03],[x1-x0,.12,.07]);
  }
  // Steel round the pillars: torn corner guards and the cable down one face.
  for (const o of pillars) {
    const [x,,z]=o.position, w=o.scale[0]/2, d=o.scale[2]/2;
    for (const sx of [-1,1]) for (const sz of [-1,1]) {
      const h=1.05+rand()*.5;
      metal.box(pick([rust,iron,ochre]),[x+sx*(w-.055),floor+h/2,z+sz*(d+.008)],[.15,h,.02],[0,0,(rand()-.5)*.02]);
      metal.box(rust,[x+sx*(w+.008),floor+h/2,z+sz*(d-.055)],[.02,h,.15]);
    }
    metal.box(iron,[x,floor+.09,z],[2*w+.09,.18,2*d+.09]);
    metal.box(black,[x,ceiling-.14,z],[2*w+.16,.28,2*d+.16]);
    const s=z>door ? -1 : 1, px=x+.3+rand()*.3;
    metal.curve(black,[[px,ceiling,z+s*(d+.03)],[px+.03,floor+5.6,z+s*(d+.05)],[px-.05,floor+3.6,z+s*(d+.03)],[px,floor+1.62,z+s*(d+.03)]],.021,7);
    metal.box(iron,[px,floor+1.45,z+s*(d+.07)],[.26,.36,.14]);
    metal.box(rust,[px,floor+1.45,z+s*(d+.143)],[.2,.29,.012],[0,.22*s,0]);
    // A ring of old moisture feeds the growth under each capital.
    for (const q of [-1,1]) drips.push({ a:[x-w,ceiling-.24,z+q*(d+.07)],b:[x+w,ceiling-.24,z+q*(d+.07)],r:.05,length:.8,rate:.8 });
  }
  for (const { at:[x,y,z],facing:[nx,,nz] } of hallStrips(hall))
    metal.box("#3a3f3a",[x+nx*.04,y,z+nz*.04],nx ? [.1,.24,1.34] : [1.34,.24,.1]);
  // The two crates by the airlock are steel lockers now.
  for (const o of hall.crates) {
    const [x,y,z]=o.position, [w,h,d]=o.scale;
    metal.box("#4c5a4e",[x,y,z],[w-.05,h-.03,d-.05]);
    for (const t of [-1,1]) {
      metal.box(black,[x,y+t*(h/2-.04),z],[w,.08,d]);
      for (const s of [-1,1]) metal.box(rust,[x+t*(w/2-.04),y,z+s*(d/2-.04)],[.08,h,.08]);
      metal.box(iron,[x+t*w*.23,y,z],[.06,h-.1,d-.01]);
    }
  }
  // Slack cables between the ceiling pipes.
  for (let i=0;i<13;i++) {
    const x=x0+3+rand()*(x1-x0-9), z=z0+3+rand()*(z1-z0-6), span=2.2+rand()*3.4, a=rand()*3.14, sag=.4+rand()*1.1;
    metal.curve(pick([black,black,rust]),Array.from({length:7},(_,k):Vec3=>{
      const t=k/6;
      return [x+Math.cos(a)*span*t,ceiling-.05-sag*4*t*(1-t),z+Math.sin(a)*span*t];
    }),.012+rand()*.016,6);
  }
  // A few torn ends hang free, out of reach of the camera.
  for (let i=0;i<9;i++) {
    const x=x0+4+rand()*(x1-x0-8), z=z0+2+rand()*(z1-z0-4), l=1+rand()*1.5;
    metal.curve(black,[[x,ceiling,z],[x+.05,ceiling-l*.4,z-.04],[x-.07,ceiling-l*.8,z+.03],[x+.13,ceiling-l,z+.09]],.016,6);
  }

  // Litter gathers along the walls and round the pillars, never in the walkways.
  function place(r:number,open=.16):[number,number]|undefined {
    for (let k=0;k<30;k++) {
      const mode=rand(), off=r+rand()**2.2*2.6;
      let x=x0+rand()*(x1-x0), z=z0+rand()*(z1-z0);
      if (mode<.5) z=rand()<.5 ? z0+off : z1-off;
      else if (mode<.64) x=rand()<.6 ? x0+off : x1-off;
      else if (mode<1-open && pillars.length) {
        const o=pick(pillars), a=rand()*6.28, q=1.05+r+rand()**1.5*1.3;
        x=o.position[0]+Math.cos(a)*q*1.1; z=o.position[2]+Math.sin(a)*q*1.1;
      }
      if (clear(hall,x,z,r)) return [x,z];
    }
  }
  const stone=["#7b7568","#5f5b50","#948c7b","#47463f","#6d4436"];
  for (let i=0;i<26;i++) {
    const p=place(.7,0);
    if (!p) continue;
    for (let k=0,n=9+rand()*17;k<n;k++) {
      const a=rand()*6.28, q=rand()**.7*.95, r=.03+rand()**2.4*.21;
      junk.lump(pick(stone),[p[0]+Math.cos(a)*q,floor+r*.3,p[1]+Math.sin(a)*q],[r*1.3,r*.62,r],rand()*6,r>.1 ? 1 : 0);
    }
  }
  for (let i=0;i<150;i++) {
    const p=place(.1,.5), r=.012+rand()**3*.07;
    if (p) junk.lump(pick(stone),[p[0],floor+r*.3,p[1]],[r*1.4,r*.6,r],rand()*6,0);
  }
  // Tied sacks, slumped against each other.
  for (let i=0;i<15;i++) {
    const p=place(.55,0);
    if (!p) continue;
    for (let k=0;k<1+rand()*3;k++) {
      const r=.24+rand()*.15, x=p[0]+(rand()-.5)*.8, z=p[1]+(rand()-.5)*.8, c=pick(["#15181a","#1b1d1b","#23251d","#2b2320"]);
      junk.lump(c,[x,floor+r*.62,z],[r*1.15,r*.8,r],rand()*6,2);
      junk.tube(c,[x,floor+r*1.24,z],[x+.05,floor+r*1.24+.13,z+.02],.035,7,.075);
    }
  }
  // Soaked cartons with open flaps.
  for (let i=0;i<13;i++) {
    const p=place(.5,0);
    if (!p) continue;
    const w=.36+rand()*.35, h=.2+rand()*.32, d=.3+rand()*.3, a=rand()*3.1, c=pick(["#6d5334","#5c452c","#7b6340"]);
    const turn=(x:number,y:number,z:number):Vec3=>[p[0]+x*Math.cos(a)+z*Math.sin(a),floor+y,p[1]-x*Math.sin(a)+z*Math.cos(a)];
    for (const s of [-1,1]) {
      junk.box(c,turn(s*w/2,h/2,0),[.012,h,d],[0,a,(rand()-.5)*.16]);
      junk.box(c,turn(0,h/2,s*d/2),[w,h,.012],[0,a,0]);
      junk.box(c,turn(s*(w/2+d*.2),h-.05*rand(),0),[d*.42,.01,d],[0,a,-s*(.35+rand()*.6)]);
    }
    junk.box("#3a2d20",turn(0,.012,0),[w,.014,d],[0,a,0]);
  }
  // Broken pallets and boards.
  for (let i=0;i<11;i++) {
    const p=place(.8,0);
    if (!p) continue;
    const a=rand()*3.14;
    for (let k=0;k<3+rand()*4;k++) {
      const q=(k-2)*.19, l=.7+rand()*.8;
      junk.box(pick(["#574634","#453727","#6b573f","#38302a"]),
        [p[0]+Math.sin(a)*q,floor+.03+rand()*.09,p[1]+Math.cos(a)*q],[l,.026,.1+rand()*.05],[(rand()-.5)*.12,a+(rand()-.5)*.6,(rand()-.5)*.14]);
    }
  }
  // Cans and bottles, most of them on their side.
  for (let i=0;i<130;i++) {
    const p=place(.15,.3);
    if (!p) continue;
    const a=rand()*6.28, up=rand()<.16, can=rand()<.6, r=can ? .034 : .037, l=can ? .115 : .2;
    const end=(t:number,h=r):Vec3=>up ? [p[0],floor+t,p[1]] : [p[0]+Math.cos(a)*t,floor+h,p[1]+Math.sin(a)*t];
    const c=can ? pick(["#8b8a80","#7c2f24","#3f5d63","#8a7437","#59554a"]) : pick(["#2c3b22","#3e2a17","#4b5751"]);
    junk.tube(c,end(0),end(l),r,10,can && rand()<.5 ? r*.7 : r);
    if (!can) {
      junk.tube(c,end(l),end(l+.05),r,10,.014);
      junk.tube(c,end(l+.05),end(l+.11),.014,8);
    }
  }
  for (let i=0;i<5;i++) {
    const p=place(.5,0);
    if (!p) continue;
    for (let k=0;k<1+rand()*2.4;k++) junk.ring("#1a1b1b",[p[0]+rand()*.1,floor+.1+k*.19,p[1]+rand()*.1],.27,.098,[Math.PI/2+(rand()-.5)*.1,0,0]);
  }
  // What the infected leave behind.
  for (let i=0;i<34;i++) {
    const p=place(.3,.35);
    if (!p) continue;
    const a=rand()*6.28, l=.14+rand()*.25, c=pick(["#a59a7c","#8a7a5c","#6f5b44"]);
    const b:Vec3=[p[0]+Math.cos(a)*l,floor+.03,p[1]+Math.sin(a)*l];
    junk.tube(c,[p[0],floor+.022,p[1]],b,.013,7);
    for (const e of [[p[0],floor+.024,p[1]] as Vec3,b]) junk.lump(c,e,[.026,.021,.023],a,0);
  }
  for (let i=0;i<24;i++) {
    const p=place(.4,.2);
    if (p) junk.lump(pick(["#37322b","#2c3232","#40261f","#4b463a"]),[p[0],floor+.025,p[1]],[.2+rand()*.32,.035+rand()*.03,.14+rand()*.22],rand()*6,2);
  }

  // Loose sheets. Each keeps a corner of the atlas and curls its own way.
  const sheets:BufferGeometry[]=[];
  for (let i=0;i<210;i++) {
    const p=place(.2,.42);
    if (!p) continue;
    const w=.21+rand()*.16, h=w*1.38, g=new PlaneGeometry(w,h,4,4), pos=g.attributes.position, uv=g.attributes.uv;
    const curl=.02+rand()**2*.11, a=rand()*6.28, tile=Math.floor(rand()*4), wave=rand()*6;
    for (let k=0;k<pos.count;k++) {
      const x=pos.getX(k)/w, y=pos.getY(k)/h, t=x*Math.cos(a)+y*Math.sin(a);
      pos.setZ(k,.007+rand()*.002+curl*(Math.max(0,t)**2*2.6+.09*(1+Math.sin(5*y+wave))));
      uv.setXY(k,(uv.getX(k)+tile%2)/2,(uv.getY(k)+Math.floor(tile/2))/2);
    }
    g.computeVertexNormals();
    const tint=.35+rand()*.6;
    g.setAttribute("color",new BufferAttribute(new Float32Array(pos.count*3).fill(tint),3));
    sheets.push(g.rotateX(-Math.PI/2).rotateY(rand()*6.28).translate(p[0],floor,p[1]));
  }
  const papers=mergeGeometries(sheets);
  for (const g of sheets) g.dispose();
  return { metal:metal.build(), junk:junk.build(), papers, drips };
}

export type Smear = { at:Vec3; facing:Vec3; size:number; tile:number; roll:number };
/** Blood on the walls and pillars: four stains from one atlas. */
export function smears({ area, floor, pillars, vents, door }:HallRoom) {
  const rand=randomSequence(8821), list:Smear[]=[];
  pillars.forEach((o,i)=>{
    const [x,,z]=o.position, s=z>door ? -1 : 1;
    if (i%3!==1) list.push({ at:[x+(rand()-.5)*.3,floor+1.05+rand()*.4,z+s*(o.scale[2]/2+.012)],facing:[0,0,s],size:1.5,tile:i%4,roll:0 });
    if (i%2) list.push({ at:[x-o.scale[0]/2-.012,floor+1.2,z+(rand()-.5)*.3],facing:[-1,0,0],size:1.4,tile:(i+2)%4,roll:0 });
  });
  for (const v of vents) for (const s of [-1,1])
    list.push({ at:[v.x+s*3.3,floor+1.1+rand()*.5,v.dz>0 ? area.z0+.014 : area.z1-.014],facing:[0,0,v.dz],size:2.3,tile:s>0 ? 0 : 3,roll:0 });
  for (const s of [-1,1]) list.push({ at:[area.x0+.014,floor+1.3,door+s*(3+rand())],facing:[1,0,0],size:2.2,tile:s>0 ? 1 : 2,roll:0 });
  const points:number[]=[], uvs:number[]=[], normals:number[]=[];
  for (const { at:[x,y,z],facing:[nx,,nz],size,tile } of list) {
    const corner=(u:number,v:number)=>{
      points.push(x+nz*(u-.5)*size,y+(v-.5)*size,z-nx*(u-.5)*size);
      uvs.push((u+tile%2)/2,(v+Math.floor(tile/2))/2);
      normals.push(nx,0,nz);
    };
    for (const [u,v] of [[0,0],[1,0],[1,1],[0,0],[1,1],[0,1]]) corner(u,v);
  }
  const g=new BufferGeometry();
  g.setAttribute("position",new Float32BufferAttribute(points,3));
  g.setAttribute("normal",new Float32BufferAttribute(normals,3));
  g.setAttribute("uv",new Float32BufferAttribute(uvs,2));
  return g;
}

export type Pool = { x:number; z:number; r:number; long?:number; turn?:number };
/** Blood on the hall floor: pools by the pillars, trails to both burrows. */
export function pools({ area, pillars, vents, lift, door }:HallRoom):Pool[] {
  const rand=randomSequence(3307), list:Pool[]=[];
  for (const o of pillars) {
    const s=o.position[2]>door ? -1 : 1;
    list.push({ x:o.position[0]+(rand()-.5)*1.6,z:o.position[2]+s*(1.7+rand()*1.2),r:.5+rand()*.75,long:1+rand()*.8,turn:rand()*3 });
  }
  for (let i=0;i<9;i++) list.push({ x:area.x0+5+rand()*(area.x1-area.x0-10),z:door+(rand()-.5)*17,r:.3+rand()*.6,long:1+rand(),turn:rand()*3 });
  // Something was dragged into each hole.
  for (const v of vents) {
    const from=[area.x1-7.5-rand()*4,lift+(v.dz>0 ? -3 : 3)], to=[v.x+v.dx*1.2,v.z+v.dz*1.2];
    const n=26, turn=Math.atan2(to[1]-from[1],to[0]-from[0]);
    for (let i=0;i<n;i++) {
      const t=i/(n-1), bend=Math.sin(t*Math.PI)*1.1;
      list.push({ x:from[0]+(to[0]-from[0])*t-Math.sin(turn)*bend+(rand()-.5)*.16,z:from[1]+(to[1]-from[1])*t+Math.cos(turn)*bend,
        r:.15+rand()*.12+(i<2 ? .5 : 0),long:2.6,turn });
    }
    list.push({ x:v.x+v.dx*2,z:v.z+v.dz*2,r:1.05,long:1.25,turn:rand() });
  }
  return list;
}
