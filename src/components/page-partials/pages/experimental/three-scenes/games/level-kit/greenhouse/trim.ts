import type { LevelObject, Vec3 } from "../level.types";
import { Batch, randomSequence } from "./geometry";
import { FLATBED, TAIL } from "./deck";
import { JAMB, TUNNEL } from "./crawlway";

const graphite = "#172d34", metal = "#36535a", ice = "#dce9d1", brass = "#db9650";
const cyan = "#00a4ca", mint = "#49e1af", orange = "#ff982a";
const half = Math.PI/2;
/** A sign with an empty label and `lit` is a glowing window. */
export type Sign = [label: string, position: Vec3, width: number, yaw: number, color: string, lit?: boolean];

function plant(m: Batch, z: number, size: number, seed: number) {
  const random = randomSequence(seed);
  m.tube("#406236",[0,.7,z],[0,.7+size,z],.19,.09);
  for (let j=0; j<18; j++) {
    const angle = j*2.4+seed, k = j/18, r = 1.25+random()*.75;
    const dx = r*Math.cos(angle), dz = r*Math.sin(angle);
    const y = .8 + k*size, dy = .5+1.1*k;
    const length = Math.hypot(r,dy);
    const color = ["#226052","#598e42","#32906a","#38673a","#93b550"][j%5];
    m.oval(color,[dx*.46,y+dy*.5,z+dz*.46],[.39,length*.60,.30],[dx,dy,dz]);
    m.tube("#a1bc58",[0,y+.13,z],[dx*.86,y+dy+.05,z+dz*.86],.024);
  }
  for (let j=0; j<9; j++) {
    const a = j*2.4, x = .33*Math.cos(a), d = .33*Math.sin(a);
    m.oval(j%2 ? "#db542a" : "#ffb036",[x,1.37+size+j*.066,z+d],[.22,.76,.25],[x,.45,d]);
  }
}

const i2 = (x: number) => Math.round(x/2)%2 === 0;

export function track(m: Batch, x: number, y: number, z: number, length: number) {
  for (let i=0; i<length; i+=1.25) m.box("#56473a",x+i+.38,y+.017,z,.24,.035,2.36);
  for (const side of [-.78,.78]) {
    m.box(graphite,x+length/2,y+.044,z+side,length,.085,.16);
    m.box("#b5c6bf",x+length/2,y+.091,z+side,length,.025,.119);
  }
}

export function trim(o: LevelObject, editor = false) {
  const m = new Batch(), signs: Sign[] = [];
  const [w,h,d] = o.scale, top = h/2;
  const sign = (label: string,x: number,y: number,z: number,width: number,yaw = 0,color = mint) => {
    m.box(graphite,x-.05*Math.sin(yaw),y,z-.05*Math.cos(yaw),width,width*.19,.09,yaw);
    signs.push([label,[x,y,z],width,yaw,color]);
  };
  const lamp = (x: number,y: number,z: number,width: number,yaw: number) => {
    m.box(graphite,x-.06*Math.sin(yaw),y,z-.06*Math.cos(yaw),width+.3,width*.19+.3,.1,yaw);
    signs.push(["",[x,y,z],width,yaw,"#ffd98a",true]);
  };
  const edges = (color: string) => {
    for (const sx of [-1,1]) for (const sz of [-1,1]) m.box(color,sx*(w/2-.03),0,sz*(d/2-.03),.1,h+.02,.1);
    for (const y of [-1,1]) for (const s of [-1,1]) {
      m.box(color,0,y*(h/2-.03),s*(d/2-.03),w+.02,.1,.1);
      m.box(color,s*(w/2-.03),y*(h/2-.03),0,.1,.1,d+.02);
    }
  };
  const line = (x: number,z: number,length: number,across: boolean,color: string) => {
    m.box(color,x,top+.009,z,across ? length : .26,.018,across ? .26 : length);
  };
  const arrow = (x: number,z: number,yaw: number,color: string) => {
    for (const side of [-1,1]) {
      const dx = .36*side;
      m.box(color,x+dx*Math.cos(yaw),top+.025,z-dx*Math.sin(yaw),1.12,.024,.21,yaw-side*.7);
    }
  };
  const arch = (label: string,x: number,z: number,yaw: number,color: string) => {
    for (const side of [-2.16,2.16]) {
      const a = x+Math.cos(yaw)*side, b = z-Math.sin(yaw)*side;
      m.box(graphite,a,top+2.4,b,.32,4.8,.7,yaw);
      m.box(color,a,top+1,b,.36,1.6,.72,yaw);
    }
    m.box(graphite,x,top+4.38,z,4.8,.88,.74,yaw);
    sign(label,x+.38*Math.sin(yaw),top+4.38,z+.38*Math.cos(yaw),4.6,yaw,color);
  };

  // Two-metre plate joints follow the drawing grid without changing editor snapping.
  if (o.greenhouse && ["lookout","walk","depot","gallery","service","shortcut","exit"].includes(o.greenhouse)) {
    for (let x=2; x<w; x+=2) m.box(metal,x-w/2,top+.001,0,.014,.002,d);
    for (let z=2; z<d; z+=2) m.box(metal,0,top+.002,z-d/2,w,.003,.014);
  }
  switch (o.greenhouse) {
    case "lookout":
      line(1,-1,10,false,mint);
      for (const z of [1,-2,-5]) arrow(1,z,0,ice);
      arch("09   /   ТЕПЛИЦЯ",1,-5.85,0,mint);
      for (const x of [-5.5,5.5]) {
        m.tube(graphite,[x,top,-4],[x,top+3.7,-4],.11);
        m.tube(brass,[x,top+3.5,-4],[x,top+4.3,-4],.16);
        m.tube(ice,[x,top+3.64,-4],[x,top+4.2,-4],.17);
      }
      break;
    case "walk":
      line(0,0,12,true,mint); line(-4,1,2,false,mint);
      for (const x of [-2,1,4]) arrow(x,0,-half,ice);
      arch("02   /   ДЕПО",5.98,0,-half,mint);
      break;
    case "depot":
      track(m,-2,top,-3,14);
      line(-7,1,10,true,cyan); line(-2,-4,10,false,cyan);
      arrow(-2,-6,0,ice); arrow(-6,1,-half,ice);
      for(let i=0;i<9;i++) m.box(orange,-1+i*1.12,top+.013,1+i*.83,.72,.02,.21,.64);
      arch("03   /   ГАЛЕРЕЯ",-2,-8.75,0,cyan);
      arch("04   /   ОБХІД",8,8.75,Math.PI,orange);
      arch("05   /   НАСОСНА",11.75,-3,-half,mint);
      sign("09   О Б Р І Й",-8,2.65,-8.467,6,0,brass);
      break;
    case "gallery":
      line(0,0,40,true,cyan);
      line(-20,2,4,false,cyan); line(20,2,4,false,cyan);
      for (let x=-17; x<20; x+=5) arrow(x,0,-half,ice);
      arrow(20,2,Math.PI,ice);
      sign("05   НАСОСНА   →",-20,2.1,-3.87,5.8,0,cyan);
      sign("↓   НАСОСНА",23.8,2.1,0,4.7,-half,cyan);
      for(const x of [-22,-18]) m.box(metal,x,1.22,-3.94,.09,2,.09);
      for(const z of [-1.6,1.6]) m.box(metal,23.89,1.22,z,.09,2,.09);
      break;
    case "slope": {
      const t = Math.atan2(h,d);
      // parallel to the slope, with short cross strips at each two-metre interval
      m.stripe(cyan,t,Math.hypot(h,d));
      for (let j=1; j<d/2; j++) {
        const z = d/2-j*2;
        for(const x of [-2.25,2.25]) m.box(ice,x,-z*Math.tan(t)+.01,z,2.65,.022,.09);
      }
      if (d < 15) {
        arch("05   /   НАСОСНА",0,d/2+.25,Math.PI,cyan);
        sign("03   /   ГАЛЕРЕЯ",0,top+4.38,d/2+.63,4.6,0,cyan);
      }
      break;
    }
    case "service":
      for (let x=-20; x<20; x+=2) m.box(orange,x+.6,top+.01,0,1.3,.02,.26);
      for (let x=-17; x<20; x+=5) arrow(x,0,-half,ice);
      for (const x of [-20,20]) line(x,-2,4,false,orange);
      arch("05   /   НАСОСНА",20,-9.75,0,orange);
      break;
    case "shortcut":
      track(m,-9,top,0,18);
      for (const x of [-8,-6,-4,-2,0,2,4,6,8]) m.box(mint,x,top+.018,-1.47,.95,.023,.16);
      break;
    case "exit":
      track(m,-4,top,0,8);
      track(m,-12,top,0,8);
      track(m,-28,top,0,8);
      arch("06   /   ВИЇЗД",-4.25,0,-half,brass);
      break;
    case "lift":
      track(m,-4,top,0,8);
      for (let i=-7;i<=7;i++) for (const side of [-1,1]) {
        m.box(graphite,3.76*side,top+.012,i*.5,.35,.022,.2,.5);
        m.box(graphite,i*.5,top+.012,3.76*side,.35,.022,.2,.5);
      }
      break;
    case "wall": {
      const horizontal = w>d, width = Math.max(w,d), yaw = horizontal ? 0 : half;
      const panel = (x:number,y:number,ww:number,hh:number,dd:number,c:string) =>
        m.box(c,horizontal?x:0,y,horizontal?0:x,ww,hh,dd,yaw);
      const count = Math.ceil(width/3.5);
      for(let j=0;j<count;j++) {
        const x = -width/2+(j+.5)*width/count;
        panel(x,.04,width/count-.09,3.18,.55,"#688484");
        panel(x,-1.20,width/count-.10,.19,.57,brass);
        panel(x,1.07,width/count-.34,.55,.59,metal);
        panel(x,1.06,width/count-.47,.36,.60,"#83bab2");
      }
      panel(0,1.9,width,.2,.68,graphite);
      panel(0,-1.82,width,.30,.67,graphite);
      break;
    }
    case "fence": {
      const n = Math.ceil(w/2.65);
      for (let j=0;j<=n;j++) m.box(metal,w*(j/n-.5),.56,0,.09,1.12,.105);
      m.box(brass,0,1.12,0,w+.05,.09,.12);
      for (const y of [.37,.74]) m.box(metal,0,y,0,w,.046,.045);
      break;
    }
    case "garden":
      for (const s of [-1,1]) m.box(brass,s*2.43,.69,0,.14,.19,10);
      for (const z of [-3.15,0,3.15]) {
        m.tube("#182e2a",[0,.6,z],[0,.87,z],1.46);
        m.tube("#5b8043",[0,.87,z],[0,.94,z],1.28);
        plant(m,z,2.8+Math.sin(o.position[0]*3+z),Math.round(o.position[0]*100+z*100));
      }
      break;
    case "pipes":
      for (const z of [-.4,0,.4]) {
        m.tube(brass,[-w*.5,top,z],[w*.5,top,z],.18);
        for (const x of [-w*.42,0,w*.42]) m.tube(graphite,[x-.09,top,z],[x+.09,top,z],.22);
      }
      break;
    case "mira":
      m.tube(graphite,[0,top,0],[0,top+.12,0],.75);
      m.tube(mint,[0,top+.12,0],[0,top+.18,0],.67);
      // The depot's projection of Mira, with a translucent-looking scan pattern.
      for(let i=0;i<30;i++) {
        const y = top+.21+i*.053;
        const r = i<11 ? .22-i*.006 : i<21 ? .15+(i-11)*.015 : i<23 ? .30 : i<25 ? .087 : .145;
        m.tube(i%4 ? "#53d7bf" : "#b6ffe4",[0,y,0],[0,y+.046,0],r);
      }
      m.oval("#b2f3d2",[0,top+1.8,0],[.165,.18,.155]);
      m.box(graphite,0,top+1.81,.142,.19,.043,.029);
      sign("МІРА",0,top+2.45,0,1.95,0,mint);
      break;
    case "switch":
      m.box(graphite,0,.05,1.52,3.65,1.85,.16);
      for (const x of [-1.2,-.4,.4,1.2]) {
        m.box(metal,x,.06,1.61,.68,1.6,.09);
        m.box(mint,x,.59,1.67,.48,.22,.08);
        m.box(graphite,x,-.15,1.68,.21,.81,.1);
        m.box(brass,x,-.1,1.75,.39,.21,.21);
      }
      sign("ЩИТ   /   ЛІФТ",0,top+.5,1.3,4.25,0,cyan);
      sign("ЩИТ",2.03,.35,0,2.42,half,cyan);
      break;
    case "pump":
      for (const x of [-1.45,0,1.45]) {
        m.tube("#377f83",[x,top,0],[x,top+1.51,0],.65);
        for (const y of [top+.1,top+1.34]) m.tube(brass,[x,y,0],[x,y+.13,0],.71);
        m.tube(graphite,[x,top+1.5,0],[x,top+2.05,0],.28);
      }
      m.tube(metal,[-2,top+2.05,0],[2,top+2.05,0],.33);
      m.box(graphite,0,top+.36,1.23,2,.75,.37);
      sign("ПУСК",0,top+.39,1.43,1.88,0,mint);
      sign("НАСОС",0,top+2.84,0,4.15,0,mint);
      sign("НАСОС",-2.25,top+1,0,2.75,-half,mint);
      break;
    case "release":
      m.box(brass,0,top,0,.93,.15,.87);
      m.box(mint,0,.36,.42,.49,.25,.09);
      sign("ВОРОТА",0,top+.5,0,2.15,half);
      sign("ВОРОТА",0,top+.5,0,2.15);
      break;
    case "module":
      for (const x of [-1.8,1.8]) m.box(graphite,x,0,0,.23,h+.13,d+.12);
      for (const z of [-1.76,1.76]) m.box(metal,0,0,z,w+.1,h+.08,.22);
      for (const s of [-1,1]) {
        sign("МОДУЛЬ   09",0,0,2.04*s,2.93,s===1?0:Math.PI,brass);
        sign("09",s*2.06,0,0,2,s*half,brass);
      }
      break;
    case "gate":
    case "shutter":
      for (let i=0;i<10;i++) m.box(i%2 ? metal : graphite,0,-1.82+.4*i,0,.5,.35,3.91);
      for (const z of [-1.86,1.86]) m.box(brass,0,0,z,.55,4,.21);
      for (const s of [-1,1]) sign(o.greenhouse === "gate" ? "ШЛЮЗ   09" : "ВИЇЗД",s*.27,.05,0,3.12,s*half,orange);
      break;
    case "cell":
      if (w > 4) {
        line(0,0,w-2,true,brass);
        arrow(w/2-2.2,0,-half,ice);
        sign("Б-1   /   ВИХІД   →",0,top+3.6,-d/2+.34,4.6,0,orange);
        lamp(-w/2+.36,top+2.6,0,3.2,half);
      }
      break;
    case "vault":
      for (let x=-w/2+3; x<w/2; x+=6) m.box(i2(x) ? orange : graphite,x,top+.012,0,3,.02,.3);
      for (const z of [-5,5]) line(0,z,w-4,true,metal);
      // What the last shift left behind on its way to the lift.
      for (const [x,z,len,yaw] of [[-12,3,7,.3],[-2,-6,5,1.1],[8,1.5,9,-.2],[15,-3,4,.8],[17,5,3,1.4]]) {
        m.box("#3d1f1c",x,top+.008,z,len,.012,.8,yaw);
      }
      sign("ЛІФТ   →   ПОВЕРХНЯ",w/2-.4,top+3.4,-6.6,6.4,-half,mint);
      sign("ЗАЛА   Б-2",-w/2+.1,top+5.2,0,5,half,orange);
      break;
    case "pillar":
      for (const y of [-h/2+.5,0,h/2-.5]) m.box(y ? graphite : orange,0,y,0,w+.08,y ? .5 : .16,d+.08);
      for (const s of [-1,1]) lamp(s*(w/2+.07),-h/2+2.6,0,1.2,s*half);
      break;
    case "hatch":
      for (let i=0;i<10;i++) m.box(i%2 ? metal : graphite,0,-1.82+.4*i,0,w+.06,.35,d-.1);
      for (const z of [-d/2+.1,d/2-.1]) m.box(brass,0,0,z,w+.12,h,.2);
      for (const s of [-1,1]) sign("ШЛЮЗ   Б-1",s*(w/2+.06),.4,0,2.5,s*half,orange);
      break;
    case "hoist":
      // The hall is on -X and the open aisle is on -Z.
      m.box(brass,0,top,0,w+.08,.1,d+.08);
      m.box(graphite,0,-top+.08,0,w+.06,.16,d+.06);
      m.box(metal,0,top+.22,0,.15,.45,.16);
      sign("↑  ЛІФТ",-.09,top+.53,0,1.22,-half);
      sign("ПІДЙОМ",0,.32,-d/2-.1,w*.88,Math.PI);
      for (const x of [-.22,0,.22]) m.box(x ? metal : brass,x,.1,-d/2-.04,.15,.12,.08);
      for (let i=0;i<4;i++) m.box(graphite,-w/2-.01,-.36+i*.09,0,.035,.04,d*.68);
      break;
    case "cage":
      for (let i=-5;i<=5;i++) for (const side of [-1,1]) {
        m.box(graphite,(w/2-.24)*side,top+.012,i*.5,.35,.022,.2,.5);
        m.box(graphite,i*.5,top+.012,(d/2-.24)*side,.35,.022,.2,.5);
      }
      // An open frame: the pilot looks out between the posts all the way up.
      for (const sx of [-1,1]) for (const sz of [-1,1]) m.box(graphite,sx*(w/2-.1),top+1.75,sz*(d/2-.1),.2,3.5,.2);
      for (const s of [-1,1]) {
        m.box(brass,0,top+3.5,s*(d/2-.1),w,.18,.2);
        m.box(brass,s*(w/2-.1),top+3.5,0,.2,.18,d);
        m.box(metal,0,top+1.05,s*(d/2-.1),w,.08,.1);
        // Leave the exit through the centre open when the lookout rail drops.
        m.box(metal,w/2-.1,top+1.05,s*d*.375,.1,.08,d/4);
        m.box(metal,w/2-.1,top+.53,s*d*.25,.1,1.06,.1);
      }
      break;
    case "vent": {
      // Keep the throat open. The staggered ribs, lintel and broken ends
      // of the old grille hide the approach from the sides of the room.
      const back = d/2, lip = back+TUNNEL, mid = (back+lip)/2;
      m.box(graphite,0,top+.14,mid,w,.28,TUNNEL);
      m.box("#171e20",0,-top+.014,mid,w,.028,TUNNEL);
      for (const s of [-1,1]) {
        const x = s*(w-JAMB)/2;
        m.box(graphite,x,0,mid,JAMB,h,TUNNEL);
        m.box(metal,x,0,lip,JAMB+.08,h,.22);
        m.box(brass,x,-top+.25,lip,JAMB+.1,.5,.26);
        m.box(graphite,x,.18,lip+.12,.105,h*.48,.045);
        for (const y of [-top+.12,-top+.38,.18-h*.19,.18+h*.19,top+.14]) {
          m.tube("#8c9c98",[x,y,lip+.1],[x,y,lip+.165],.033);
        }
        for (let i=0;i<3;i++) {
          const z = lip-.36-i*.52;
          m.box(metal,x,0,z,JAMB+.12,h,.1);
          m.box("#604328",x+s*.17,0,z,.06,h,.12);
        }
        m.tube(metal,[x-s*.16,top,lip],[x-s*.26,top-.38,lip+.21],.043);
        m.tube(metal,[x-s*.13,-top,lip],[x-s*.22,-top+.22,lip+.18],.044);
        for (let i=0; i<3; i++) {
          m.box("#351416",s*(.28+.07*i),-top+.004,lip+.69,.028,.007,1.58-i*.2,s*(.14+.025*i));
        }
      }
      for (let i=1; i<8; i++) m.box("#344040",0,-top+.031,back+.2*i,w-2*JAMB,.018,.056);
      m.box(orange,0,top+.14,lip,w+.16,.32,.24);
      for (let i=-2;i<=2;i++) m.box(graphite,i*w/6,top+.14,lip+.124,.18,.31,.018);
      lamp(0,top+.14,lip+.21,.88,0);
      break;
    }
    case "yard": {
      const random = randomSequence(904);
      // Expansion joints and weeds in the cracks of the platform.
      for (let z=-13;z<d/2;z+=5) m.box("#626c61",0,top+.003,z,w,.006,.038);
      for (let x=-28;x<w/2;x+=6) m.box("#626c61",x,top+.003,5,.038,.006,44);
      for (let i=0;i<140;i++) {
        const x = -29 + random()*57, z = random() > .6 ? -24 - random()*3 : -12 + random()*6;
        m.oval(i%3 ? "#627346" : "#445e39", [x,top,z], [.15+random()*.7,random()*.35,.18+random()*.37]);
      }
      for (let i=0;i<9;i++) {
        m.box(ice,14.8,top+.016,-13.6+i*1.6,.26,.02,.89);
        m.box(ice,17.6,top+.016,-13.6+i*1.6,.26,.02,.89);
      }
      // Local axes: +x along the line, +z to the south. The line crosses 18 m north of centre.
      track(m,-w/2,top,-18,w);
      for (let x=-w/2+1; x<w/2; x+=2) m.box(i2(x) ? "#d9c45a" : graphite,x,top+.012,-15.1,1,.02,.3);
      line(3,-15.6,50,true,ice);
      // The lock's cable runs south along the wall, then west into the dispatch office.
      const cable: Vec3[] = [[28.4,top+.05,-12.8],[28.4,top+.05,19],[13.3,top+.05,19],[13.3,top+2.2,19]];
      for (let i=1; i<cable.length; i++) m.tube(orange,cable[i-1],cable[i],.07);
      for (let z=-10; z<19; z+=4) m.box(graphite,28.4,top+.04,z,.3,.08,.3);
      for (let x=16; x<28; x+=4) m.box(graphite,x,top+.04,19,.3,.08,.3);
      // A mast by the platform points at the hall.
      m.tube(graphite,[14.5,top,-11],[14.5,top+5.2,-11],.14);
      sign("↑   ДИСПЕТЧЕРСЬКА",14.5,top+4.6,-11.2,5.4,Math.PI,brass);
      m.tube(graphite,[-27,top,-12],[-27,top+5.2,-12],.14);
      sign("07   /   СТАНЦІЯ",-27.2,top+4.6,-12,5.4,-half,mint);
      break;
    }
    case "hall": {
      const random = randomSequence(178);
      // Torn sheet metal leaves shafts of daylight. Leave the editor plan unobstructed.
      if (!editor) {
        for (let i=0;i<16;i++) for (let j=0;j<4;j++) {
          if (random() < .4 || (i>10 && j<2)) continue;
          const x = i*2 - 15, z = j*7 - 10.5;
          m.box(i%3 ? "#435657" : "#67564a",x,top+4.69,z,1.99,.14,6.96);
          for (const offset of [-.9,-.3,.3,.9]) m.box(metal,x+offset,top+4.6,z,.08,.14,6.95);
        }
      }
      // Vines spill over the old loading bay and the broken roof line.
      for (let i=0;i<36;i++) {
        const north = i%2 === 0, x = north ? random()*22 - 10 : 16, z = north ? -14 : random()*16-4;
        const drop = random()*2+.7, color = i%3 ? "#3e603a" : "#738341";
        m.tube(color,[x,top+4.4,z],[x+.43,top+4.3-drop,z-.4],.06,.02);
        m.oval(color,[x,top+4,z],[1.4,.44+random()*.56,.94]);
        m.oval(color,[x+.39,top+4-drop*.68,z-.4],[.36,drop*.4,.43]);
      }
      for (let x=-12; x<=12; x+=6) {
        m.box(graphite,x,top+4.4,0,.3,.34,d);
        for (const z of [-9,0,9]) m.tube(metal,[x,top+4.4,z],[x,top+5.4,z+3],.05);
      }
      for (const z of [-13.7,13.7]) m.box(graphite,0,top+4.4,z,w,.34,.3);
      for (const x of [-12,-6,0,6,12]) {
        m.box(graphite,x,top+4.11,0,.52,.24,3.4);
        m.box(x%12 ? "#ffdf99" : "#7e867a",x,top+3.96,0,.38,.07,3.25);
      }
      for (const [x,z,len,yaw] of [[-4,7,6,.5],[1.5,9.5,5,.1],[-9,2,5,1.2],[4.5,10,2.4,1.5]]) {
        for (let i=0;i<25;i++) {
          const d = (random()-.5)*len, radius = .03 + random()*.25;
          m.oval("#4a2622",[x+d*Math.cos(yaw),top+.013,z-d*Math.sin(yaw)+random()*.55],[radius*1.6,.01,radius]);
        }
      }
      for (let i=0;i<26;i++) m.box("#c9c4a6",2+random()*9,top+.016,6+random()*6,.26,.018,.37,random()*3);
      sign("08   /   СКЛАД",16.34,top+3.3,-9.5,4.6,half,orange);
      sign("ЧОРНИЙ   ХІД",-14,top+3.3,-14.34,3.6,Math.PI,cyan);
      break;
    }
    case "office":
      for (const x of [-3,0,3]) {
        m.box(graphite,x,top+3.86,0,.14,.14,d);
        m.tube(graphite,[x,top+3.85,1],[x,top+3.3,1],.035);
        m.box(brass,x,top+3.23,1,1.6,.13,.33);
        m.box("#ffe1a2",x,top+3.13,1,1.48,.07,.29);
      }
      lamp(5.14,top+2.2,0,5,half);
      lamp(1,top+2.2,-5.66,5,Math.PI);
      sign("09   /   ДИСПЕТЧЕРСЬКА",-5.36,top+3.3,-.25,4.6,-half,brass);
      line(0,0,8,true,brass);
      break;
    case "rack":
      edges(graphite);
      for (const y of [-.65,0,.65]) m.box(brass,0,y,0,w+.06,.06,d+.02);
      for (let i=0; i<d-1; i+=1.6) for (const y of [-1,-.33,.33]) {
        if ((i*7+y*9|0)%3) m.box(i%3 ? "#8a6c48" : "#3f6e73",0,y*1+.42,i-d/2+.9,w+.1,.5,1.1);
      }
      break;
    case "crate":
      edges(graphite);
      m.box(brass,0,0,d/2+.01,w*.5,h*.3,.02);
      break;
    case "grate": {
      const n = Math.round(w/.4);
      for (let j=0;j<=n;j++) m.tube(graphite,[w*(j/n-.5),-.07,0],[w*(j/n-.5),3.8,0],.035);
      for (const y of [.9,2.3,3.8]) m.box(metal,0,y,0,w,.08,.1);
      break;
    }
    case "barrier":
      for (let i=-8; i<=8; i++) m.tube(i%2 ? graphite : metal,[0,-top,i*.42],[0,4.6,i*.42],.05);
      for (const y of [1.2,2.9,4.6]) m.box(graphite,0,y,0,.22,.2,d);
      for (let i=0;i<7;i++) m.box(i%2 ? orange : graphite,0,0,-3+i,.44,h+.02,1);
      for (const s of [-1,1]) sign("ПЕРЕГІН   9  →  10",s*.14,2.9,0,5.4,s*half,orange);
      break;
    case "lock":
      m.box(brass,0,top,0,.93,.15,.87);
      m.box(orange,-.44,.3,0,.09,.3,.3);
      m.tube(graphite,[-.5,.3,0],[-.62,.3,0],.06);
      m.box(graphite,0,top+.42,0,.12,.84,.12);
      sign("ЗАМОК",-.1,top+.87,0,2.15,-half,orange);
      break;
    case "key":
      m.tube(brass,[-.3,.1,0],[.1,.1,0],.035);
      m.tube("#ffd04a",[.18,.1,-.02],[.18,.1,.02],.12);
      for (const x of [-.26,-.18]) m.box(brass,x,.1,.05,.035,.03,.09);
      break;
    case "medkit":
      m.box("#f4f1e4",0,0,d/2+.01,.36,.1,.02);
      m.box("#f4f1e4",0,0,d/2+.01,.1,.36,.02);
      break;
    case "log":
      m.box(graphite,0,.2,-.33,1,.8,.06);
      signs.push(["ЖУРНАЛ   ЗМІНИ",[0,.2,-.37],.96,Math.PI,mint]);
      m.box(brass,0,-.35,-.4,1.1,.06,.3);
      break;
    case "cart":
      // The low, open fighting deck is continuous with the footplate.
      m.box(graphite,FLATBED.center,-.035,0,FLATBED.length,.19,FLATBED.width);
      for (let i=0; i<12; ++i) {
        const x = TAIL+.25+i*.5;
        m.box(i%2 ? "#4c6a72" : "#45636a",x,top-.035,0,.48,.07,FLATBED.width-.22);
        for (const s of [-1,1]) {
          m.box(i%2 ? brass : graphite,x,top+.01,s*1.62,.5,.02,.16);
          m.box(metal,x,top+.008,s*.86,.46,.016,.047);
        }
      }
      for (const s of [-1,1]) {
        const z = s*(FLATBED.width/2-.06);
        m.box(brass,FLATBED.center,.15,z,FLATBED.length,.16,.115);
        for (const x of [-8.6,-6,-3.4]) {
          m.box(graphite,x,.32,z,.12,.55,.14);
          m.box(brass,x,.61,z,.125,.07,.15);
        }
        m.box(metal,-6,.54,z,5.34,.09,.09);
        for (const x of [-8.15,-3.85]) {
          m.tube(graphite,[x,.04,z-.09],[x,.04,z+.09],.24);
          m.tube(brass,[x,.04,z-.1],[x,.04,z+.1],.125);
        }
        m.box("#ce5434",TAIL-.02,.13,z*.83,.08,.16,.33);
      }
      m.box(brass,TAIL+.055,.16,0,.11,.14,FLATBED.width);
      for (const z of [-1.32,1.32]) {
        m.box(brass,0,.18,z,5.94,.21,.13);
        for(const x of [-2.13,2.13]) {
          m.tube(graphite,[x,.12,z-.17],[x,.12,z+.17],.25);
          m.tube(brass,[x,.12,z-.18],[x,.12,z+.18],.13);
        }
        m.box(metal,-2.03,.64,z,1.78,1,.16);
        m.box(graphite,-2.03,1.16,z,1.81,.13,.23);
      }
      m.box(graphite,-1.23,.59,0,.20,.94,1.72);
      m.box(mint,-1.35,.88,0,.05,.23,1.3);
      sign("ДРЕЗИНА",-2.03,.72,1.415,1.76,0,brass);
      sign("ДРЕЗИНА",-2.03,.72,-1.415,1.76,Math.PI,brass);
      break;
  }
  return { geometry: m.build(), signs };
}
