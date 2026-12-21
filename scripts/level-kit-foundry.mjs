// node scripts/level-kit-foundry.mjs — metres, +Z out of the gate, pivot at the threshold.
import { mkdirSync } from "node:fs";
import { createCanvas } from "@napi-rs/canvas";
import { BoxGeometry, CylinderGeometry, Color, Vector3, Quaternion, Matrix4, TubeGeometry, CatmullRomCurve3, SphereGeometry } from "three";
import { writeGlb } from "./glb-pack.mjs";

const pi=Math.PI, tau=2*pi, V=(...v)=>new Vector3(...v);
let seed=78321;
const rnd=()=> (seed=seed*16807%2147483647)/2147483647;
const concrete=0x968c82, edge=0xb3a392, steel=0x594f4b, dark=0x383539, black=0x17151a;
const parts=new Map();
let part="Citadel", yaw=0;
const rotate=()=>new Matrix4().makeRotationY(yaw);
const up=V(0,1,0);
function add(g,c,group=part) {
  if(!parts.has(group))parts.set(group,{p:[],n:[],uv:[],c:[],i:[]});
  const b=parts.get(group), base=b.p.length/3;
  const {position:p,normal:n,uv}=g.attributes;
  const tint=new Color(c),grit=0.86+rnd()*.26;
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    b.p.push(x,y,z-23);
    b.n.push(n.getX(i),n.getY(i),n.getZ(i));
    b.uv.push(uv.getX(i),1-uv.getY(i));
    const shade=group==="Citadel"?grit*(.61+.39*Math.min(1,Math.max(0,y/3))):1;
    b.c.push(...tint.toArray().map(v=>Math.round(255*Math.min(1,v*shade))),255);
  }
  for(const i of g.index.array)b.i.push(i+base);
}
function plate(x,y,z,w,h,d,c=concrete,dx=0,dz=0,taper=0,group=part) {
  const g=new BoxGeometry(w,h,d),p=g.attributes.position;
  for(let i=0;i<p.count;i++){
    const k=p.getY(i)/h;
    p.setXYZ(i,p.getX(i)*(1-taper*k)+dx*k,p.getY(i),p.getZ(i)+dz*k);
  }
  g.computeVertexNormals();
  add(g.translate(x,y,z).applyMatrix4(rotate()),c,group);
}
function drum(x,y,z,r,h,c,n=16,top=r,group=part) {
  add(new CylinderGeometry(top,r,h,n).translate(x,y,z).applyMatrix4(rotate()),c,group);
}
function bar(a,b,r,c,group=part){
  const start=V(...a),end=V(...b),dir=end.clone().sub(start);
  const g=new CylinderGeometry(r,r,dir.length(),6);
  const center=start.lerp(end,.5);
  g.applyQuaternion(new Quaternion().setFromUnitVectors(up,dir.normalize())).translate(...center.toArray());
  add(g.applyMatrix4(rotate()),c,group);
}
function light(x,y,z,w,h,d,dx=0,dz=0,group="Amber"){
  plate(x,y,z,w,h,d,0xffffff,dx,dz,0,group);
}
function mast(x,y,z,h){
  drum(x,y+.42,z,.41,.84,steel,8,.23);
  drum(x,y+h*.5,z,.076,h,dark,8,.028);
  for(const k of [.27,.32,.71])drum(x,y+h*k,z,.104,.11,steel,8);
  light(x,y+h,z,.055,.44,.055);
}
// Bent, overlapping armour plates. Leave two sectors empty for the entrance.
drum(0,5.06,0,18.65,.94,steel,64,18.25);
drum(0,5.58,0,16.4,.24,concrete,48);
for(let i=1;i<=22;i++){
  yaw=(i+.5)*tau/24;
  plate(0,2.47,19.25,5.18,5.75,1.08,dark,0,-3.1,.16);
  plate(0,2.6,19.89,5.18,5.62,.32,concrete,0,-3.05,.16);
  plate(0,5.2,18.62,4.8,.45,.46,edge,0,-.24);
  plate(0,.3,21.31,5.52,.55,.38,steel,0,-.3);
  plate(2.49,2.44,19.86,.10,5.25,.46,steel,-.4,-2.85);
  for(const x of [-1.98,1.98]) for(const y of [1,4.8]){
    plate(x,y,21.48-y*.543,.125,.13,.065,dark,0,-.075);
  }
  for(const y of [1.2,4.7])plate(0,y,21.49-y*.543,5.09-(y-2.6)*.14,.038,.044,steel,0,-.022);
  if(i===1 || i===22){
    // Cloth supports are independent of the GPU-deformed fabric.
    plate(i===1?1.47:-1.47,5.61,19.2,2.53,.135,.19,steel);
  }
  if(i%3===1 && i!==1 && i!==22){
    plate(0,3.64,19.6,4.64,1.78,.32,dark,0,-.95);
    for(let j=0;j<5;j++)plate(0,3.03+j*.31,20.16-j*.168,4.52,.11,.26,steel,0,-.06);
    for(const s of [-1,1])plate(2.24*s,3.6,19.88,.17,1.87,.45,edge,0,-1.03);
    light(0,2.7,20.29,3.7,.052,.09);
  }
}
for(let i=0;i<4;i++){
  yaw=pi/4+i*pi/2;
  plate(0,2.94,19.89,4.05,6.55,3.4,steel,0,-3.3,.23);
  plate(0,2.96,21.68,3.6,6.46,.34,edge,0,-3.26,.23);
  for(const s of [-1,1])plate(s*1.88,3,21.94,.23,6.43,.4,concrete,-s*.45,-3.25);
  plate(0,2.05,22.4,1.3,.94,.16,steel,0,-.47);
  for(let j=0;j<3;j++)light(0,1.8+j*.22,22.635-j*.11,1.08,.13,.09,0,-.07);
  mast(.3,6.22,18.25,3.9);
  mast(-.2,6.22,18.25,2.4);
}
yaw=0;
// Deep, open passage with a raised foundation and inset fabrication bays.
plate(0,-.25,10,10,.71,26,steel);
plate(0,2.35,-2.6,10,5,.56,dark);
plate(0,4.9,19.8,10.4,1.24,6.6,steel);
for(const s of [-1,1]){
  plate(s*5.05,2.32,10,.48,4.94,26,dark);
  plate(s*5.68,2.65,20.34,2.37,5.87,5.32,concrete,-s*2.15,0,.29);
  plate(s*5.68,2.56,23.09,2.09,5.58,.4,edge,-s*2.04,0,.29);
  plate(s*4.75,2.48,23.32,.34,5.2,.23,steel,-s*1.9);
  plate(s*5.62,1.82,23.34,.42,2.46,.17,dark,-s*.9);
  light(s*5.62,1.82,23.45,.13,2,.08,-s*.73);
  for(const t of [.2,1.4,3.76,4.9]){
    plate(s*(5.68-(t-2.56)*.365),t,23.296,2.03-(t-2.56)*.104,.033,.04,steel);
    for(const edge of [-1,1])plate(s*(5.68-(t-2.56)*.365+edge*.76),t+.12,23.31,.094,.09,.06,dark);
  }
  plate(s*3.69,2.24,22.55,.4,4.5,.68,dark);
  for(const y of [1.03,3.1])light(s*3.65,y,22.922,.083,1.48,.078);
  plate(s*2.86,.111,10,.25,.028,25.6,black);
}
plate(0,5.09,23.1,8.75,1.07,.58,concrete,0,0,.1);
plate(0,4.6,23.28,7.61,.36,.34,dark);
light(0,4.55,23.49,3.77,.094,.08);
for(const s of [-1,1]){
  for(let i=0;i<5;i++)plate(s*(2.15+i*.25),5.1,23.41,.135,.41,.097,steel,s*.12);
  plate(s*.19,5.155,23.42,.065,.26,.04,0xf5d7a7);
  plate(s*.094,4.98,23.42,.065,.13,.04,0xf5d7a7,s*.19);
}
plate(0,5.037,23.42,.073,.615,.04,0xf5d7a7);
function pod(x,y,z,r,h) {
  for(const sign of [-1,1]){
    const base=y+sign*(h/2-.22);
    drum(x,base,z,r*1.18,.44,dark,12,r*1.1);
    drum(x,base+sign*.14,z,r*1.22,.085,concrete,12);
    drum(x,base-sign*.25,z,r*1.01,.077,0xffffff,16,r*1.01,"Amber");
  }
  drum(x,y,z,r,h-.9,0xffffff,16,r,"Glass");
  for(const side of [-1,1])plate(x+side*r,y,z,.09,h,.13,steel);
  // A suspended, jointed silhouette behind amber glass.
  const sy=h/3.8;
  drum(x,y+.22*sy,z,.15*sy,.8*sy,black,7,.33*sy);
  drum(x,y-.12*sy,z,.21*sy,.21*sy,black,8,.18*sy);
  drum(x,y+.64*sy,z,.105*sy,.2*sy,black,7);
  light(x,y+.88*sy,z+.139*sy,.09*sy,.026,.025);
  add(new SphereGeometry(.17*sy,8,6).scale(.83,1.25,.96).translate(x,y+.86*sy,z).applyMatrix4(rotate()),black);
  for(const s of [-1,1]){
    const elbow=[x+s*.39*sy,y+.12*sy,z-.04],knee=[x+s*.16*sy,y-.61*sy,z+.08];
    bar([x+s*.23*sy,y+.55*sy,z],elbow,.084*sy,black);
    bar(elbow,[x+s*.42*sy,y-.28*sy,z+.12],.064*sy,black);
    bar([x+s*.1*sy,y-.13*sy,z],knee,.104*sy,black);
    bar(knee,[x+s*.12*sy,y-1.12*sy,z-.06],.072*sy,black);
  }
}
for(let j=0;j<7;j++){
  const z=22-j*3.52;
  plate(0,.108,z-1.63,5.3,.012,3.19,j%2?0x514741:0x463f3a);
  plate(0,4.2,z,8.68,.45,.41,black);
  plate(0,4.063,z,4.5,.245,.69,steel);
  for(const x of [-2.38,2.38]){
    plate(x,.121,z-1.63,.029,.014,3.17,edge);
    plate(x,4.41,z-1.71,.3,.33,3.48,dark);
    for(let i=0;i<3;i++)plate(x*.92,.125,z-.15-i*.16,.19,.017,.065,concrete);
  }
  light(0,3.91,z,3.5,.07,.22);
  for(const s of [-1,1]){
    plate(s*3.64,2.01,z,.4,4.18,.44,steel);
    for(const y of [.47,3.43])plate(s*3.64,y,z,.68,.49,.64,concrete);
    plate(s*3.67,.27,z-1.7,.34,.44,3.4,steel);
    plate(s*3.31,3.57,z,.33,.87,.43,concrete,-s*.68);
    light(s*3.42,1.92,z,.06,2.92,.1);
    light(s*2.86,.133,z-1.46,.095,.011,2.2);
    if(j<6)pod(s*4.01,2.01,z-1.72,.66,3.78);
  }
}
pod(0,2.26,-1.2,1.1,4.36);
// Radial busbars, four supports and a broken annular emitter.
for(let i=0;i<4;i++){
  yaw=pi/4+i*pi/2;
  plate(0,7.33,12,1.09,3.57,1.31,steel);
  for(const y of [5.93,8.8])plate(0,y,12,1.44,.58,1.64,concrete);
  plate(0,7.58,12.67,.45,2.9,.14,dark);
  light(0,7.62,12.77,.09,2.44,.06);
  for(let j=-1;j<=1;j++){
    const points=[[j*.24,8.65,11.68],[j*.29,6.7+j*.27,8],[j*.29,7+j*.24,5.1],[j*.37,8.46,2.25]];
    add(new TubeGeometry(new CatmullRomCurve3(points.map(p=>V(...p))),14,.09+j*.018,6).applyMatrix4(rotate()),black);
  }
}
for(let i=2;i<62;i++){
  yaw=(i+.5)*tau/64;
  plate(0,9.46,12,1.226,1.22,1.54,steel);
  plate(0,9.52,12.82,1.235,1.04,.18,concrete);
  plate(0,8.83,12,1.2,.14,1.68,dark);
  light(0,8.74,12.43,1.13,.057,.115,0,0,"Pulse");
  if(i%4===2){
    plate(0,9.4,12,.135,1.47,2.03,dark);
    light(0,9.45,13.03,.073,.8,.06,0,0,"Pulse");
  }
}
yaw=0;
drum(0,6,0,3.87,.78,dark,32,3.52);
drum(0,9.28,0,2.79,.44,steel,32);
drum(0,9.54,0,2.23,.13,0xffffff,32,2.23,"Pulse");
for(let i=0;i<8;i++){
  yaw=i*pi/4;
  pod(0,7.75,1.87,.69,3.92);
}
// Cloaks with a scalloped silhouette, fluted folds and free hanging tatters.
yaw=0;
part="Mother";
const rings=[[0,.13],[.18,.32],[.65,.46],[1.32,.61],[1.73,.94],[3.18,1.13],[4.44,1.28],[5.06,1.04],[5.51,.6],[6.6,.27]];
const wrap=new CylinderGeometry(1,1,1,48,rings.length-1,true);
const pos=wrap.attributes.position;
for(let i=0;i<pos.count;i++){
  const row=Math.floor(i/49),a=i%49*tau/48;
  const [down,r]=rings[row],fold=.094*Math.sin(11*a+down*.38)+.061*Math.cos(7*a-down*.43);
  const radius=r*(1+fold);
  pos.setXYZ(i,Math.sin(a)*radius+.03*down,17.12-down-(row>5?rnd()*(row-5)*.36:0),Math.cos(a)*radius);
}
wrap.computeVertexNormals();
add(wrap,0x231c1c);
add(new SphereGeometry(.45,14,10).scale(.84,1.5,.84).translate(.01,16.41,.16),0x0a090c);
add(new SphereGeometry(.09,8,8).scale(.7,4,1).translate(.005,16.6,.535),0xffffff,"Eye");
for(let i=0;i<23;i++){
  const a=rnd()*tau;
  const end=9.68+rnd()*2.6;
  const x=Math.sin(a),z=Math.cos(a);
  const path=[[.86*x,15.13,.86*z],[1.1*x,13.74,1.14*z],[1.38*x,12.53,1.35*z],[1.36*x+.28,end,1.3*z]];
  add(new TubeGeometry(new CatmullRomCurve3(path.map(p=>V(...p))),9,.025+rnd()*.052,4),0x271f1f);
}

// Smaller sentinels share the Mother's two batches and floating motion.
for (const side of [-1,1]){
  const veil=new CylinderGeometry(1,1,1,18,9,true), p=veil.attributes.position;
  for(let i=0;i<p.count;i++){
    const k=Math.floor(i/19),a=i%19*tau/18;
    const r=rings[k][1]*.51*(1+.096*Math.cos(a*8));
    p.setXYZ(i,side*15.25+Math.sin(a)*r,12.96-rings[k][0]*.61-(k>6?rnd()*.63:0),1+Math.cos(a)*r);
  }
  veil.computeVertexNormals();
  add(veil,0x231c1c);
  add(new SphereGeometry(.063,8,6).scale(1,3,1).translate(side*15.25,12.59,1.28),0xffffff,"Eye");
}
// A single weathered panel tile, shared across the whole shell.
const canvas=createCanvas(512,512),ctx=canvas.getContext("2d");
const pixels=ctx.createImageData(512,512);
for(let i=0;i<512*512;i++){
  const x=i%512,y=i>>9,edgeDist=Math.min(x,y,511-x,511-y);
  const noise=209+35*rnd()+7*Math.sin(x*.091+Math.sin(y*.012))+6*Math.cos(y*.038+x*.014);
  const tone=noise-(edgeDist<3?110:edgeDist<6?-30:34*Math.exp(-edgeDist/21));
  pixels.data.set([tone,tone,tone,255],4*i);
}
ctx.putImageData(pixels,0,0);
for(let i=0;i<3300;i++){
  const x=rnd()*512,y=rnd()*512;
  ctx.fillStyle=rnd()>.65?"#ffffff36":"#351b1050";
  ctx.fillRect(x,y,.2+rnd()*2,.6+rnd()**7*29);
}
for(const x of [19,493])for(const y of [19,493]){
  ctx.fillStyle="#3e342f";ctx.beginPath();ctx.arc(x,y,4,0,tau);ctx.fill();
  ctx.fillStyle="#968c80";ctx.fillRect(x-2,y-2,4,3);
}
const tile=canvas.toBuffer("image/jpeg",.87);
const doc={asset:{version:"2.0",generator:"Level Kit / Foundry"},scene:0,scenes:[{nodes:[]}],
  meshes:[],nodes:[],materials:[],accessors:[],buffers:[{}],bufferViews:[],
  textures:[{source:0}],images:[{mimeType:"image/jpeg",bufferView:0}]};
const views=[tile];doc.bufferViews.push({buffer:0});
function attr(values,type,componentType,size,normalized=false){
  const index=doc.accessors.length;
  const view=views.push(Buffer.from(values.buffer))-1;
  doc.bufferViews.push({buffer:0});
  const acc={bufferView:view,componentType,count:values.length/size,type,normalized};
  if(type==="VEC3"&&componentType===5126){
    acc.min=[Infinity,Infinity,Infinity];acc.max=[-Infinity,-Infinity,-Infinity];
    values.forEach((v,i)=>{const a=i%3;acc.min[a]=Math.min(v,acc.min[a]);acc.max[a]=Math.max(v,acc.max[a]);});
  }
  doc.accessors.push(acc);
  return index;
}
let tris=0;
for(const [name,b] of parts){
  const k=doc.nodes.length,glass=name==="Glass",lit=["Amber","Pulse","Eye"].includes(name);
  const mat={name,pbrMetallicRoughness:{metallicFactor:.15,roughnessFactor:.85}};
  if(name==="Citadel")mat.pbrMetallicRoughness.baseColorTexture={index:0};
  if(lit){
    mat.emissiveFactor=[1,.25,.025];
    mat.pbrMetallicRoughness.baseColorFactor=[1,.23,.015,1];
  }
  if(glass){
    mat.alphaMode="BLEND";mat.doubleSided=true;
    mat.pbrMetallicRoughness.baseColorFactor=[1,.18,.015,.19];
    mat.emissiveFactor=[1,.145,.003];
  }
  if(name==="Mother")mat.doubleSided=true;
  doc.materials.push(mat);
  doc.scenes[0].nodes.push(k);doc.nodes.push({mesh:k,name});
  const attributes={POSITION:attr(new Float32Array(b.p),"VEC3",5126,3),
    NORMAL:attr(new Float32Array(b.n),"VEC3",5126,3),
    COLOR_0:attr(new Uint8Array(b.c),"VEC4",5121,4,true)};
  if(name==="Citadel")attributes.TEXCOORD_0=attr(new Uint16Array(b.uv.map(v=>Math.round(v*65535))),"VEC2",5123,2,true);
  const big=b.p.length/3>65535;
  const indices=attr(big?new Uint32Array(b.i):new Uint16Array(b.i),"SCALAR",big?5125:5123,1);
  doc.meshes.push({name,primitives:[{attributes,indices,material:k}]});
  tris+=b.i.length/3;
}
mkdirSync("public/3d-models/foundry",{recursive:true});
const bytes=writeGlb("public/3d-models/foundry/foundry.glb",doc,views);
console.log({tris,bytes,meshes:parts.size});
