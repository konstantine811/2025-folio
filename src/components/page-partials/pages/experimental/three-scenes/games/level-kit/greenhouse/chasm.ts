import { BufferGeometry, Euler, Float32BufferAttribute, Matrix4, Quaternion, Vector3 } from "three";
import type { Vec3 } from "../level.types";
import { randomSequence } from "./geometry";

/** The gorge around the lift, in the shaft landmark's local frame: metres from
 * the axis of the car, y above the lower landing. It runs along x, past the
 * hall on one side and into the mist on the other. */
export const GORGE = { length:66, width:17, floor:8.1, roof:66.5 };
const tau=2*Math.PI;

const hash=(x:number,y:number,z:number)=>{
  let h=Math.imul(x,374761393)+Math.imul(y,668265263)+Math.imul(z,2147483647);
  h=Math.imul(h^(h>>>13),1274126177);
  return ((h^(h>>>16))>>>0)/4294967296;
};
const ease=(t:number)=>t*t*(3-2*t), mix=(a:number,b:number,t:number)=>a+(b-a)*t;
/** Smooth value noise, -1 to 1. */
function noise(x:number,y:number,z:number) {
  const i=Math.floor(x),j=Math.floor(y),k=Math.floor(z),u=ease(x-i),v=ease(y-j),w=ease(z-k);
  const row=(b:number,c:number)=>mix(hash(i,j+b,k+c),hash(i+1,j+b,k+c),u);
  return 2*mix(mix(row(0,0),row(1,0),v),mix(row(0,1),row(1,1),v),w)-1;
}

/** Eroded limbs of rock, all in one indexed mesh with smooth normals. */
class Dripstone {
  private points:number[]=[];
  private index:number[]=[];
  /** Sweep a rough oval along a path. `size` gives the half height and half depth. */
  sweep(path:(t:number)=>Vector3,size:(t:number)=>readonly [number,number],steps:number,sides:number,rough:number,closed=false) {
    const base=this.points.length/3, up=new Vector3(), side=new Vector3(), along=new Vector3();
    for(let i=0;i<=steps;i++) {
      const t=i/steps, p=path(t), [h,d]=size(t);
      along.copy(path(closed ? t+.001 : Math.min(1,t+.001))).sub(path(closed ? t-.001 : Math.max(0,t-.001))).normalize();
      side.set(Math.abs(along.x)>.9 ? 0 : 1,0,Math.abs(along.x)>.9 ? 1 : 0).addScaledVector(along,-(Math.abs(along.x)>.9 ? along.z : along.x)).normalize();
      up.crossVectors(along,side);
      for(let j=0;j<sides;j++) {
        const a=j*tau/sides, c=Math.cos(a), s=Math.sin(a);
        const x=p.x+up.x*h*c+side.x*d*s, y=p.y+up.y*h*c+side.y*d*s, z=p.z+up.z*h*c+side.z*d*s;
        // Water ran down it, so the grooves are long upright and narrow across.
        const n=noise(x*.31,y*.13,z*.31)+.55*noise(x*.83+9,y*.26,z*.83)+.3*noise(x*1.9,y*.7,z*1.9+5);
        // Harder beds stand out as ledges, softer ones wear back between them.
        const bed=noise(y*.9+x*.06,z*.05,3), k=1+rough*(n+.7*Math.sign(bed)*Math.abs(bed)**.4+.22*noise(x*3.1,y*1.7,z*3.1));
        this.points.push(p.x+(x-p.x)*k,Math.max(GORGE.floor,p.y+(y-p.y)*k),p.z+(z-p.z)*k);
      }
    }
    for(let i=0;i<steps;i++) for(let j=0;j<sides;j++) {
      const a=base+i*sides+j,b=base+i*sides+(j+1)%sides,c=a+sides,d=b+sides;
      this.index.push(a,c,b,b,c,d);
    }
  }
  /** Flat ground or roof with a square hole for the car. */
  plate(y:number,hole:number,x:number,z:number) {
    const n=48, at=(k:number,w:number,d:number):Vec3=>{
      const a=k*tau/n, r=1/Math.max(Math.abs(Math.cos(a))/w,Math.abs(Math.sin(a))/d);
      return [r*Math.cos(a),y,r*Math.sin(a)];
    };
    for(let i=0;i<n;i++) this.quad(at(i+1,hole,hole),at(i,hole,hole),at(i,x,z),at(i+1,x,z));
  }
  drip(x:number,y:number,z:number,length:number,radius:number) {
    this.sweep(t=>new Vector3(x+.3*Math.sin(t*3+x),y-length*t,z),t=>[radius*(1-t)**1.4+.02,radius*(1-t)**1.4+.02],7,7,.25);
  }
  quad(a:Vec3,b:Vec3,c:Vec3,d:Vec3) {
    const n=this.points.length/3;
    this.points.push(...a,...b,...c,...d);
    this.index.push(n,n+1,n+2,n,n+2,n+3);
  }
  build() {
    const g=new BufferGeometry();
    g.setAttribute("position",new Float32BufferAttribute(this.points,3));
    g.setIndex(this.index);
    g.computeVertexNormals();
    return g;
  }
}

// Great round breaches recede one behind another, as on the author's reference.
const gates=[ // distance along the gorge, height, sideways, radius
  [23,45,2,7.4],[37,25,-3,8.6],[54,50,3,10],[-27,31,-1,8.8],[-47,49,3,10],
] as const;
const bridges=[[14,58.5,3.1],[31,62,3.6],[-15,52,2.6],[-36,60,3.4],[45,12,2.6]] as const;

/** The bright mist behind the rock. Its roof hangs just under the lagoon and
 * hides the surface world, which would otherwise show from below. */
export function openAir() {
  const m=new Dripstone(), x=GORGE.length+11, z=GORGE.width+19, lo=GORGE.floor-.1, hi=GORGE.roof;
  m.plate(hi,3.95,x,z);
  for(const s of [-1,1]) {
    m.quad([-x,lo,s*z],[x,lo,s*z],[x,hi,s*z],[-x,hi,s*z]);
    m.quad([s*x,lo,-z],[s*x,lo,z],[s*x,hi,z],[s*x,hi,-z]);
  }
  return m.build();
}

/** Arches, bridges, dripstone and cables. */
export function chasm() {
  const m=new Dripstone(), rand=randomSequence(9307), { width,floor }=GORGE;
  for(const [x,y,z,r] of gates) {
    m.sweep(t=>new Vector3(x+.7*Math.sin(t*tau*2),y+(r+2.2)*Math.sin(t*tau),z+(r+2.2)*Math.cos(t*tau)),
      t=>[2.3+.8*Math.abs(Math.cos(t*tau)),2.4],150,24,.2,true);
    // Shoulders tie the breach into both walls, thicker below than above.
    for(const s of [-1,1]) for(const [lift,thick] of [[-.45,4.2],[.5,2.7]]) {
      const from=new Vector3(x,y+(r+3)*lift,z+s*(r+2)*Math.sqrt(1-lift*lift)), to=new Vector3(x+2,y+(r+3)*lift*1.7,s*(width+9));
      m.sweep(t=>from.clone().lerp(to,t),t=>[thick*(1+t*.7),2.3+t*1.6],34,22,.22);
    }
    for(let i=0;i<13;i++) {
      const a=Math.PI*(1.12+.76*rand());
      m.drip(x+rand()*2-1,y+(r+3.6)*Math.sin(a),z+(r+3.4)*Math.cos(a),2+rand()*rand()*13,.3+rand()*.6);
    }
  }
  for(const [x,y,h] of bridges) {
    m.sweep(t=>new Vector3(x+1.6*Math.sin(t*5),y+2.6*Math.sin(t*Math.PI),(2*t-1)*(width+9)),t=>[h*(1+.6*(2*t-1)**2),h*1.3],100,24,.2);
    for(let i=0;i<12;i++) {
      const z=(rand()*2-1)*width;
      m.drip(x+rand()*3-1.5,y+2.2-h*.9,z,1.5+rand()*rand()*12,.24+rand()*.5);
    }
  }
  // Lone fins stand off the walls and give the eye a scale to measure by.
  for(const [x,z,r,top] of [[17,-10,1.7,37],[-19,11,2,30],[33,11,2.4,46],[-34,-11,2.3,52],[49,-8,2.6,34],[-52,8,3,40]])
    m.sweep(t=>new Vector3(x+Math.sin(t*4+z)*.8,floor+(top-floor)*t,z+Math.sin(t*3)*.7),t=>[r*(1.5-t*.95),r*(1.4-t*.85)],70,18,.24);
  // Cables. Their slant leads the eye to the opening.
  for(let i=0;i<26;i++) {
    const x=(i%2 ? 1 : -1)*(7+rand()*38), z=(rand()*2-1)*11, lean=(rand()-.5)*9, bottom=rand()<.4 ? floor : 14+rand()*28;
    const a=new Vector3(x,GORGE.roof,z), b=new Vector3(x+lean,bottom,z+lean*.3), r=.035+rand()*.04+Math.abs(x)*.0012;
    m.sweep(t=>a.clone().lerp(b,t),()=>[r,r],1,5,0);
  }
  // The pit floor around the square landing.
  m.plate(floor,3.55,GORGE.length+11,width+19);
  return m.build();
}

export type Scan="blocks"|"crag"|"blocks_far"|"crag_far";
/** Where each rock scan stands. Those near the car keep their detail and the
 * rest use a sixth of it: nobody ever comes closer than the car. */
export function outcrops() {
  const rand=randomSequence(4127), sets:Record<Scan,Matrix4[]>={ blocks:[],crag:[],blocks_far:[],crag_far:[] };
  const turn=new Quaternion();
  const put=(kind:"blocks"|"crag",p:Vec3,yaw:number,scale:Vec3,pitch=0,roll=0)=>{
    const far=Math.hypot(p[0],p[2])>27;
    sets[(far ? kind+"_far" : kind) as Scan].push(new Matrix4().compose(new Vector3(...p),turn.setFromEuler(new Euler(pitch,yaw,roll,"YXZ")),new Vector3(...scale)));
  };
  for(const s of [-1,1]) for(let x=-66;x<=66;x+=12) {
    const recess=rand()*4+Math.abs(x)*.05, column=x+rand()*4-2;
    for(let y=11;y<74;) {
      const blocks=rand()<(y<30 ? .55 : .25), w=17+rand()*6, h=blocks ? w*.95 : w*1.25;
      put(blocks ? "blocks" : "crag",[column+rand()*3-1.5,y+h*.18,s*(GORGE.width+4.4+recess+rand()*2)],
        (s>0 ? Math.PI : 0)+(rand()-.5)*.7,[w,h,w*(blocks ? .9 : 1.05)],0,(rand()-.5)*.16);
      y+=h*(blocks ? .5 : .78);
    }
  }
  // Dark buttresses frame both ends of the view.
  for(const [x,z,w,h,y] of [[10,-13.5,9,40,26],[11,14,8,34,24],[-12,-14,9,38,25],[-10.5,14.5,8,46,33],[22,-15,11,54,38],[-24,15,12,56,36]])
    put("crag",[x,y,z],z>0 ? Math.PI : 0,[w,h,w*1.1],0,(rand()-.5)*.1);
  // Boulders on the pit floor.
  for(let i=0;i<22;i++) {
    const a=rand()*tau, r=8.5+rand()*rand()*30, w=4+rand()*5;
    put("blocks",[r*Math.cos(a),GORGE.floor+w*.1,Math.max(-15,Math.min(15,r*Math.sin(a)))],Math.atan2(-Math.cos(a),-Math.sin(a))+rand()-.5,[w,w,w],-.25);
  }
  // The far ends, all but lost in the mist.
  for(const s of [-1,1]) for(let z=-22;z<=22;z+=15) for(const y of [18,40])
    put("crag",[s*(GORGE.length+3+rand()*5),y,z],-s*Math.PI/2,[21,30,18]);
  return sets;
}

/** The workers of the station. x, height of the knot, z, length of rope, way of hanging. */
export const HANGED:readonly (readonly [number,number,number,number,"hanged"|"caught"])[]=[
  [7.4,14.5,-2.6,30,"hanged"],[8.8,17.2,1.9,36,"hanged"],[-7.2,22.5,-3.4,26,"hanged"],[14.5,24.5,-3.2,41,"caught"],
  [7,31.5,3.1,24,"hanged"],[-8.6,35.5,2.5,15,"hanged"],[11.5,38,-1.2,19,"hanged"],[13.2,39.2,.9,20,"hanged"],
  [-7.8,45,-2.2,21,"caught"],[7.3,50.5,-3,17,"hanged"],[-10.5,53.5,3.4,14,"hanged"],
  [19,30,3.4,29,"hanged"],[21.5,33,4.8,26,"hanged"],[-17,27,1.5,23,"hanged"],[-20,41,-4,24,"hanged"],[28,37,-6,29,"caught"],[31,19,2,40,"hanged"],
];
