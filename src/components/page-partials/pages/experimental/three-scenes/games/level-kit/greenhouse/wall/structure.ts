import {
  Quaternion, BoxGeometry, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, Float32BufferAttribute,
  TubeGeometry, Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Vec3 } from "../../level.types";
import { randomSequence } from "../geometry";

const iron = "#495050", edge = "#767567", black = "#202526", ochre = "#9e7546", rust = "#804b33";
const up = new Vector3(0,1,0);

// All trim shares the same metal finish. UVs use metres so a small clamp
// shows a different patch of the same paint instead of a miniature texture.
export function structure(mission=false) {
  const parts: BufferGeometry[] = [];
  const rotation = new Quaternion();
  const rand = randomSequence(907);
  function add(g: BufferGeometry, color: string) {
    const c = new Color(color);
    const {uv} = g.attributes;
    const colors = new Float32Array(uv.count*3);
    const x=rand(), y=rand();
    for(let i=0;i<uv.count;i++) {
      uv.setXY(i,uv.getX(i)+x,uv.getY(i)+y);
      c.toArray(colors,3*i);
    }
    g.setAttribute("color",new Float32BufferAttribute(colors,3));
    parts.push(g);
  }
  function box(color:string,x:number,y:number,z:number,w:number,h:number,d:number,tilt=0) {
    const g = new BoxGeometry(w,h,d);
    const uv = g.attributes.uv;
    for(let i=0;i<uv.count;i++) {
      uv.setXY(i,uv.getX(i)*(i<8 ? d : w),uv.getY(i)*(i>=8 && i<16 ? d : h));
    }
    add(g.rotateZ(tilt).translate(x,y,z),color);
  }
  function pipe(color:string,a:Vec3,b:Vec3,r:number,n=16) {
    const axis = new Vector3(...b).sub(new Vector3(...a));
    const len = axis.length();
    const g = new CylinderGeometry(r,r,len,n);
    const uv = g.attributes.uv;
    for (let i=0;i<uv.count;i++) uv.setXY(i,uv.getX(i)*6.28*r,uv.getY(i)*len);
    const center = axis.clone().multiplyScalar(.5).add(new Vector3(...a));
    add(g.applyQuaternion(rotation.setFromUnitVectors(up,axis.normalize())).translate(...center.toArray()),color);
  }
  function bolt(x:number,y:number,z:number,r=.035) {
    pipe(black,[x,y,z],[x,y,z+.012],r*1.43,10);
    pipe(edge,[x,y,z+.012],[x,y,z+.046],r,6);
  }

  // The mission supplies the moving shutter and its sign.
  if (!mission) {
    box(black,0,1.99,.025,3.22,3.98,.046);
    for(let j=0;j<15;j++) {
      const y=.147+j*.261;
      box(j%3===0?"#434844":"#494c47",0,y,.085,3.06,.248,.075);
      box("#68665a",0,y+.105,.126,3.05,.019,.022);
      box("#2d3332",0,y-.092,.12,3.02,.028,.02);
      for(const s of [-1,1]) bolt(s*1.398,y,.123,.019);
  }
  }
  for (const s of [-1,1]) {
    const x=s*1.67;
    box(black,x,2.04,.13,.445,4.08,.26);
    box(ochre,x,2,.255,.319,4,.193);
    box(edge,x+s*.175,2,.25,.035,4,.217);
    for (const y of [.22,.41,1.62,2.8,3.64,3.88]) bolt(x,y,.352);
    for(let j=0;j<5;j++) box(black,x,.77+j*.17,.356,.357,.077,.006,-s*.47);
    box(iron,x,.19,.22,.49,.38,.48);
    box(edge,x,.39,.22,.505,.038,.49);
    for (let i=0;i<36;i++) box(i%3?rust:edge,x+s*(.13+rand()*.021),.5+rand()*3.4,.355,.015,.005+rand()*.095,.006);
  }
  box(black,0,4.013,.237,3.88,.23,.5);
  box(iron,0,4.077,.36,3.98,.16,.31);
  if (!mission) {
    box(black,0,2.585,.157,2.61,.518,.105);
    for (const x of [-1.235,1.235]) {
      box(ochre,x,2.58,.214,.075,.45,.02);
      for(const y of [2.39,2.78]) bolt(x,y,.223,.018);
  }

  }
  for (const s of [-1,1]) {
    const x = s*4.78;
    box(black,x,2.5,.152,.331,5,.31);
    box(iron,x,2.5,.338,.423,5,.075);
    box(edge,x-s*.19,2.5,.38,.018,5,.016);
    for(let i=0;i<8;i++) bolt(x,.31+i*.612,.38);
    box(iron,s*3.35,.046,.031,2.97,.09,.066);
    // Profile around a recessed floor drain.
    box(black,s*2.95,.007,.85,2.1,.012,.24);
    for(const z of [.73,.97]) box(iron,s*2.95,.014,z,2.12,.018,.032);
    for(let i=0;i<55;i++) box(iron,s*(1.935+i*.0376),.013,.85,.013,.012,.21);
  }
  for (const s of [-1,1]) {
    box(iron,s*4.87,4.92,5,.26,.16,10);
    box(black,s*4.965,1.392,5,.07,.072,10);
    for (const z of [2.2,5.4,8.7]) {
      box(iron,s*4.927,2.5,z,.145,5,.215);
      box(edge,s*4.85,2.5,z,.031,5,.253);
    }
  }
  // Service feeds, pipe couplings and two bundles bending down around the door.
  pipe(iron,[-5,4.12,.36],[5,4.12,.36],.207,32);
  pipe(black,[-5,4.54,.275],[5,4.54,.275],.097);
  for (const x of [-4.12,-3.28,-1.75,.67,2.47,3.93]) {
    pipe(black,[x-.097,4.12,.36],[x+.097,4.12,.36],.268,32);
    for (const dx of [-.08,.08]) pipe(edge,[x+dx-.017,4.12,.36],[x+dx+.017,4.12,.36],.278,32);
    pipe(rust,[x-.014,4.12,.36],[x+.014,4.12,.36],.27);
    box(iron,x,4.34,.22,.125,.6,.179);
  }
  for (const s of [-1,1]) {
    for (let i=0;i<3;i++){
      const x=s*(2.041+.088*i), y=3.68-i*.09;
      const curve=new CatmullRomCurve3([[s*5,y,.078],[s*2.64,y,.078],[x+s*.18,y-.029,.078],
        [x+s*.034,y-.17,.078],[x,y-.72,.078],[x,0,.078]].map(([a,b,c])=>new Vector3(a,b,c)));
      add(new TubeGeometry(curve,44,.033,8,false), i===1?rust:black);
    }
    for(const y of [.53,1.77,2.98]) {
      box(iron,s*2.13,y,.121,.38,.067,.039);
      bolt(s*2.13,y,.143,.021);
    }
  }
  for (const z of [1.5,4.9,8.6]) {
    box(black,0,4.83,z,10,.3,.13);
    box(iron,0,4.66,z,10,.046,.36);
  }
  for(const x of [-2.8,-2.17,3.5]) {
    const r=x===-2.8?.236:.124;
    pipe(iron,[x,4.33,.5],[x,4.33,10],r,24);
    for (const z of [1.5,4.9,8.6]) {
      pipe(edge,[x,4.33,z-.064],[x,4.33,z+.064],r+.032);
      box(black,x,4.5,z,.07,.35,.09);
    }
  }
  // The cold end of the room, opposite the shutter.
  for (const x of [.37,1.08,1.79,2.5]) box(iron,x,3.44,9.855,.056,1.57,.09);
  for (const y of [2.71,3.44,4.17]) box(iron,1.435,y,9.85,2.24,.06,.1);
  for (const x of [.265,2.605]) box(black,x,3.44,9.88,.15,1.76,.24);
  for (const y of [2.62,4.26]) box(black,1.435,y,9.85,2.46,.16,.31);
  box(iron,1.435,2.55,9.78,2.57,.1,.44);
  // A large return pipe with welded elbows and pairs of bolted flanges.
  const elbow = new CatmullRomCurve3([[-4.55,1.21,.2],[-4.55,1.21,5],[-4.55,1.21,8.47],
    [-4.55,1.27,8.88],[-4.55,1.57,9.06],[-4.55,2.2,9.06],[-4.55,4.9,9.06]]
    .map(([x,y,z])=>new Vector3(x,y,z)));
  const bend = new TubeGeometry(elbow,74,.219,24,false);
  const uv = bend.attributes.uv;
  for(let i=0;i<uv.count;i++) uv.setXY(i,uv.getX(i)*12,uv.getY(i)*1.4);
  add(bend,"#644c3c");
  for (const z of [1.62,3.77,5.3,7.82,8.45]) {
    box(black,-4.76,1.21,z,.52,.16,.12);
    pipe(black,[-4.55,1.21,z-.075],[-4.55,1.21,z+.075],.285);
    for(let j=0;j<8;j++) {
      const a=j*Math.PI/4, x=-4.55+.256*Math.cos(a),y=1.21+.256*Math.sin(a);
      pipe(rust,[x,y,z-.1],[x,y,z+.1],.024,6);
    }
  }
  for (const x of [-3.08,-2.84,-1.83,3.88]) {
    pipe(iron,[x,0,9.82],[x,5,9.82],x===-3.08?.13:.066);
    for(const y of [.38,2.31,4.36]) {
      box(black,x,y,9.89,.25,.08,.23);
      pipe(rust,[x,y,9.82],[x,y+.081,9.82],x===-3.08?.162:.084);
    }
  }
  // Play in the mission has real drums here (`barrels.tsx`).
  if (!mission) for (const z of [6.73,8.14]) {
    const x=z<7 ? 3.25 : 3.92;
    pipe("#624335",[x,0,z],[x,1.02,z],.368,36);
    for (const y of [.025,.314,.694,1.01]) pipe(iron,[x,y,z],[x,y+.029,z],.385,36);
    pipe(black,[x,1.018,z],[x,1.028,z],.348,36);
    pipe(rust,[x+.18,1.02,z],[x+.18,1.049,z],.044);
  }
  for (let j=0;j<5;j++) {
    const cable = new CatmullRomCurve3(Array.from({length:9},(_,k) =>
      new Vector3(4.76-j*.018,4.66-Math.sin(Math.PI*k/8)*(1+rand()*.32+j*.4),4.8+k*.625)));
    add(new TubeGeometry(cable,48,.019,6,false),black);
  }
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}
