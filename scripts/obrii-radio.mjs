// Offline art pass. Run with @napi-rs/canvas available to Node. The live
// meter, tuning cursor and pilot lamps are driven by the receiver shader.
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { drawInsignia } from "../src/components/page-partials/pages/experimental/three-scenes/demo-scenes/obrii/deck/insignia.ts";
const { createCanvas, Path2D } = createRequire(import.meta.url)("@napi-rs/canvas");
const canvas = createCanvas(1024, 640), c = canvas.getContext("2d");
const dark = "#101616", cream = "#e9e3d1", teal = "#324a46", amber = "#ecad51";
let seed = 310;
const rnd = () => (seed = 48271 * seed % 2147483647) / 2147483647;
const tau = 2 * Math.PI;
function ramp(g,...colors) {
  colors.forEach((v,i) => g.addColorStop(i / (colors.length - 1),v));
  return g;
}
function grad(y,h,...colors) { return ramp(c.createLinearGradient(0,y,0,y+h),...colors); }
function rect(x,y,w,h,color,r=0) {
  c.fillStyle = color;
  if (!r) return c.fillRect(x,y,w,h);
  c.beginPath(); c.roundRect(x,y,w,h,r); c.fill();
}
function disc(x,y,r,color) {
  c.beginPath(); c.arc(x,y,r,0,tau); c.fillStyle=color; c.fill();
}
function text(s,x,y,size,color,align="center",font="Menlo") {
  c.fillStyle=color; c.font='bold '+size+'px "'+font+'"';
  c.textBaseline="middle"; c.textAlign=align; c.fillText(s,x,y);
}
function line(x,y,a,b,w,color) {
  c.beginPath(); c.moveTo(x,y); c.lineTo(a,b); c.strokeStyle=color; c.lineWidth=w; c.stroke();
}
function bolt(x,y,r=8) {
  disc(x,y+1,r+2,"#ffffff44"); disc(x,y,r+2,"#0b1110cc");
  disc(x,y,r,grad(y-r,2*r,"#f1e8d1","#999b90","#565c56"));
  c.save(); c.translate(x,y); c.rotate(rnd()*tau);
  rect(-r*.8,-1.2,r*1.6,2.4,dark); c.restore();
}
function slots(x,y,n,h,step) {
  for (let i=0;i<n;i++) {
    rect(x+i*step,y+2,7,h,"#faf5e466",3);
    rect(x+i*step,y,7,h,grad(y,h,"#080b0a","#232a28"),3);
  }
}

// Enamel fascia, twin recessed baffles, cast aluminium trim.
rect(0,0,1024,640,dark);
rect(0,0,881,461,grad(0,460,"#fbf7e3","#dddaca","#b4b4a6","#cecab9","#a5a69b"),17);
for (const [x,w] of [[24,344],[374,482]]) {
  rect(x-3,23,w+6,417,"#f7f0db99",15);
  rect(x-3,21,w+6,416,"#726e61",15);
  rect(x,25,w,410,"#141817",12);
  rect(x+4,29,w-8,402,grad(29,402,"#bcb6a7","#414841","#868572","#131715"),9);
  rect(x+7,32,w-14,396,x===24 ? grad(32,396,"#45615b",teal,"#233734")
    : grad(32,396,"#303935","#232926","#3c443f","#242924"),6);
}
for(const x of [13,867]) for(const y of [15,445]) bolt(x,y,6);
for(const x of [47,345]) for(const y of [50,408]) bolt(x,y,6);
for(const x of [389,841]) for(const y of [41,418]) bolt(x,y,5);

// Circular pressed grille. The cone and dust cap show through the perforations.
const sx=196, sy=199;
for(const [r,color] of [[157,"#68817a"],[155,dark],[152,grad(47,304,cream,"#505750","#d2c9ad","#807d70")],
  [148,"#0e1412"],[144,"#363e38"],[140,"#0d100e"],[137,"#535f56"]]) disc(sx,sy,r,color);
disc(sx,sy,135,ramp(c.createRadialGradient(sx,sy,0,sx,sy,135),
  "#484c46","#363d37","#141a19","#252e2a","#57645b","#5b675e","#626c61","#3b413a","#222826","#4e5650"));
for(let i=-29;i<=29;i++) for(let j=-24;j<=24;j++) {
  const x=j*6+(i%2)*3,y=i*5.2;
  if(Math.hypot(x,y)>134) continue;
  disc(sx+x,sy+y+.8,2.1,"#a5a99699");
  disc(sx+x,sy+y-.1,2.1,"#0b100f");
}
rect(74,367,244,43,"#14201f",5); rect(77,370,238,36,grad(370,36,"#ece5cd","#bdbdac"),3);
drawInsignia(c,87,374,37,dark,"#4a80e8",Path2D);
text("ОБРІЙ",135,390,26,dark,"left","Menlo"); rect(228,376,2,24,"#595d51");
text("RX-03",270,389,20,dark);
for (const x of [47,345]) for (const y of [78,301]) rect(x-3,y,6,24,"#b8bdac",1);

// A dual band slide rule behind smoked glass. The calibrated FM span is
// x=426..806. On lock the dial reaches 101.6 MHz, 68% of the way across.
rect(391,48,448,157,"#121614",10);
rect(399,56,432,141,grad(56,141,"#946035","#ffd791","#ffd78a","#eca255","#824321"),5);
const ink="#442718";
for(let i=0;i<=100;i++) {
  const x=426+i*3.8;
  rect(x-1,101-(i%5 ? 9 : 16),i%5 ? 1.25 : 2.2,i%5 ? 9 : 16,ink);
  if(i%10===0) text(String(88+i/5),x,75,17,ink);
  rect(x-1,124,i%5 ? 1 : 2,i%5 ? 6 : 10,ink);
  if(i%10===0) text(String(5+i/10),x,145,14,ink);
}
rect(411,104,408,17,"#392515");
text("FM   •   МГц",422,113,13,"#ffe3a5","left");
text("КХ   •   МГц",810,113,13,"#ffe3a5","right");
for(let i=0;i<10;i++) rect(553+i*12,110,8,4,"#ffcf83");
rect(400,156,430,40,grad(156,40,"#1f1c14","#36351d","#17170e"));
text("СИГНАЛ",415,176,13,"#e5bc74","left");
for(let i=0;i<26;i++) rect(488+10*i,168,7,15,i<21?"#55472b":"#582d20",1);
text("СТЕРЕО",763,176,13,"#ecc286","left");
rect(401,56,428,137,grad(56,137,"#130f0fc4","#150c0700","#130c0500","#26211440"),5);
c.save(); c.beginPath(); c.rect(401,56,428,137); c.clip(); c.transform(1,0,-.57,1,0,0);
rect(503,56,42,141,"#fff9dd22"); rect(550,56,8,141,"#fff9dd1a"); rect(823,56,26,141,"#fff9dd17"); c.restore();
rect(401,57,428,2,"#fff9df99");
rect(393,212,444,1,"#85897c"); rect(393,214,444,2,dark);

// Index marks, cavities and indicator lenses.
for(const [x,y,r,n,caption] of [[449,285,32,20,"ГУЧНІСТЬ"],[545,285,32,20,"ТЕМБР"],[736,311,68,40,"ЧАСТОТА"]]) {
  disc(x,y+7,r+5,"#0c0d0bb0"); disc(x,y,r+4,"#131916"); disc(x,y,r+1,"#736f5b");
  for(let i=0;i<=n;i++){
    const a=(.63+i*1.74/n)*Math.PI, b=r+7, t=b+(i%5===0 ? 10 : 5);
    line(x+Math.cos(a)*b,y+Math.sin(a)*b,x+Math.cos(a)*t,y+Math.sin(a)*t,
      i%5===0 ? 2.5 : 1.3,i%5===0 ? amber : cream);
  }
  text(caption,x,y+r+(r>40?33:23),r>40?15:13,cream);
}
for (const [y,caption] of [[250,"ЖИВЛ."],[305,"FM"]]) {
  disc(620,y+1,12,"#657168"); disc(620,y,12,dark); disc(620,y,8,y===250?"#994221":"#446458");
  disc(617,y-3,2.4,"#ffffff55"); text(caption,620,y+22,12,"#d6d2ba");
}
rect(397,354,245,59,"#131917",6);
for(let i=0;i<5;i++) {
  const x=402+i*47;
  rect(x-1,359,45,48,"#0e1211",4);
  rect(x,360,43,43,i===0?grad(360,43,"#ffb472","#d35524","#9b3417"):grad(360,43,"#f6eedb","#cbc6b3","#a7a694"),3);
  rect(x+3,362,37,2,"#fffae780"); rect(x+2,398,39,3,"#2a261f66");
  if (i===0) {
    c.beginPath(); c.arc(x+21,382,9,-1.1,Math.PI*1.35); c.lineWidth=2.5; c.strokeStyle=cream; c.stroke();
    rect(x+20,369,2.6,11,cream);
  } else text(["","1","2","3","4"][i],x+21,382,19,"#343731");
}

// Brushed aluminium knobs with a radial highlight and a dark inset pointer.
for(const [x,y,r,angle] of [[952,79,69,0],[952,217,46,-1.05],[952,332,46,.25]]) {
  disc(x,y,r+2,"#0c100e");
  for(let i=0;i<480;i++) {
    const a=tau*i/480, lum=.48+.33*Math.sin(a*3+.4)+.17*Math.cos(a*6);
    const k=Math.floor(118+118*lum+6*rnd());
    line(x,y,x+Math.cos(a)*r,y+Math.sin(a)*r,2,"rgb("+k+","+(k-2)+","+(k-15)+")");
  }
  for (let i=6;i<r;i+=2) {
    c.beginPath(); c.arc(x,y,i,0,tau); c.strokeStyle="#27261b33"; c.lineWidth=.7; c.stroke();
  }
  if(r<50) {
    disc(x,y,r-6,grad(y-r,2*r,"#414643","#222a27","#141916"));
    c.save(); c.translate(x,y); c.rotate(angle); rect(-2,-r+4,4,23,cream); c.restore();
  } else {
    disc(x,y,52,"#4a5149"); disc(x,y,50,"#222926"); disc(x,y,47,grad(y-50,100,"#38423e","#141917"));
    disc(x+1,y+1,31,"#131817"); disc(x,y,30,grad(y-30,60,"#555950","#262c28"));
    rect(x-4,y-64,8,26,"#201e1a",2); rect(x-2,y-62,4,21,"#ffc871",1);
  }
}
// Side cheeks, heat vents, knurling and trim samples.
rect(0,476,478,159,grad(476,159,"#acaca1","#e4e1ce","#babcb0","#8f9186","#545952"));
rect(0,581,478,5,"#323831");
slots(70,492,27,64,13);
for(const x of [28,446]) bolt(x,522);
rect(492,478,112,150,grad(478,150,"#dcdbcb","#b0b1a6","#8c9088"));
rect(614,478,112,150,grad(478,150,"#363c37","#171d1a","#0f1311"));
rect(736,478,112,150,grad(478,150,"#eae7d6","#797a70","#d0c8ac"));
rect(858,478,154,150,grad(478,150,"#5a5b50","#2f3431","#45483d"));
for(let i=0;i<22;i++) rect(858+7*i,478,3,150,"#151917");

// Fine printing noise and scattered chips, concentrated on handled edges.
for(let i=0;i<640;i++) {
  const x=rnd()*880,y=rnd()*460;
  if (x>34 && x<846 && y>36 && y<424 && rnd()>.12) continue;
  line(x,y,x+rnd()*9-3,y-rnd()*4,rnd()*1.6+.3,rnd()>.45?"#40372c81":"#f2ead973");
}
const pixels=c.getImageData(0,0,1024,640);
for(let i=0;i<pixels.data.length;i+=4) {
  const a=(rnd()+rnd()-1)*10;
  for(let j=0;j<3;j++) pixels.data[i+j]+=a;
}
c.putImageData(pixels,0,0);
writeFileSync("public/3d-models/obrii/radio.webp",canvas.toBuffer("image/webp",75));
