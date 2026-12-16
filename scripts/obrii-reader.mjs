// Offline only. Run with @napi-rs/canvas available to Node. The faceplate,
// three display states, side vents and material swatches share one atlas.
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { drawInsignia } from "../src/components/page-partials/pages/experimental/three-scenes/demo-scenes/obrii/deck/insignia.ts";
const { createCanvas, Path2D } = createRequire(import.meta.url)("@napi-rs/canvas");
const canvas = createCanvas(768, 768), c = canvas.getContext("2d");
const ink = "#1b2221", bone = "#c8c8b9", blue = "#4a80e8", ice = "#a0d5ff";
let seed = 103;
const random = () => (seed = 48271 * seed % 2147483647) / 2147483647;
function gradient(y, h, ...colors) {
  const g = c.createLinearGradient(0,y,0,y+h);
  colors.forEach((color,i) => g.addColorStop(i/(colors.length-1),color));
  return g;
}
function box(x,y,w,h,fill,r=0) {
  c.beginPath(); c.roundRect(x,y,w,h,r); c.fillStyle = fill; c.fill();
}
function label(s,x,y,size,fill,font="Menlo",align="left") {
  c.font = "bold " + size + "px \"" + font + "\"";
  c.fillStyle = fill; c.textAlign = align; c.textBaseline = "middle"; c.fillText(s,x,y);
}
function path(points,color,width=0) {
  c.beginPath(); c.moveTo(points[0],points[1]);
  for(let i=2;i<points.length;i+=2) c.lineTo(points[i],points[i+1]);
  if(width) { c.lineWidth = width; c.strokeStyle = color; c.stroke(); }
  else { c.fillStyle = color; c.fill(); }
}
function arc(x,y,r,start,end,color,w) {
  c.beginPath(); c.arc(x,y,r,start,end); c.lineWidth = w; c.strokeStyle = color; c.stroke();
}
function screw(x,y) {
  c.save(); c.translate(x,y);
  for(const [radius,col,dy] of [[11,"#ffffff80",1.5],[11,"#64675f",0],[9,ink,0],[7.5,gradient(-7,14,"#c9c9b9","#626761"),0]]){
    c.beginPath(); c.arc(0,dy,radius,0,Math.PI*2); c.fillStyle = col; c.fill();
  }
  c.rotate(random()*3); box(-6,-1,12,2.7,ink); c.restore();
}
function fingerprint(x,y,scale,color) {
  c.save(); c.translate(x,y); c.scale(scale,scale); c.lineCap = "round";
  for(let i=0;i<8;i++) {
    const r = 4+i*5;
    arc(0,-3,r,Math.PI*.97,Math.PI*1.55,color,2.65);
    arc(0,-3,r,Math.PI*1.6,Math.PI*1.96,color,2.65);
    for(const s of [-1,1]){
      c.beginPath(); c.moveTo(s*r,1);
      c.bezierCurveTo(s*r,18-i,s*r-5,28-i*1.4,s*r-13+i,45-i*2.4);
      c.stroke();
    }
  }
  c.restore();
}

box(0,0,768,768,"#1c2424");
box(0,0,403,644,gradient(0,644,"#ece8d7",bone,"#b8b9aa","#a9ac9e"));
box(42,27,315,37,"#171d20",4);
drawInsignia(c,51,32,36,"#f0edde",blue,Path2D);
label("ОБРІЙ",95,46,22,"#f0edde");
box(178,34,2,22,"#727b72");
label("КОНТРОЛЬ",193,46,14,"#c9cdc3");
box(286,34,61,23,bone,2); label("Т–03",296,46,15,ink);
for(const x of [21,379]) for(const y of [45,598]) screw(x,y);

// Recessed screen and socket, with three plain metal samples under the glass.
box(14,75,372,283,"#151e1d55",19);
box(18,78,364,278,ink,16); box(45,104,309,208,"#141919");
box(65,155,64,64,"#343937"); box(150,155,64,64,"#81877a"); box(235,155,64,64,bone);
box(0,365,400,3,"#ece9dc"); box(0,363,400,3,"#53574f");
for(const x of [16,376]) box(x,131,8,137,"#141916",2);

// Each cap maps back to its own printed cell. Shadows stay on the plate.
box(24,382,189,183,"#e7e6d3",9); box(24,380,189,183,ink,9);
box(28,384,181,174,"#090d0c",6);
for(let row=0;row<4;row++) for(let col=0;col<3;col++){
  const x = 34+col*58, y = 389+row*42;
  const key = "123456789×0↵"[row*3+col];
  box(x,y+2,53,38,"#060908",4);
  box(x,y,53,37,key==="↵" ? blue : key==="×" ? "#a25c39" : gradient(y,37,"#626860","#353c39"),4);
  box(x+4,y+1,45,2,"#ffffff50");
  label(key,x+26,y+19,23,"#f5f4e9","Arial","center");
}
box(225,380,150,183,"#767e74",11);
box(228,383,144,177,gradient(383,177,"#464f48","#141b1b"),9);
box(239,394,122,129,"#080e10",6);
box(244,399,112,119,gradient(399,119,"#132a35","#264562","#11202a"),5);
fingerprint(300,457,.96,ice);
for(const x of [0,1]) for(const y of [0,1]){
  c.save(); c.translate(249+102*x,404+109*y); c.scale(1-2*x,1-2*y);
  path([13,0,0,0,0,13],"#8abadf",2); c.restore();
}
box(247,539,8,8,"#8fc6fa",2);
label("СКАНЕР",266,544,13,"#e9e9da");
for(let k=0;k<14;k++){
  box(48+k*10,583,6,32,"#f0e9da",3);
  box(48+k*10,581,6,32,"#252c29",3);
}
label("03 / A–17",203,606,12,ink);
for(let x=203;x<278;x+=3) box(x,580,random()>.54?2:1,14,ink);
for(let x=298;x<351;x+=12) path([x,610,x+9,585,x+16,585,x+7,610],"#464d48");
box(0,652,402,110,gradient(652,110,"#6c736c","#b7bbac","#90958a"));
box(0,678,402,3,ink);
for(let x=46;x<155;x+=11) box(x,697,7,45,"#222927",3);
box(205,697,129,42,"#3f4842"); label("A17  //  24V",215,719,15,"#dadccc");
for(const x of [18,370]) screw(x,713);
for(let i=0;i<550;i++){
  const x=random()*400,y=random()*763;
  if(x>23&&x<377&&y>70&&y<560) continue;
  box(x,y,random()*5+1,random()*2,"#22292366");
}

for (const [stage,tint] of ["#ffc994",ice,"#aeebcd"].entries()){
  c.save(); c.translate(416,4+256*stage);
  box(-4,-4,348,256,gradient(0,248,"#1c242a","#080c10","#121a20"));
  for(let i=0;i<336;i+=16)box(i,0,1,248,"#a3cec510");
  for(let i=0;i<248;i+=16)box(0,i,336,1,"#a3cec510");
  box(16,36,304,1,"#9fc4bd75");
  drawInsignia(c,16,9,29,"#edf0ed",tint,Path2D);
  label("ШЛЮЗ  01",56,21,17,"#ebf2e9");
  label("ID  /  03",318,21,14,"#c9d5d5","Menlo","right");
  const x=168, y=111;
  arc(x,y,58,0,Math.PI*2,tint+"5c",2);
  for(let i=0;i<60;i++){
    const a=i*Math.PI/30;
    arc(x,y,64,a,a+.036,tint,i%5?2:6);
  }
  for(const side of [-1,1]){
    const px=side<0?23:313;
    for(let j=-10;j<=10;j++){
      const w=j%5 ? 5 : 15;
      box(px-(side>0?w:0),y+6*j,w,1.4,j===0?tint:"#849495");
    }
    const u=x+side*93;
    path([u,y,u+side*17,y-8,u+side*17,y+8],tint);
  }
  c.shadowColor=tint; c.shadowBlur=7;
  if(stage===0){
    arc(x,y-12,17,Math.PI,2*Math.PI,tint,4);
    for(const dx of [-17,17]) box(x+dx-2,y-12,4,10,tint);
    c.strokeStyle=tint; c.lineWidth=4; c.strokeRect(x-28,y-3,56,36);
    box(x-5,y+6,10,10,tint,5); box(x-1.5,y+13,3,10,tint);
  } else if(stage===1) fingerprint(x,y,.85,tint);
  else path([x-31,y,x-10,y+21,x+33,y-24],tint,10);
  c.shadowBlur=0;
  label(["ЗАМКНЕНО","ПЕРЕВІРКА","ВІДЧИНЕНО"][stage],x,204,28,tint,"Menlo","center");
  for(let i=0;i<30;i++)box(19+i*10,231,7,4,i<8||stage===2?tint:tint+"45");
  for(let i=0;i<248;i+=3)box(0,i,336,1,"#040f1836");
  path([0,0,239,0,91,248,0,248],"#d4edff0b");
  c.restore();
}
const pixels=c.getImageData(0,0,768,768);
for(let i=0;i<pixels.data.length;i+=4){
  const grain=(random()+random()-1)*(i/4%768<404?18:6);
  for(let k=0;k<3;k++)pixels.data[i+k]+=grain;
}
c.putImageData(pixels,0,0);
writeFileSync("public/3d-models/obrii/reader.webp",canvas.toBuffer("image/webp",76));
