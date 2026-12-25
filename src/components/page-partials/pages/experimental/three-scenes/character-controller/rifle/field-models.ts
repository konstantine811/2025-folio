import {
  BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, Float32BufferAttribute,
  SphereGeometry, TorusGeometry, TubeGeometry, Vector3,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const steel = "#677477", frame = "#303b40", rubber = "#161e24", brass = "#eba54f", ceramic = "#e0dbbb";
const signal = "#e55828", paint = "#72826a";
export type FieldProp = "flamethrower" | "pistol" | "grenade" | "sword" | "dual";

// One vertex-coloured draw per prop. +Z points along the sight line, with
// the same grip origin as rifle.glb, so carried and displayed items match.
export function fieldGeometry(prop: FieldProp) {
  const pieces: BufferGeometry[] = [];
  function part(geometry: BufferGeometry, tint: string, x: number, y: number, z: number) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (geometry !== g) geometry.dispose();
    const color = new Color(tint);
    const rgb = new Float32Array(g.attributes.position.count*3);
    for (let i=0; i<rgb.length; i+=3) color.toArray(rgb,i);
    g.deleteAttribute("uv");
    g.setAttribute("color",new Float32BufferAttribute(rgb,3));
    pieces.push(g.translate(x,y,z));
  }
  const box = (color: string, x: number,y: number,z: number, w: number,h: number,d: number, pitch=0) =>
    part(new RoundedBoxGeometry(w,h,d,1,.004).rotateX(pitch),color,x,y,z);
  const barrel = (color: string, z: number, r: number, length: number, y=.2125, x=.0015) =>
    part(new CylinderGeometry(r,r,length,16).rotateX(Math.PI/2),color,x,y,z);
  if (prop === "sword" || prop === "dual") {
    // A forged, double-bevel edge around a darker recessed fuller. The origin
    // sits halfway between the two knuckle sockets of the Mixamo grip.
    const short = prop === "dual", length = short ? .85 : 1.21;
    const guard = short ? .108 : .179, base = short ? -.105 : -.18;
    const inset = short ? .053 : .063;
    const handle = (z:number, radius:number, h:number, color:string) =>
      part(new CylinderGeometry(radius,radius,h,10).rotateX(Math.PI/2),color,0,0,z);
    handle((base+guard)/2,.020,guard-base,"#31201a");
    for(let z=base+.012;z<guard-.008;z+=.016) handle(z,.022,.013,"#503629");
    for(const z of [base,base+.026,guard-.022,guard+.012]) handle(z,.035,.014,brass);
    handle(base-.021,.041,.035,frame);
    handle(base-.043,.03,.011,brass);
    box(frame,0,0,guard,.07,.153,.069);
    for(const side of [-1,1]) {
      box(steel,0,side*.101,guard+.015,.044,.131,.036,.32*side);
      box(brass,0,side*.154,guard+.032,.049,.03,.04,.32*side);
      box(brass,side*.035,0,guard,.009,.045,.046);
    }
    const bands = [-1,-.69,-.25,-.14,.14,.25,.69,1];
    const thickness = [0,.011,.016,.011,.011,.016,.011,0];
    const shades = ["#fcf7e9","#aec4ce",steel,"#414959",steel,"#e0e9e9","#ffffff"];
    const sections = [[0,1],[.105,.99],[.15,.82],[.66,.72],[.88,.55],[1,.001]];
    for (let j=0;j<7;j++) {
      const vertices:number[]=[];
      for (const side of [1,-1]) {
        const point = (i:number,k:number) => {
          const [t,w] = sections[i];
          return [side*thickness[k]*(1-t*.75),inset*bands[k]*w,guard+length*t];
        };
        for(let i=1;i<sections.length;i++){
          const a=point(i-1,j), b=point(i-1,j+1), c=point(i,j+1), d=point(i,j);
          vertices.push(...(side>0 ? [...a,...b,...c,...a,...c,...d] : [...a,...d,...c,...a,...c,...b]));
        }
      }
      const g=new BufferGeometry();
      g.setAttribute("position",new Float32BufferAttribute(vertices,3));
      g.computeVertexNormals();
      part(g,shades[j],0,0,0);
    }
  } else if (prop === "grenade") {
    part(new SphereGeometry(.048,12,9).scale(1,1.18,1),paint,0,0,0);
    for (const y of [-.025,0,.025]) part(new CylinderGeometry(y ? .045 : .05,y ? .045 : .05,.006,12),y ? frame : brass,0,y,0);
    part(new CylinderGeometry(.018,.026,.026,12),steel,0,.053,0);
    box(frame,0,.069,.017,.025,.011,.071);
    box(steel,0,.03,.053,.021,.084,.008,-.19);
    part(new TorusGeometry(.017,.0025,5,16).rotateY(Math.PI/2),ceramic,0,.054,-.026);
  } else {
    box(rubber,0,.121,-.145,.037,.122,.05,.275);
    box(frame,0,.064,-.16,.041,.015,.059,.275);
    box(frame,0,.143,-.084,.014,.011,.084);
    box(frame,0,.157,-.05,.014,.037,.01);
    box(steel,0,.16,-.106,.011,.025,.008,-.24);
    if (prop === "pistol") {
      box(frame,0,.172,-.079,.043,.037,.207);
      box(steel,0,.198,-.081,.041,.037,.23);
      box(rubber,0,.217,-.167,.046,.015,.019);
      box(brass,0,.219,.012,.009,.013,.015);
      barrel(rubber,.037,.014,.016,.19);
      for (const side of [-1,1]) {
        box(paint,.018*side,.112,-.151,.006,.078,.043,.275);
        for (let i=0; i<6; i++) box(frame,.021*side,.2,-.175+.008*i,.003,.03,.003,.23);
      }
    } else {
      // Insulated foregrip, ribbed nozzle shroud, twin pressure vessels and braid.
      box(frame,0,.208,-.062,.112,.097,.34);
      box(rubber,0,.2,-.33,.055,.09,.207);
      box(steel,0,.201,-.41,.069,.117,.032);
      barrel(steel,.237,.028,.335);
      barrel(rubber,.13,.047,.149,.165);
      barrel(frame,.345,.05,.19);
      for (let i=0;i<6;i++) barrel(i===4 ? brass : steel,.277+i*.026,.054,.012);
      barrel(brass,.439,.048,.021);
      barrel(rubber,.457,.036,.016);
      barrel(signal,.465,.022,.004);
      for (const side of [-1,1]) {
        const x = .062*side;
        barrel(signal,-.055,.045,.27,.24,x);
        for (const z of [-.189,.079]) part(new SphereGeometry(.044,12,7).scale(1,1,.6),signal,x,.24,z);
        for (const z of [-.15,.038]) barrel(frame,z,.049,.024,.24,x);
        barrel(ceramic,-.007,.046,.014,.24,x);
        const path = new CatmullRomCurve3([new Vector3(x,.24,.094),new Vector3(side*.081,.206,.133),
          new Vector3(side*.076,.195,.245),new Vector3(side*.038,.2,.301)]);
        part(new TubeGeometry(path,12,.009,6,false),rubber,0,0,0);
      }
      box(steel,0,.274,-.047,.032,.025,.215);
      box(brass,0,.293,.038,.017,.017,.024);
    }
  }
  const result = mergeGeometries(pieces)!;
  pieces.forEach(g=>g.dispose());
  return result;
}
