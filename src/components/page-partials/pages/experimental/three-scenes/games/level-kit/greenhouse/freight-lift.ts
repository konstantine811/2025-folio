import type { Vec3 } from "../level.types";
import { type Batch, randomSequence } from "./geometry";

const rail="#e8a742", beam="#544e43", iron="#292825", edge="#827764";

// Top of the moving collider is the walking surface. Leave the grating open
// between the girders and the middle of the entrance clear for the camera.
export function freightDeck(m:Batch,w:number,top:number,d:number) {
  const a=w/2-.1,b=d/2-.1, random=randomSequence(937);
  const rust=["#8c4a28","#69321c","#532c21","#362721","#995a34"];
  const oxide=()=>rust[Math.floor(random()*rust.length)];
  for (let i=0;i<=Math.ceil(w/.079);i++)
    m.box(random()<.32 ? oxide() : beam,-a+2*a*i/Math.ceil(w/.079),top-.028,0,.017,.036,b*2);
  for (let i=0;i<=Math.ceil(d/.079);i++)
    m.box(random()<.2 ? oxide() : edge,0,top-.024,-b+2*b*i/Math.ceil(d/.079),a*2,.022,.015);
  for(let i=-2;i<=2;i++) {
    m.box(i ? beam : edge,a*i/2,top-.071,0,.136,.15,d);
    m.box(i ? beam : edge,0,top-.072,b*i/2,w,.15,.136);
    for(let j=-2;j<=2;j++) {
      m.box(edge,a*i/2,top+.007,b*j/2,.189,.015,.189);
      for(const s of [-1,1]) m.box(oxide(),a*i/2+s*.069,top+.016,b*j/2+.056*s,.029,.008,.028);
      m.tube(iron,[a*i/2,top+.014,b*j/2],[a*i/2,top+.027,b*j/2],.032);
    }
  }
  for (const s of [-1,1]) {
    m.box(iron,s*a,top-.22,0,.14,.34,d);
    m.box(beam,0,top-.22,s*b,w,.34,.14);
    m.box(edge,0,top-.36,s*b,w,.053,.19);
    m.box(edge,0,top-.058,0,2*Math.hypot(a,b),.109,.125,s*Math.atan2(b,a));
    for(const level of [.13,.58,1.08]) {
      m.tube(rail,[-a,top+level,s*b],[a,top+level,s*b],level===1.08 ? .042 : .027);
      if(s===1) m.tube(rail,[a,top+level,-b],[a,top+level,b],level===1.08 ? .042 : .027);
    }
    for (let i=-2;i<=2;i++) {
      m.box(iron,a*i/2,top+.066,s*b,.145,.14,.133);
      for(const level of [.16,.58,1.04]) {
        m.tube(oxide(),[a*i/2,top+level-.049,s*b],[a*i/2,top+level+.039,s*b],.05);
        if(s===1) m.tube(oxide(),[a,top+level-.049,b*i/2],[a,top+level+.039,b*i/2],.05);
      }
      m.tube(rail,[a*i/2,top,s*b],[a*i/2,top+1.08,s*b],.036);
      if(s===1) m.tube(rail,[a,top,b*i/2],[a,top+1.08,b*i/2],.036);
    }
    for(const end of [-1,1]) {
      const x=end*a,z=s*b;
      m.box(iron,x,top+.34,z,.2,.68,.19);
      m.box(edge,x,top+.69,z,.24,.06,.24);
      for(const y of [.18,.55]) {
        m.box(oxide(),x,top+y,z,.217,.104,.21);
        m.tube(edge,[x,top+y,z],[x,top+y,z-s*.122],.033);
      }
      // Alternating links turn through a quarter turn.
      for(let i=0;i<19;i++) {
        const y=top+.75+i*.147, dx=i%2 ? .045 : 0, dz=i%2 ? 0 : .045;
        for(const k of [-1,1]) {
          m.tube(beam,[x+k*dx,y-.071,z+k*dz],[x+k*dx,y+.071,z+k*dz],.018);
          m.tube(edge,[x+k*dx,y+k*.071,z+k*dz],[x,y+k*.104,z],.018);
          m.tube(beam,[x,y+k*.104,z],[x-k*dx,y+k*.071,z-k*dz],.018);
        }
      }
    }
    m.box(iron,0,top+3.54,s*b,w,.18,.13);
    m.box(edge,0,top+3.45,s*b,w,.035,.195);
  }
  // Armoured lamp carrier over the rear handrail. Keep the well overhead open.
  m.box(iron,a-.23,top+3.57,0,.28,.14,d);
  m.box(beam,a-.23,top+3.49,0,.33,.07,2.42);
  for(let i=-5;i<=5;i++) m.box(iron,a-.23,top+3.417,i*.21,.22,.019,.018);
  // Worn diagonals on the sill, and a rusted kick plate under each side rail.
  m.box(iron,-a,top+.009,0,.226,.018,b*2);
  for(let i=-b+.31;i<b-.15;i+=.34)
    m.face(random()<.2 ? "#a27131" : rail,[-a-.11,top+.02,i],[-a-.11,top+.02,i+.15],
      [-a+.11,top+.02,i],[-a+.11,top+.02,i-.15]);
  for(const s of [-1,1]) {
    m.box("#7b4b28",0,top+.079,s*b,w,.159,.057);
    for(let i=-a+.23;i<a;i+=.48) m.tube(edge,[i,top+.094,s*b],[i,top+.094,s*(b-.044)],.022);
    for(let i=0;i<35;i++) {
      const x=(random()-.5)*(2*a-.3),level=top+[.58,1.08][i%2];
      m.tube(oxide(),[x,level,s*b],[x+random()*.125,level,s*b],i%2 ? .043 : .028);
    }
  }
}

export function lowerStation(m:Batch,glow:Batch,cx:number,floor:number,cz:number) {
  const rand=randomSequence(194);
  const concrete=["#827b6b","#6b645b","#958a75","#625d52"];
  const at=(x:number,y:number,z:number):Vec3=>[cx+x,floor+y,cz+z];
  const block=(color:string,x:number,y:number,z:number,w:number,h:number,d:number)=>
    m.box(color,cx+x,floor+y,cz+z,w,h,d);
  block("#131516",0,-2.9,0,7.2,.3,7.2);
  // Side guide rails, pulley carriers and paired utility lights.
  for(const s of [-1,1]) {
    for(const x of [-2.88,2.88]) {
      block(iron,x,3,s*3.38,.26,11.9,.26);
      block(edge,x,3,s*3.22,.36,11.9,.06);
      m.tube(iron,at(x,6.45,s*3.36),at(x,6.45,s*3.06),.32);
      m.tube(edge,at(x,6.45,s*3.06),at(x,6.45,s*3.01),.13);
      m.tube(beam,at(x,.7,s*3.09),at(x,6.45,s*3.09),.032);
    }
    for(let i=0;i<6;i++) {
      block(i===0 ? "#546e62" : concrete[i%4],0,i*1.48+.72,s*3.55,7.16,1.46,.23);
      block(beam,0,i*1.48,s*3.37,6.8,.08,.15);
    }
    block("#b38442",0,1.39,s*3.42,6.8,.097,.04);
    for(const x of [-2.44,2.44]) {
      for(const dx of [0,.104,.18]) m.tube(dx ? beam : iron,at(x+dx,-.1,s*3.295),at(x+dx,8.8,s*3.295),dx ? .029 : .071);
      block("#404439",x+.09,1.94,s*3.25,.47,.62,.16);
      block("#303431",x+.09,1.94,s*3.15,.39,.53,.071);
      for(let i=0;i<5;i++) {
        block("#7e6d53",x+.09,1.81+i*.057,s*3.103,.24,.019,.038);
        block(edge,x+.076,.89+i*1.66,s*3.224,.348,.082,.063);
      }
    }
    for(const y of [2.48,2.56,4.9]) m.tube(iron,at(-2.5,y,s*3.36),at(2.65,y,s*3.36),.026);
    for(let i=-5;i<=5;i++) block(iron,i*.146,2.73,s*3.08,.018,.17,.046);
    block(iron,0,2.73,s*3.27,1.75,.24,.26);
    glow.box("#fff2d5",...at(0,2.73,s*3.125),1.56,.105,.06);
    block(iron,s*2.9,6.45,0,.18,.52,6.7);
    for(const y of [6.18,6.72]) block(edge,s*2.9,y,0,.34,.07,6.72);
  }
  // Arched service gallery behind the fixed rear rail. The shaft is still
  // closed to the player and the original cabin collision stays in place.
  const arch=(x:number,r:number,a:number)=>at(x,1.74+r*Math.sin(a),r*Math.cos(a));
  for(let bay=0;bay<6;bay++) {
    const x=3.5+bay*3.1;
    const shade=bay===0 ? "#8c8171" : "#49463e";
    const lining=["#383630","#2c2a25","#22211f","#1b1b19","#171715","#101010"][bay];
    block(beam,x+1.55,-.09,0,3.1,.18,4.6);
    for(const s of [-1,1]) {
      (bay ? glow : m).box(bay ? "#38352f" : shade,...at(x+.15,.87,s*1.95),.42,1.74,.42);
      block("#433f39",x+1.55,.87,s*2.18,3.1,1.74,.14);
      glow.box("#ffedc6",...at(x+.55,1.69,s*1.68),.55,.135,.092);
      glow.box("#eee3c6",...at(x+.55,.34,s*1.68),.45,.058,.09);
      glow.box(lining,...at(x+1.55,.8,s*2.09),3.08,1.6,.034);
    }
    glow.box(lining,...at(x+1.55,.01,0),3.08,.012,4.14);
    for(let i=0;i<17;i++) {
      const a=i*Math.PI/17,b=(i+1)*Math.PI/17;
      const stone=bay ? shade : concrete[Math.floor(rand()*4)];
      const ring=bay ? glow : m;
      ring.face(bay ? "#413f37" : stone,arch(x,1.74,a),arch(x,2.17,a),arch(x,2.17,b),arch(x,1.74,b));
      ring.face(bay ? lining : shade,arch(x,1.74,a),arch(x,1.74,b),arch(x+.38,1.74,b),arch(x+.38,1.74,a));
      glow.face(lining,arch(x+.04,2.16,a),arch(x+.04,2.16,b),arch(x+3.1,2.16,b),arch(x+3.1,2.16,a));
      if(!bay) m.face("#6a6359",arch(x+.02,2.16,a),at(x+.02,4,2.16*Math.cos(a)),
        at(x+.02,4,2.16*Math.cos(b)),arch(x+.02,2.16,b));
    }
  }
  block("#101010",22.2,2,0,.3,4.6,5);
  for(const s of [-1,1]) block("#736c5e",3.75,2,s*2.85,.46,4,1.39);
  block("#716859",3.76,5.9,0,.5,4.4,7.25);
  for(const s of [-1,1]) {
    for(const z of [2.51,2.77,2.93]) {
      m.tube(iron,at(3.32,0,s*z),at(3.32,8.1,s*z),z===2.51 ? .103 : .05);
      for(let i=0;i<5;i++) m.tube(beam,at(3.32,i*1.61+.54,s*z),at(3.32,i*1.61+.665,s*z),z===2.51 ? .147 : .079);
    }
    block("#48554c",3.45,.71,s*2.85,.13,1.41,1.41);
    block("#987040",3.44,1.39,s*2.85,.13,.083,1.41);
  }
  for(const y of [4.18,4.27]) m.tube(iron,at(3.37,y,-3.22),at(3.37,y,3.22),.036);
  block(iron,3.35,4.27,0,.27,.24,2.35);
  glow.box("#ffeed1",...at(3.2,4.24,0),.07,.115,2.1);
}
