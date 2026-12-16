// Print the personal collection once, alongside the ship's existing sign system.
// Coordinates are in physical atlas texels. Each plate has a gutter for mips.
import { readFile } from "node:fs/promises";
import { createCanvas, Path2D, loadImage } from "@napi-rs/canvas";
import { drawInsignia } from "../src/components/page-partials/pages/experimental/three-scenes/demo-scenes/obrii/deck/insignia.ts";
import { ThemePalette } from "../src/config/theme-colors.config.ts";

const tau = Math.PI * 2, { sin, cos } = Math;
const chalk = "#f4efda", dark = "#101b20", ice = "#abe2d8", rust = "#fa8048", gold = "#ebbb63";
const accent = ThemePalette.dark.primary;
let seed = 9117;
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;

function printer(c) {
  const rect = (x,y,w,h,color) => { c.fillStyle = color; c.fillRect(x,y,w,h); };
  function text(message,x,y,px,tint=chalk,align="left",max=312,style="title") {
    c.textAlign = align;
    c.textBaseline = "middle";
    c.font = "bold "+px+"px "+(style === "title" ? '"DIN Condensed", "Arial Narrow", sans-serif'
      : style === "novel" ? '"Georgia", serif' : '"Menlo", monospace');
    c.fillStyle = tint;
    c.fillText(message,x,y,max);
  }
  function line(points,tint,width=1) {
    c.strokeStyle=tint; c.lineWidth=width;
    c.beginPath(); c.moveTo(...points[0]);
    for (const p of points.slice(1)) c.lineTo(...p);
    c.stroke();
  }
  function path(d,tint,width=0) {
    if (width) { c.lineWidth=width; c.strokeStyle=tint; c.stroke(new Path2D(d)); }
    else { c.fillStyle=tint; c.fill(new Path2D(d)); }
  }
  function dot(x,y,r,tint,width=0) {
    c.beginPath(); c.arc(x,y,r,0,tau);
    if (width) { c.lineWidth=width; c.strokeStyle=tint; c.stroke(); }
    else { c.fillStyle=tint; c.fill(); }
  }
  function fade(y,h,...colors) {
    const g=c.createLinearGradient(0,y,0,y+h);
    colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v));
    return g;
  }
  return { rect, text, line, path, dot, fade };
}

export const editions = [
  ["blender","BLENDER", "МОДЕЛІ   /   РИГ   /   АНІМАЦІЯ", rust, 458],
  ["three","THREE.JS", "ШЕЙДЕРИ   /   ЧАСТИНКИ", ice, 458],
  ["kernel","KERNEL", "8 000 ПОЛІВ   /   GIS", gold, 365],
  ["start","ПІСЛЯ ЗМІНИ", "2015   /   ПЕРШИЙ КОД", rust, 365],
  ["ride","НА ДВОХ КОЛЕСАХ", "МІЙ ЧАС   /   ВЕЛОСИПЕД", gold, 458],
  ["quiet","МЕДИТАЦІЯ", "ВДИХ     •     ВИДИХ", ice, 365],
];

// Photographs that replace two drawn illustrations. `crop` is the window of the
// source shown in the poster's art area (x, y, w, h in source pixels); it keeps
// the subject in frame and leaves out a phone screenshot's buttons.
export const posterPhotos = {
  ride: { file: "ride-photo.png", crop: [0,110,434,464] },
  quiet: { file: "quiet-photo.png", crop: [0,290,561,560] },
};
export const loadPosterPhotos = async () => Object.fromEntries(await Promise.all(Object.entries(posterPhotos).map(async ([name,{file}]) =>
  [name, await loadImage(await readFile(new URL("../outputs/obrii/three/source/"+file,import.meta.url)))])));

// Fit the crop to the art height; a narrower photo sits on black with soft edges.
function printPhoto(c,photo,[sx,sy,sw,sh],end) {
  const s=end/sh, w=Math.min(332,sw*s), cw=w/s, x=(332-w)/2;
  c.fillStyle="#000";c.fillRect(0,0,332,end);
  c.drawImage(photo,sx+(sw-cw)/2,sy,cw,sh,x,0,w,end);
  if (x>0) for (const [from,to] of [[x,x+14],[x+w,x+w-14]]) {
    const g=c.createLinearGradient(from,0,to,0);
    g.addColorStop(0,"#000");g.addColorStop(1,"#0000");
    c.fillStyle=g;c.fillRect(Math.min(from,to),0,14,end);
  }
}

export function printPoster(c,i,photos={}) {
  const [name, title, subtitle,tint,h] = editions[i];
  const { rect, text, line, path, dot, fade } = printer(c);
  rect(0,0,332,h,"#0c161b");
  const end = h-103;
  c.save(); c.beginPath(); c.rect(0,0,332,end); c.clip();
  if (i<=1) {
    const g=c.createRadialGradient(172,187,20,172,187,238);
    g.addColorStop(0,i?"#164653":"#563125"); g.addColorStop(1,"#091116");
    rect(0,0,332,end,g);
    for (let k=0;k<410;k++) dot(random()*332,random()*end,random()*1.2,"#f1f7df50");
    for (let k=0;k<12;k++) {
      rect(k*32+6,43,1,312,"#fff1d80b"); rect(0,40+k*32,332,1,"#fff1d80b");
    }
    if (name==="blender") {
      // Wire cage on the left, baked porcelain on the right.
      const X=187,Y=200;
      for(let k=0;k<7;k++) dot(X,Y,96+8*k,"#fad6b536",.8);
      path("M29 276L99 205H25Q6 195 27 181L123 172L75 132Q62 112 90 114L186 142L238 161L139 225L46 291Q17 303 29 276",rust);
      const light=c.createRadialGradient(216,149,12,X,Y,106);
      light.addColorStop(0,"#ffd59d");light.addColorStop(.56,"#fa793b");light.addColorStop(1,"#903816");
      dot(X,Y,90,light);
      c.save(); c.beginPath(); c.rect(0,0,X,355); c.clip();
      dot(X,Y,90,"#281e1b");
      for(let k=-6;k<=6;k++) {
        const theta=k*tau/26;
        const p=[],q=[];
        for(let j=0;j<=32;j++) {
          const a=j*tau/64;
          p.push([X+90*cos(a),Y+90*sin(theta)*sin(a)]);
          q.push([X+90*sin(theta)*sin(a),Y+90*cos(a)]);
        }
        line(p,"#f6a369",1.3); line(q,"#f6a369",1.3);
      }
      c.restore();
      dot(X,Y,52,chalk); dot(X,Y,37,"#235e83");
      dot(X,Y,31,"#387eb4"); dot(X-9,Y-12,10,"#72accb");
      line([[X,60],[X,329]],"#ffebc85c");
      text("01",16,328,18,tint,"left",50,"mono");
      text("UV  /  XYZ",316,328,13,chalk,"right",190,"mono");
    } else {
      // Four subdivided triangles, with a dissolving particle trail.
      const angle=.18;
      const pt=(x,y)=>[166+x*cos(angle)-y*sin(angle),183+x*sin(angle)+y*cos(angle)];
      for (let row=0;row<=10;row++) for(let k=0;k<=row;k++) {
        const p=pt((k-row/2)*25,row*21.65-114);
        const glow=k<row/2 ? "#88bebd" : chalk;
        const weight=row%5===0 ? 2.5 : .86;
        if(k)line([p,pt((k-1-row/2)*25,row*21.65-114)],ice,weight);
        for(const l of [-1,1]) if(row<10) line([p,pt((k-row/2+l*.5)*25,(row+1)*21.65-114)],glow, k%5===0?2.2:.7);
        dot(...p,2.3,glow);
        for(let s=0;s<7;s++) {
          const t=random()*105;
          dot(p[0]+t,p[1]-.51*t+random()*12,random()*1.7,"#93fcee90");
        }
      }
      text("02",16,328,18,tint,"left",50,"mono");
      text("GLSL   /   WEBGL",316,328,13,chalk,"right",242,"mono");
    }
  } else if(name==="kernel") {
    rect(0,0,332,end,"#163231");
    c.save();c.translate(166,150);c.rotate(-.43);
    for(let j=-5;j<6;j++) {
      let x=-237;
      while(x<230) {
        const w=42+50*random(),y=40*j;
        rect(x,y,w-3,37,["#386560","#477063","#37615b","#928449","#82956e"][Math.floor(random()*5)]);
        for(let k=4;k<w-3;k+=4)rect(x+k,y,1,37,"#192a2b57");
        x+=w;
      }
    }
    path("M-39 -221C-41 -122 22 -135 47 -89S3 12 17 63S93 131 80 178",dark,22);
    path("M-39 -221C-41 -122 22 -135 47 -89S3 12 17 63S93 131 80 178","#74acb5",9);
    path("M-92 -40H-6V-1H-92ZM75 0H144V38H75Z",chalk,2.6);
    c.restore();
    rect(14,173,170,74,dark);
    text("8 000",27,213,68,chalk);
    dot(248,121,21,chalk,1.7);dot(248,121,5,rust);
    line([[248,86],[248,154]],chalk,1.4);
    line([[215,121],[282,121]],chalk,1.4);
  } else if(name==="start") {
    rect(0,0,332,end,fade(0,end,"#111b28","#795052","#fe9b54"));
    dot(218,148,67,"#ffcb7a");
    for(let i=0;i<58;i++)dot(random()*332,random()*108,1,"#ffe9ce6e");
    path("M0 172L54 138V173L111 136V182L163 150V211H290V172H332V271H0Z","#172127");
    for(const [x,y] of [[138,73],[255,119],[279,84]]){
      path("M"+x+" "+y+"h10l6 150h-21Z",dark);
      rect(x-1,y-2,12,5,"#172127");rect(x+2,y-6,4,3,rust);
    }
    for(let x=0;x<310;x+=14)rect(x,201,9,15,x%3?"#694644":"#fbb976");
    rect(0,223,332,39,"#0e171a");
    text("> _",18,113,59,chalk,"left",120,"mono");
    text("2015",310,235,32,tint,"right",120,"mono");
  } else {
    rect(0,0,332,end,fade(0,end,"#1a4044","#a1b99b","#ffcb83","#f68751"));
    const y=name==="ride"?164:120;
    dot(209,y,65,"#ffdfa4");
    for(let l=0;l<6;l++) {
      const a=[];
      for(let x=-1;x<=336;x+=3) a.push([x,y+9+l*24-33*cos(l*1.3+x*.022)-4*sin(x*.149+l)-1.6*random()]);
      c.fillStyle=["#a18565","#896755","#52655a","#2a5050","#18383b","#112225"][l];
      c.beginPath(); c.moveTo(-1,360);for(const p of a)c.lineTo(...p);c.lineTo(336,360);c.fill();
    }
    if(name==="ride"){
      path("M106 355C85 277 303 280 202 254S96 227 162 207Q105 233 211 247C348 263 145 300 198 355Z","#efa85a");
      for(const x of [89,237]) {dot(x,249,56,dark,9);dot(x,249,52,chalk,2.5);}
      path("M89 249L162 249L125 157M89 249L125 157L211 142L162 249M203 119L237 249M110 124L125 157",chalk,7);
      path("M84 122H137M202 120H244Q265 134 246 147",dark,11);
      dot(161,248,14,gold,4);
    } else {
      for(let j=0;j<7;j++)dot(162,147,72+9*j,"#ffeaba74",1);
      dot(162,125,17,dark);
      path("M148 144Q162 140 177 144L191 183L224 200L210 207L175 189L173 175L172 201Q258 181 218 222H107Q69 181 151 201L151 175L145 189L113 207L101 200L134 182Z",dark);
      for(let x=0;x<330;x+=7)rect(x,238,4+3*sin(x*.058),2,"#dbdabc");
    }
  }
  // Drawn after the illustration, so the noise sequence of later plates holds.
  if (photos[name]) printPhoto(c,photos[name],posterPhotos[name].crop,end);
  c.restore();
  rect(0,0,332,44,"#0e171ada");
  drawInsignia(c,15,11,32,chalk,accent,Path2D);
  text("АБРАМКІН  /  0"+(i+1),314,24,15,chalk,"right",254,"mono");
  rect(0,end,332,3,tint);
  text(title,14,end+43,57,chalk,"left",301);
  text(subtitle,16,end+81,16,tint,"left",303,"mono");
}

export const volumes = [
  ["dune","#9c3b27"], ["atomic","#f5e9cd"], ["journey","#dbd8d5"],
  ["javascript","#e6b742"], ["shader","#263348"],
];

// Vivat, ISBN 9786177646128. Map just the front board of the photographed
// hardback to the atlas. Its vertical span shrinks towards the right edge.
function printJourney(c, cover) {
  const columns = 384; // plates are drawn at twice the atlas resolution
  const left = 1800, right = 1654;
  c.imageSmoothingQuality = "high";
  for (let i = 0; i < columns; i++) {
    const u = (i + .5) / columns;
    const t = u * left / (right + u * (left - right));
    const x = 94 + t * 1177;
    c.drawImage(cover, x - 1.5, 34 + 85*t, 3, left + (right-left)*t, i/2, 0, .5, 282);
  }
}

function printBook(c,id,cover) {
  const { rect, text, line, path, dot, fade }=printer(c);
  rect(0,0,192,282,volumes[id][1]);
  if (id===0) {
    rect(0,0,192,282,fade(0,282,"#59251e","#f39551","#953216"));
    dot(104,142,59,"#ffdf94");
    path("M0 205Q48 138 192 200V282H0Z","#d25526");
    path("M0 252Q96 224 192 167V282H0Z","#883324");
    path("M0 262Q75 216 192 246V282H0Z","#3c1d1e");
    text("ФРЕНК ГЕРБЕРТ",100,22,15,chalk,"center",160,"mono");
    text("ДЮНА",101,70,68,chalk,"center",158,"novel");
  } else if (id===1) {
    for(let j=0;j<9;j++)for(let i=0;i<13;i++)dot(23+i*12,28+j*10,1.8+1.55*sin(i*.3+j*.2),"#b7843e");
    text("АТОМНІ",99,142,48,dark,"center",158);
    text("ЗВИЧКИ",99,187,48,dark,"center",158);
    rect(20,217,154,2,"#b7843e");
    text("ДЖЕЙМС КЛІР",99,246,24,dark,"center",150);
  } else if (id===2) {
    // Keep the noise sequence for the other plates stable.
    for (let i=0; i<20; i++) random();
    printJourney(c,cover);
    return;
  } else if (id===3) {
    text("JAVASCRIPT",20,36,33,dark,"left",155);
    text("АЛГОРИТМИ",20,66,23,dark);
    rect(20,84,154,2,dark);
    for(let i=0;i<4;i++)for(let j=0;j<2**i;j++){
      const node=(r,k)=>[13+174*(k+.5)/2**r,117+r*24];
      if(i)line([node(i,j),node(i-1,Math.floor(j/2))],dark,2);
      dot(...node(i,j),5,dark);
    }
    text("JS",179,243,71,dark,"right",145,"mono");
  } else {
    for(let i=0;i<31;i++)line(Array.from({length:51},(_,k)=>[k*4,138+i*4+sin(k*.121+i*.18)*25]),i%4?ice:chalk,1.5);
    text("GLSL",22,44,55,chalk);
    text("ШЕЙДЕРИ",22,92,26,ice);
    rect(87,238,105,35,"#162434");
    text("WEBGL",175,255,26,chalk,"right",120,"mono");
  }
  rect(0,0,10,282,"#130f0c55");rect(11,0,2,282,"#fffcdf66");
  rect(190,0,2,282,"#110c092e");
}

function draft(c){
  const { rect,text,line,dot }=printer(c);
  rect(0,0,492,318,"#e7dac0");
  for(let i=0;i<492;i+=12)rect(i,0,.7,318,"#95a6a1");
  for(let i=0;i<318;i+=12)rect(0,i,492,.7,"#95a6a1");
  rect(245,0,4,318,"#9d907880");
  text("К. АБРАМКІН",19,27,16,dark,"left",203,"mono");
  text("ПРАКТИКА",18,67,41,dark);
  text("01  /  ОБОЛОНКА",16,96,15,"#af5229","left",201,"mono");
  const pts=[[29,181],[95,130],[169,146],[210,210],[148,279],[50,264],[165,225],[80,174],[66,207],[140,236],[106,247]];
  for(const p of pts)dot(...p,4,dark);
  line([...pts.slice(0,6),pts[0]],"#b54e27",3);
  line([pts[3],pts[8],pts[2],pts[3],pts[5]],dark);
  text("02  /  3D",267,31,18,"#af5229","left",180,"mono");
  for(let i=0;i<2;i++){
    const sh=i*43;
    const sq=[[293+sh,122-sh],[393+sh,122-sh],[393+sh,218-sh],[293+sh,218-sh]];
    line([...sq,sq[0]],dark,2.5);
    if(!i)for(const [x,y] of sq)line([[x,y],[x+43,y-43]],dark,2);
    line([sq[0],sq[2]],"#b54e27",1.8);
  }
  text("vec3 p = vec3(uv, t);",268,262,13,dark,"left",207,"mono");
  text("THREE.JS   /   GLSL",268,290,14,dark,"left",207,"mono");
}

export async function collection(portraits) {
  const sheet=createCanvas(2048,1024), c=sheet.getContext("2d"), tiles={};
  seed = 9117;
  c.fillStyle=dark;c.fillRect(0,0,2048,1024);
  const put=(key,x,y,w,h,draw,grain=4)=>{
    const src=createCanvas(w*2,h*2),ctx=src.getContext("2d");
    ctx.scale(2,2);
    draw(ctx);
    c.drawImage(src,x,y,w,h);
    if (grain) {
      const img=c.getImageData(x,y,w,h);
      for(let i=0;i<img.data.length;i+=4) {
        const d=(random()+random()-1)*grain;
        for(let k=0;k<3;k++)img.data[i+k]+=d;
      }
      c.putImageData(img,x,y);
    }
    tiles[key]=[x,y,w,h];
  };
  const photos=await loadPosterPhotos();
  editions.forEach(([name,,,,height],i)=>put(name,6+i*340,5,332,height,ctx=>printPoster(ctx,i,photos)));
  const cover = await loadImage(await readFile(new URL("../outputs/obrii/three/source/ikstlan.jpg",import.meta.url)));
  volumes.forEach(([name],i)=>put(name,6+i*201,475,192,282,ctx=>printBook(ctx,i,cover)));
  put("draft",1014,475,492,318,draft);
  // The right portrait has extra ceiling above the family. Anchor its
  // 3:4 window to the bottom of the source and keep both faces in frame.
  const prints=await Promise.all(portraits.map(photo=>loadImage(photo)));
  const px=1518, py=475, pw=252, ph=336, gap=12;
  put("print",px,py,pw*2+gap,ph,ctx=>{
    printer(ctx).rect(0,0,pw*2+gap,ph,chalk);
    prints.forEach((img,i)=>{
      const scale=Math.max(pw/img.width,ph/img.height);
      const w=pw/scale, h=ph/scale;
      const top = i === 0 ? (img.height - h) / 2 : img.height - h;
      ctx.drawImage(img,(img.width-w)/2,top,w,h,i*(pw+gap),0,pw,ph);
      tiles[i===0?"leftPrint":"rightPrint"]=[px+i*(pw+gap),py,pw,ph];
    });
  },0);
  put("bio",6,814,1150,196,ctx=>{
    const { rect,text }=printer(ctx);
    rect(0,0,1150,196,dark);
    drawInsignia(ctx,29,39,147,chalk,accent,Path2D);
    text("КОСТЯНТИН АБРАМКІН",210,60,72,chalk,"left",710);
    rect(211,106,897,3,"#70928b");rect(211,106,94,3,rust);
    text("2015    /    COMPUTOOLS    /    KERNEL    /    DREAM",210,151,29,ice,"left",896,"mono");
    text("3D + GIS",1107,63,32,rust,"right",160,"mono");
  });
  put("wood",1171,815,330,88,ctx=>{
    const {rect}=printer(ctx);
    for(let j=0;j<88;j++) {
      const t=39*random();
      rect(0,j,330,1,"rgb("+(91+t)+","+(54+t*.72)+","+(35+t*.35)+")");
    }
  });
  put("pages",1171,916,330,92,ctx=>{
    const {rect}=printer(ctx);
    for(let j=0;j<92;j++) {
      const t=33*random();
      rect(0,j,330,1,"rgb("+(188+t)+","+(174+t)+","+(151+t)+")");
    }
  });
  put("white",708,389,50,50,ctx=>printer(ctx).rect(0,0,50,50,"#ffffff"),0);
  // Three small metal faces share the unused margin below the photo prints.
  for(const [name,x,w,h] of [["relay",1518,256,126],["fins",1786,106,126],["rail",1904,40,186]]) {
    put(name,x,824,w,h,ctx=>{
      const {rect,fade,dot,text}=printer(ctx);
      rect(0,0,w,h,fade(0,h,"#697270","#363f41","#212a2e","#474e4c"));
      rect(0,0,w,3,"#adb1a8");rect(0,h-4,w,4,"#11161a");
      if(name==="rail") {
        rect(4,6,32,h-12,"#101a1e");
        rect(7,10,26,h-20,"#ba9260");
        return;
      }
      for(const i of [12,w-12]) for(const j of [13,h-14]) {
        dot(i,j,6,"#0d1013"); dot(i,j,4,"#878e89"); rect(i-3,j-1,6,2,"#313738");
      }
      if(name==="relay") {
        rect(30,7,196,60,"#111b20");
        rect(35,11,186,52,"#697979");
        rect(38,14,180,46,"#142226");
        text("PWR",32,95,20,chalk,"left",59,"mono");
        text("03",222,95,20,gold,"right",29,"mono");
      }
      const start=name==="relay"?78:29, end=name==="relay"?111:98;
      for(let j=start;j<end;j+=9){
        rect(w/2-36,j,72,6,"#10181a");rect(w/2-36,j+6,72,1,"#9caca7");
      }
    },9);
  }
  return { image:sheet.toBuffer("image/webp",80), tiles };
}
