import type { LevelObject, Vec3 } from "../level.types";
import { Batch, randomSequence } from "./geometry";

const graphite = "#172d34", metal = "#36535a", ice = "#dce9d1", brass = "#db9650";
const cyan = "#00a4ca", mint = "#49e1af", orange = "#ff982a";
const half = Math.PI/2;
export type Sign = [label: string, position: Vec3, width: number, yaw: number, color: string];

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

function track(m: Batch, x: number, y: number, z: number, length: number) {
  for (let i=0; i<length; i+=1.25) m.box("#56473a",x+i+.38,y+.017,z,.24,.035,2.36);
  for (const side of [-.78,.78]) {
    m.box(graphite,x+length/2,y+.044,z+side,length,.085,.16);
    m.box("#b5c6bf",x+length/2,y+.091,z+side,length,.025,.119);
  }
}

export function trim(o: LevelObject) {
  const m = new Batch(), signs: Sign[] = [];
  const [w,h,d] = o.scale, top = h/2;
  const sign = (label: string,x: number,y: number,z: number,width: number,yaw = 0,color = mint) => {
    m.box(graphite,x-.05*Math.sin(yaw),y,z-.05*Math.cos(yaw),width,width*.19,.09,yaw);
    signs.push([label,[x,y,z],width,yaw,color]);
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
    case "cart":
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
