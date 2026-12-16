// Offline printing for the existing 2K UV sheet. Coordinates below are in
// final texels. Supersample lettering, orbit lines and small registration marks.
import { createRequire } from "node:module";
import { drawInsignia } from "../src/components/page-partials/pages/experimental/three-scenes/demo-scenes/obrii/deck/insignia.ts";
import { ThemePalette } from "../src/config/theme-colors.config.ts";

const { createCanvas, Path2D } = createRequire(import.meta.url)("@napi-rs/canvas");
const ink = "#0c1013", white = "#f2f1e8", mist = "#acb7b8", grey = "#626d73";
const accent = ThemePalette.dark.primary;
const tau = Math.PI * 2;
const scale = 3;

function brushes(c) {
  const rect = (x,y,w,h,color) => { c.fillStyle = color; c.fillRect(x,y,w,h); };
  function text(value,x,y,height,color=white,align="left",mono=false,width=500) {
    c.font = 'bold ' + height + 'px ' + (mono ? '"Menlo", monospace' : '"DIN Condensed", "Arial Narrow", sans-serif');
    c.fillStyle = color;
    c.textBaseline = "middle";
    c.textAlign = align;
    c.fillText(value,x,y,width);
  }
  function stroke(color,width) {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
  }
  function path(d,color,width) {
    if (width) { c.lineWidth = width; c.strokeStyle = color; c.stroke(new Path2D(d)); }
    else { c.fillStyle = color; c.fill(new Path2D(d)); }
  }
  function orbit(x,y,r,h,angle,color,width=0,from=0,to=tau) {
    c.beginPath();
    c.ellipse(x,y,r,h,angle,from,to);
    if (width) stroke(color,width);
    else { c.fillStyle = color; c.fill(); }
  }
  function star(x,y,r=1.5,color=white) {
    const g = c.createRadialGradient(x,y,0,x,y,6*r);
    g.addColorStop(0,color); g.addColorStop(.25,color+"66"); g.addColorStop(1,color+"00");
    rect(x-6*r,y-6*r,12*r,12*r,g);
    orbit(x,y,r,r,0,white);
  }
  function cross(x,y,r,color) {
    rect(x-r,y-.42,r*2,.84,color);
    rect(x-.42,y-r,.84,r*2,color);
  }
  function gradient(y,h,a,b) {
    const g = c.createLinearGradient(0,y,0,y+h);
    g.addColorStop(0,a); g.addColorStop(1,b);
    return g;
  }
  function mark(x,y,w,color=white,glint=accent) {
    drawInsignia(c,x,y,w,color,glint,Path2D);
  }
  function ticks(x,y,n,step,color) {
    for (let i=0;i<=n;i++) rect(x+i*step,y,i%5 ? .7 : 1,i%5 ? 2 : 5,color);
  }
  return { c, rect, text, path, orbit, star, cross, gradient, mark, ticks, stroke };
}

// Paint the lit crescent and atmosphere with a projected sphere. The two
// hemispheres have different lighting, cloud streaks and viewing angles.
function planet(b, saturn, rand) {
  const { c, orbit, rect, star } = b;
  c.save();
  c.translate(64,84); c.rotate(saturn ? -.49 : .56);
  const r = saturn ? 37 : 48;
  const shade = saturn ? "#b7dbed" : "#ffc399";
  const g = c.createRadialGradient(0,0,r*.9,0,0,r*1.65);
  g.addColorStop(0,shade+"66"); g.addColorStop(.22,shade+"28"); g.addColorStop(1,shade+"00");
  rect(-85,-85,170,170,g);
  function rings(start) {
    for (let i=46;i<85;i+=.45) {
      const opacity = i > 69 && i < 72 ? .08 : i < 53 ? .19 : .28+.59*rand();
      orbit(0,0,i,i*.169,0,"rgba(230,236,231,"+opacity+")",.57,start,start+Math.PI);
    }
    orbit(0,0,89,15.2,0,white,.56,start,start+Math.PI);
  }
  if (saturn) rings(Math.PI);
  const n = 2*r*scale, surface = createCanvas(n,n), ctx = surface.getContext("2d");
  const frame = ctx.createImageData(n,n);
  for (let j=0;j<n;j++) for (let i=0;i<n;i++) {
    const x = (2*i+1)/n-1, y = (2*j+1)/n-1, d = x*x+y*y;
    if (d > 1) continue;
    const z = Math.sqrt(1-d);
    const l = saturn ? -.84*x-.42*y-.36*z : .69*x-.54*y-.66*z;
    const lat = Math.asin(y*.986+z*.166) + (saturn ? 0 : Math.sin(x*7+y*11+z*4)*.09);
    const cloud = .88+.06*Math.cos(lat*26)+.04*Math.sin(lat*92)+.035*Math.cos(lat*145+z*2);
    const diffuse = Math.pow(Math.max(l,0),.53)*cloud;
    const rim = Math.pow(1-z,6)*Math.max(.23,l+1.1);
    const t = diffuse + rim;
    const k = 4*(j*n+i), grain = (rand()-.5)*(9+20*diffuse);
    frame.data[k] = 10+grain+t*(saturn ? 203 : 267);
    frame.data[k+1] = 13+grain+t*(saturn ? 218 : 181)+rim*66;
    frame.data[k+2] = 18+grain+t*(saturn ? 226 : 122)+rim*90;
    frame.data[k+3] = 255;
  }
  ctx.putImageData(frame,0,0);
  c.drawImage(surface,-r,-r,2*r,2*r);
  if (saturn) {
    rings(0);
    star(-49,-13,1.8,shade);
  } else {
    orbit(0,0,66,15,-1.62,"#ffe6c89e",.7);
    orbit(0,0,55,55,0,"#eee7d566",.48);
    star(-11,55,2,shade);
  }
  c.restore();
}

function globe({ c, orbit, rect, star },x,y,r,tint) {
  c.save(); c.translate(x,y); c.rotate(-.36); c.scale(r/48,r/48);
  const g = c.createRadialGradient(-9,7,12,0,0,48);
  g.addColorStop(0,"#10181e"); g.addColorStop(.8,"#203640"); g.addColorStop(1,tint+"83");
  orbit(0,0,48,48,0,g);
  for (let i=1;i<=9;i++) {
    const angle = i*Math.PI/10;
    orbit(0,48*Math.cos(angle),48*Math.sin(angle),5*Math.sin(angle),0,tint+"87",.7);
    if (i<5) orbit(0,0,48*Math.sin(angle),48,0,tint+"8a",.7);
  }
  rect(-.4,-48,.8,96,tint);
  orbit(0,0,48,48,0,tint,1.2);
  orbit(0,0,81,20,.04,white,.92);
  orbit(0,0,60,23,-.96,tint,.72);
  star(67,13,2.4,tint); star(-49,31,2.3);
  c.restore();
}

// A topographic wireframe. Varying the profile produces depth at small sizes.
function terrain({ c, stroke },x,y,w,h,color) {
  c.save(); c.translate(x,y);
  for (let j=0;j<22;j++) {
    c.beginPath();
    for (let i=0;i<=100;i++) {
      const t = i/100;
      const k = .46+.24*Math.cos(8*t-j*.09)+.085*Math.sin(29*t+j*.05)+.04*Math.sin(53*t+j*.4);
      c.lineTo(w*t,h*(.22+j*.035-k*(.87-j*.037)));
    }
    c.lineTo(w,h+2); c.lineTo(0,h+2);
    c.fillStyle = ink; c.fill();
    stroke(color,j%4 ? .44 : 1.16);
  }
  c.restore();
}

function map({ c, path, star, rect },rand) {
  // The Dnipro and the linked ground stations on either bank.
  c.save(); c.translate(80,78); c.rotate(-.36);
  for (let j=0;j<195;j++) {
    const x = (rand()-.5)*144, y = (rand()-.5)*96;
    const fade = Math.max(0,1-Math.hypot(x,y)/80);
    for (let k=0;k<12;k++) {
      const u = x+rand()*22, v = y+rand()*14;
      if (Math.abs(u-8*Math.sin(v*.083))<5) continue;
      rect(u,v,rand()*2,.95,"rgba(248,220,169,"+rand()*fade+")");
    }
  }
  path("M8 -65Q14 -48 -3 -30T-2 -3Q8 8 5 17T20 41L35 66","#628caa",3);
  path("M-42 -8L-14 12L9 -11L42 -3M-14 12L44 27M-34 -34L9 -11M9 -11L26 -31",white,.74);
  for (const [x,y] of [[-42,-8],[-14,12],[9,-11],[42,-3],[44,27],[-34,-34],[26,-31]]) star(x,y,1.8,"#ffcda0");
  c.restore();
}

function poster(b,id,w,h,rand) {
  const { c, gradient, rect, text, mark, star, cross, ticks, orbit } = b;
  const [title,serial,legend] = [
    ["ВЕНЕРА","02","0.72 AU"], ["САТУРН","06","9.58 AU"], ["КИЇВ","UA","50°27' N"], ["ОРБІТА","03","408 KM"], ["СХІД","01","05  46 UTC"],
  ][id];
  rect(0,0,w,h,gradient(0,h,"#182127","#07090c"));
  c.save(); c.beginPath(); c.rect(0,0,w,h-46); c.clip();
  for (let i=0;i<240;i++) rect(rand()*w,rand()*h,rand()*1.05,.85,"#fff9df88");
  if (id < 2) planet(b,id === 1,rand);
  else if (id === 2) map(b,rand);
  else if (id === 3) globe(b,80,74,42,"#bde7ed");
  else {
    const sun = c.createRadialGradient(84,81,1,84,81,67);
    sun.addColorStop(0,"#fffef0"); sun.addColorStop(.22,"#f6b776"); sun.addColorStop(.62,"#823d2525"); sun.addColorStop(1,"#311b1200");
    rect(0,0,w,h,sun);
    orbit(84,81,31,31,0,"#e5b583",.6);
    rect(14,80,130,.6,"#ffd2ac");
    star(84,81,3);
    terrain(b,-2,91,w+4,45,"#d8dacd");
  }
  c.restore();
  mark(8,7,19,white,white);
  text(serial,w-9,15,11,white,"right",true);
  rect(32,14,w-63,.7,grey);
  cross(11,h-53,3.25,mist); cross(w-11,h-53,3.25,mist);
  rect(8,h-42,w-16,1,mist);
  text(title,9,h-18,26,white,"left",false,w-69);
  text(legend,w-9,h-28,7.8,mist,"right",true,47);
  ticks(w-49,h-19,20,2,white);
}

// The right-hand nine channels line up exactly with the animated sweep in
// equipment.ts. Leave room for it on all three instruments.
function instrument(b,id) {
  const { c, rect, text, path, cross, gradient, stroke, star, ticks, mark } = b;
  const tint = ["#b1deff","#ffca93","#afebce"][id];
  const [label,reading,unit] = [["ОРБІТА","408","KM"],["СИГНАЛ","101.6","FM"],["КЛІМАТ","23.8","°C"]][id];
  rect(0,0,240,152,gradient(0,152,"#1b2227","#080e12"));
  for (let i=0;i<12;i++) rect(11+i*12,25,.6,102,"#cbd8e526");
  for (let i=0;i<9;i++) rect(10,27+i*12,134,.65,"#cbd8e526");
  if (id===0) globe(b,76,77,37,tint);
  else if (id===1) {
    for (let j=0;j<14;j++) {
      c.beginPath();
      for (let i=0;i<132;i++) {
        const t = i/132, power = Math.sin(Math.PI*t)**3;
        const signal = Math.sin(i*.165+j*.14)*28*power+Math.sin(i*.43+j*.08)*11*power;
        c.lineTo(10+i,62+signal+j*1.92);
      }
      stroke(j%4 ? "#eeaa705b" : tint, j%4 ? .6 : 1);
    }
    path("M71 28V124M10 73H143","#efddbaa0",.6);
    star(71,52,2,tint);
  } else terrain(b,11,69,131,52,tint);
  for (const x of [10,143]) for (const y of [27,123]) cross(x,y,3,mist);
  mark(8,4,16,white,tint);
  text(label,29,11,10,white,"left",true);
  text("OB  /  0"+(id+1),230,11,9,mist,"right",true);
  rect(8,20,224,.8,grey); rect(8,131,224,.8,grey);
  for (let i=0;i<9;i++) for (let j=0;j<10;j++) rect(158+i*8,27+j*4,4,3,tint);
  rect(156,76,72,.8,grey);
  text(unit,157,87,9,tint,"left",true);
  text(reading,156,111,25,white,"left",true,73);
  ticks(10,138,45,3,mist);
  rect(156,138,5,5,tint);
  text("SYS "+(id+1)+" / OK",229,141,8.8,white,"right",true);
  for (let i=0;i<152;i+=3) rect(0,i,240,.6,"#05070852");
}

const routes = [
  ["КАЮТА", "CREW", "M1 4V30M1 23H33V30M2 13H11V21M14 21V11H28L33 16V23"],
  ["САД", "GARDEN", "M7 26Q-3 5 32 2Q31 35 10 27M3 32L23 12"],
  ["РАДІО", "COMMS", "M4 5Q-4 17 4 29M10 10Q5 17 10 24M24 10Q29 17 24 24M30 5Q38 17 30 29M16 17H18V19H16Z"],
  ["КАФЕ", "MESS", "M2 9H25V18Q25 30 13 30Q2 30 2 18ZM25 12H32V19L25 22M9 0V5M18 0V5"],
  ["БРАМА", "TRANSIT", "M4 32V14A13 13 0 0 1 30 14V32M11 32V14A6 6 0 0 1 23 14V32"],
  ["МІСТОК", "FLIGHT", "M2 31L17 2L32 31L17 24ZM17 24V14"],
];

function sign({ c, rect, text, gradient, path, cross },id) {
  const [title,sub,icon] = routes[id];
  rect(0,0,288,68,gradient(0,68,"#2a3031",ink));
  rect(0,0,288,1.4,grey); rect(0,65,288,3,"#08090a");
  rect(7,8,53,51,white);
  if (id<4) text("0"+(id+1),33,35,39,ink,"center",false,45);
  else path("M16 32L33 15L50 32V40L36 27V51H30V27L16 40Z",ink);
  rect(66,9,3,49,accent);
  text(title,80,29,34,white,"left",false,119);
  text("D1   /   "+sub,81,51,10.6,mist,"left",true);
  cross(221,13,3,grey); cross(221,54,3,grey);
  c.save(); c.translate(237,17); path(icon,white,3.2); c.restore();
}

function nameplate({ rect, text, mark, gradient, ticks }) {
  rect(0,0,384,106,gradient(0,106,"#293032",ink));
  rect(0,2,384,2,grey); rect(0,101,384,4,"#070a0a");
  mark(13,13,106);
  text("ОБРІЙ",129,54,61,white,"left",false,147);
  rect(129,79,144,1.2,grey);
  rect(285,18,1,68,grey);
  text("03",329,47,50,white,"center",true);
  ticks(299,77,20,3,mist);
}

function smallPlate({ rect, text, path, mark, gradient },key) {
  const service = key === "warn", deck = key === "deckid";
  const number = deck ? "01" : service ? "" : key === "roster0" ? "01" : "02";
  const color = service ? "#ebb775" : white;
  rect(0,0,192,72,gradient(0,72,"#313738",ink));
  if (service) path("M10 17L26 33L10 49M24 17L40 33L24 49",color,4);
  else text(number,deck ? 32 : 24,deck ? 38 : 25,deck ? 42 : 32,color,"center",true);
  const x = deck ? 72 : 56, y = deck ? 24 : service ? 22 : 17;
  rect(x-10,8,2,y*2+2,service ? color : accent);
  text(deck ? "ПАЛУБА" : service ? "СЕРВІС" : "КАЮТА",x,y+3,deck ? 33 : service ? 28 : 22,color);
  text(deck ? "OBRII   /   03" : service ? "D1   /   TECH" : "D1   /   CREW",x,y*2+1,deck ? 11 : 9,mist,"left",true);
  if (!deck && !service) mark(140,14,24);
}

function enamel({ rect, mark, text },id) {
  const base = ["#dcd9c9","#273f40","#784738"][id], paint = id ? white : ink;
  rect(0,0,264,104,base);
  for (const y of [7,94]) rect(0,y,264,2,paint);
  for (const x of [25,239]) text("03",x,52,16,paint,"center",true);
  mark(98,18,70,paint,paint);
  text("О Б Р І Й",132,81,11,paint,"center",true);
}

function keyboard({ rect, text, gradient }) {
  rect(0,0,224,104,"#171b1c");
  const rows = ["1234567890–=","QWERTYUIOP[]","ASDFGHJKL;’↵","↑ZXCVBNM,./↑","◆◇◇     ◇←↓→"];
  for (const [j,row] of rows.entries()) for (let i=0;i<15;i++) {
    if (j===4 && i>3 && i<8) continue;
    const x = 5+i*14+(i>=12 ? 5 : 0), y = 5+j*19;
    const key = i>=12 ? "789456123·0+–×÷"[j*3+i-12] : row[i];
    const dark = i>=12 || j===0 || j===4;
    const w = key===" " ? 82 : 12;
    rect(x,y,w,18,"#080a0b");
    rect(x,y,w,16,key==="↵" ? accent : dark ? gradient(y,16,"#535b5b","#373f41") : gradient(y,16,"#c9c9bf","#929489"));
    rect(x+1,y+1,w-2,1,"#ffffff55");
    text(key,x+w*.5,y+8,8,dark ? white : ink,"center",true,10);
  }
}

const plates = {
  name: nameplate, keys: keyboard,
  deckid: smallPlate, roster0: smallPlate, roster1: smallPlate, warn: smallPlate,
  registry({ rect, mark, text }) {
    rect(0,0,120,94,"#243533");
    rect(6,6,108,1,mist); rect(6,87,108,1,mist);
    mark(9,19,43);
    text("03",108,36,41,white,"right",true);
    text("O B R I I   /   D 1",60,69,9,white,"center",true,102);
  },
};
for (let id=0;id<5;id++) plates[id<2 ? "poster"+id : "ads"+(id-2)] = (b,_,w,h,rand) => poster(b,id,w,h,rand);
for (const id of routes.keys()) plates["sign"+id] = b => sign(b,id);
for (let id=0;id<3;id++) {
  plates["crt"+id] = b => instrument(b,id);
  plates["enamel"+id] = b => enamel(b,id);
}

// Print once, with deterministic paper grain. Extrude the last pixel around
// every edge so the original three-texel gutters survive bilinear filtering.
export function printDeck(sheet, uv) {
  // Preserve the alloy, seams and bolts around the hull registration.
  const [left,top] = uv.hullO;
  const regions = { ...uv, registry: [left+35,top+53,120,94] };
  for (const [name, paint] of Object.entries(plates)) {
    const [x,y,w,h] = regions[name];
    let seed = x + 2048*y;
    const rand = () => (seed = seed * 48271 % 2147483647) / 2147483647;
    const c = createCanvas(w*scale,h*scale).getContext("2d");
    c.scale(scale,scale);
    paint(brushes(c),name,w,h,rand);
    const pixels = c.getImageData(0,0,w*scale,h*scale).data;
    const grain = name.startsWith("crt") ? 4 : 10;
    for (let j=-3;j<h+3;j++) for (let i=-3;i<w+3;i++) {
      const sx = Math.max(0,Math.min(w-1,i))*scale, sy = Math.max(0,Math.min(h-1,j))*scale;
      const dest = ((y+j)*sheet.width+x+i)*3;
      const dust = (rand()+rand()-1)*grain;
      for (let k=0;k<3;k++) {
        let sum = 0;
        for (let a=0;a<scale;a++) for (let b=0;b<scale;b++) sum += pixels[((sy+a)*w*scale+sx+b)*4+k];
        sheet.data[dest+k] = Math.min(255,Math.max(0,Math.round(sum/(scale*scale)+dust)));
      }
    }
  }
}
