import type { LevelObject, Vec3 } from "../level.types";
import { JAMB, TUNNEL } from "./crawlway";
import { type Batch, randomSequence } from "./geometry";

// The throat flares at the base. Break up its upper corners above the
// crawler's shoulders, keeping both elbow lanes clear at floor level.
export function burrow(m: Batch, o: LevelObject) {
  const [w,h,d]=o.scale, floor=-h/2, lip=d/2+TUNNEL, half=w/2-JAMB;
  const rand=randomSequence(o.position[2]>26 ? 323 : 944);
  const stone=["#786b59","#665c52","#51483f","#918470","#514e49"];
  const rock=()=>stone[Math.floor(rand()*stone.length)];
  const rim:Vec3[]=[], fracture:Vec3[]=[], edge:Vec3[]=[], throat:Vec3[]=[];
  const n=34;
  for (let i=0;i<=n;i++) {
    const a=i*Math.PI/n, u=Math.cos(a), v=Math.sin(a);
    const r=1/Math.pow((Math.abs(u)/half)**2.6+(v/h)**2.6,1/2.6);
    const point=(radius:number,z:number):Vec3=>[u*radius,floor+v*radius,z];
    rim.push(point(r+rand()*.235,lip-.54+rand()*.5));
    fracture.push(point(r+.21+rand()*.32,lip-.25-rand()*.68));
    edge.push(point(r+.63+rand()*.65,-d/2+.035));
    throat.push(point(r+.13*rand(),d/2+.04));
  }
  for(let i=0;i<n;i++) {
    const j=i+1;
    m.face("#211819",throat[i],rim[i],rim[j],throat[j]);
    m.face(rock(),rim[i],fracture[i],fracture[j]);
    m.face(rock(),rim[i],fracture[j],rim[j]);
    m.face(rock(),fracture[i],edge[i],edge[j],fracture[j]);
    const [rx,ry,rz]=rim[i];
    if(i%3) m.oval("#46382c",[rx,ry,rz],[.10+rand()*.18,.08+rand()*.12,.23]);
    const [x,y,z]=fracture[i];
    m.oval(rock(),[x,y,z],[.16+rand()*.18,.11+rand()*.22,.17+rand()*.19]);
    if(i%4===1) {
      const [ex,ey,ez]=edge[i];
      const tip:Vec3=[ex*1.36,ey+(ey-floor)*.25,ez+.01];
      m.face("#191615",[ex,ey,ez+.015],[ex+.042,ey+.057,ez+.015],tip);
    }
  }
  m.box("#241919",0,floor+.01,d/2+TUNNEL/2,w,.02,TUNNEL);
  for(const s of [-1,1]) {
    // Bent rebar with the severed ends turned away from the crawler.
    for(let i=0;i<4;i++) {
      const y=floor+.23+rand()*1.27, x=s*(half+.17+rand()*.15);
      const end:Vec3=[x,y,lip+.06];
      m.tube("#492e21",[x+s*.17,y-.1,lip-.82],end,.025);
      m.tube("#684331",end,[x+s*.24,y+.24*rand(),lip+.42],.024);
    }
    for(let i=0;i<74;i++) {
      const r=.035+rand()**3*.28, x=s*(half+.1+rand()*1.47);
      m.oval(rock(),[x,floor+r*.21,lip-.46+rand()**2*2.28],[r,r*.59,r*(.6+rand())]);
    }
    for(let i=0;i<4;i++) {
      const x=s*(.3+i*.066), end=lip+.65+rand()*.67;
      m.face("#5c0c09",[x,floor+.026,lip-.62],[x+s*.16,floor+.026,end],[x+.035,floor+.026,lip-.62]);
    }
    for(let i=0;i<22;i++)
      m.oval("#5d140d",[s*(.14+rand()*.82),floor+.022,lip+rand()*1.7],[.016+rand()*.066,.008,.028+rand()*.12]);
  }
}
