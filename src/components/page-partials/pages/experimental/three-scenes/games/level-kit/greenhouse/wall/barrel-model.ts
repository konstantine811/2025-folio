import {
  BufferAttribute, BufferGeometry, CanvasTexture, CylinderGeometry, DoubleSide, DynamicDrawUsage, FrontSide, InstancedMesh, LatheGeometry, Matrix4,
  Vector2,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { MeshStandardNodeMaterial } from "three/webgpu";
import { float, hash, instanceIndex, mix, positionGeometry, smoothstep, texture, uv, varying, vec2, vec3 } from "three/tsl";
import { randomSequence } from "../geometry";
import type { Tiles } from "./tiles";

export const DRUM={ radius:.31, height:.92 };

// Rolled hoops and a sunken lid from one profile. `torn` opens it like a can.
function shell(torn:boolean) {
  const { radius:r,height:h }=DRUM, profile:Vector2[]=[];
  const point=(x:number,y:number)=>profile.push(new Vector2(x,y-h/2));
  point(.001,.02); point(r-.03,.02); point(r-.016,0); point(r+.006,.004); point(r+.006,.024); point(r-.008,.034);
  for (const y of [.31,.61]) { point(r-.008,y-.03); point(r+.014,y-.012); point(r+.014,y+.012); point(r-.008,y+.03); }
  point(r-.008,h-.034); point(r+.006,h-.024); point(r+.006,h-.004); point(r-.016,h);
  if (!torn) { point(r-.026,h-.018); point(.001,h-.018); }
  const g=new LatheGeometry(profile,30), p=g.attributes.position, rand=randomSequence(torn ? 12 : 31);
  const dents=Array.from({length:torn ? 7 : 4},()=>({ a:rand()*6.28,y:(rand()-.5)*h*.75,d:(torn ? .09 : .022)*(.5+rand()),s:torn ? .2 : .13 }));
  for (let i=0;i<p.count;i++) {
    let x=p.getX(i), y=p.getY(i), z=p.getZ(i);
    const a=Math.atan2(z,x), q=Math.hypot(x,z);
    if (q>.2) for (const b of dents) {
      const da=Math.atan2(Math.sin(a-b.a),Math.cos(a-b.a))*q, k=b.d*Math.exp(-(da*da+(y-b.y)**2)/(b.s*b.s));
      x-=k*x/q; z-=k*z/q;
    }
    if (torn && y>-.1) {
      // Petals bent outwards by the blast.
      const k=(y+.1)/.56, petal=.5+.5*Math.sin(a*5+1.3)*Math.sin(a*2);
      x*=1+k*k*petal*.95; z*=1+k*k*petal*.95; y-=k*petal*.34+k*.1*Math.sin(a*11);
    }
    p.setXYZ(i,x,y,z);
  }
  g.computeVertexNormals();
  // Lathe normals split at the seam. Weld them so no line runs down the drum.
  const n=g.attributes.normal, rows=profile.length;
  for (let j=0;j<rows;j++) {
    const b=30*rows+j, v=[0,1,2].map(k=>n.getComponent(j,k)+n.getComponent(b,k)), l=Math.hypot(...v)||1;
    for (const i of [j,b]) n.setXYZ(i,v[0]/l,v[1]/l,v[2]/l);
  }
  if (torn) return g;
  const parts:BufferGeometry[]=[g];
  for (const [x,z,s] of [[.17,.05,.036],[-.18,-.03,.021]]) parts.push(new CylinderGeometry(s,s*1.1,.024,12).translate(x,h/2-.01,z));
  for (const q of parts.slice(1)) {
    const t=q.attributes.uv;
    q.setAttribute("uv",new BufferAttribute(new Float32Array(t.count*2).fill(.01),2));
  }
  const merged=mergeGeometries(parts);
  for (const q of parts) q.dispose();
  return merged;
}

/** Stencils: a flame in a diamond and a line of worn text, twice around. */
function stencil() {
  const canvas=document.createElement("canvas");
  canvas.width=1024; canvas.height=512;
  const c=canvas.getContext("2d")!;
  c.fillStyle="#000";
  c.fillRect(0,0,1024,512);
  c.fillStyle=c.strokeStyle="#fff";
  for (const x of [256,768]) {
    c.save();
    c.translate(x,205);
    c.save();
    c.rotate(Math.PI/4);
    c.lineWidth=10;
    c.strokeRect(-66,-66,132,132);
    c.restore();
    c.beginPath();
    c.moveTo(-4,-58);
    c.bezierCurveTo(12,-24,42,-12,30,24);
    c.bezierCurveTo(26,44,-26,46,-32,20);
    c.bezierCurveTo(-36,0,-18,-8,-20,-28);
    c.bezierCurveTo(-8,-20,-8,-34,-4,-58);
    c.fill();
    c.textAlign="center";
    c.font="900 40px Arial";
    c.fillText("ВОГНЕНЕБЕЗПЕЧНО",0,150,300);
    c.restore();
  }
  return new CanvasTexture(canvas);
}

/** All drums in two draws: the whole ones and the torn shells. A drum shows up
 * in one of them, its slot in the other is scaled to nothing. */
export function barrelKit({ iron,ironRough,noise }:Tiles, count:number) {
  const sign=stencil(), p=uv().mul(vec2(1.95,1));
  // Instancing moves `positionLocal` into the world, the shape itself stays here.
  const y=positionGeometry.y.div(DRUM.height).add(.5);
  function finish(burnt:boolean) {
    // Every drum wears and fades in its own places.
    const own=varying(hash(instanceIndex)), q=p.add(own.mul(7.3));
    const chip=texture(noise,q.mul(.47)).r, broad=texture(noise,q.mul(.071)).g, fall=texture(noise,q.mul(vec2(.5,.06))).b;
    const ends=smoothstep(.62,1,y.sub(.5).abs().mul(2));
    const corrosion=smoothstep(.41,.6,chip.mul(.3).add(broad.mul(.36)).add(fall.mul(.24)).add(ends.mul(.12)));
    const pigment=texture(iron,q).g.mul(8.2).add(.1);
    const rust=mix(vec3(.3,.115,.045),vec3(.11,.045,.024),chip);
    const label=texture(sign,uv()).r.mul(smoothstep(.36,.5,chip.add(.12)));
    // Red for every drum that explodes.
    const paint=burnt ? vec3(.02,.018,.017) : mix(mix(vec3(.54,.085,.034),vec3(.68,.045,.036),own),vec3(.72,.67,.5),label);
    const oil=smoothstep(.56,.74,fall.mul(.75).add(broad.mul(.25)));
    const m=new MeshStandardNodeMaterial({ metalness:.24, side:burnt ? DoubleSide : FrontSide });
    m.colorNode=mix(mix(paint,rust,corrosion.mul(burnt ? .4 : .94)),vec3(.012,.011,.009),oil.mul(.6))
      .mul(pigment).mul(smoothstep(-.05,.3,y).mul(.55).add(.45));
    m.roughnessNode=mix(texture(ironRough,q).g.mul(.8).add(.14),float(.24),oil);
    return m;
  }
  const gone=new Matrix4().makeScale(0,0,0);
  const [whole,husk]=[false,true].map(torn=>{
    const mesh=new InstancedMesh(shell(torn),finish(torn),count);
    mesh.name=torn ? "Drums · torn" : "Drums";
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled=false;
    mesh.castShadow=mesh.receiveShadow=true;
    mesh.raycast=()=>{};
    for (let i=0;i<count;i++) mesh.setMatrixAt(i,gone);
    return mesh;
  });
  return { meshes:[whole,husk],
    place(i:number, at:Matrix4, torn:boolean) {
      whole.setMatrixAt(i,torn ? gone : at);
      husk.setMatrixAt(i,torn ? at : gone);
      whole.instanceMatrix.needsUpdate=husk.instanceMatrix.needsUpdate=true;
    },
    dispose() {
      for (const m of [whole,husk]) { m.geometry.dispose(); (m.material as MeshStandardNodeMaterial).dispose(); m.dispose(); }
      sign.dispose();
    } };
}
