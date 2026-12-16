// node --experimental-transform-types scripts/obrii-cabin.mjs left.jpg right.jpg
// Bake the static props by room. The browser only needs the packed GLB.
// Only atlas-sized prints are embedded, with no EXIF or source paths.
import { readFileSync, writeFileSync } from "node:fs";
import { Color, Euler, Matrix4, Vector3 } from "three";
import { cycleRack, radioDesk, receiverMount, wiring } from "../src/components/page-partials/pages/experimental/three-scenes/demo-scenes/obrii/deck/deck-layout.ts";
import { collection, volumes } from "./obrii-collection.mjs";
import { deckLight, inPassage } from "../src/components/page-partials/pages/experimental/three-scenes/demo-scenes/obrii/deck/deck-light.ts";

const source = new URL("../outputs/obrii/three/source/",import.meta.url);
const target = new URL("../public/3d-models/obrii/",import.meta.url);
const portraits = process.argv.slice(2);
if (portraits.length !== 2) throw Error("Supply the two local portraits for the folding frame.");
const {image,tiles} = await collection(portraits.map(path => readFileSync(path)));
const { sin, cos, PI } = Math;
const objects=new Map(), replaced={}, notes=[];
function note(room,topic,x,z){
  notes.push({room,topic,x,z,rect:tiles[topic]});
}
let group, matrix = new Matrix4();
const point=(x,y,z)=>new Vector3(x,y,z);
const ink="#182327", steel="#849091", brass="#d9a862", cream="#ebdec4", clay="#e76434";
function room(name) {
  if(!objects.has(name)) objects.set(name,{xyz:[],uv:[],rgb:[],indices:[]});
  group=objects.get(name);
}
function place(pos,rot,build) {
  const parent=matrix;
  matrix=parent.clone().multiply(new Matrix4().makeRotationFromEuler(new Euler(...rot,"YXZ")).setPosition(...pos));
  build();
  matrix=parent;
}
function vertex(p,uv,tint,level=1) {
  const c=new Color(tint);
  const pos=p.clone().applyMatrix4(matrix);
  // The passage artwork gets its light from the arcing wires at runtime.
  // Retain the pigments in the mesh so a dark surface can catch a flash.
  if (!inPassage(pos.x,pos.z)) {
    const fill = pos.z < 0 ? .35 : .04;
    c.multiply(deckLight(new Color(),pos.x,pos.y,pos.z).multiplyScalar(1-fill).addScalar(fill));
  }
  group.xyz.push(...pos.toArray());
  group.uv.push(Math.round(65535*uv[0]/2048),Math.round(65535*uv[1]/1024));
  group.rgb.push(...c.toArray().map(v=>Math.round(255*Math.min(1,level*v))),255);
}
function quad(pts,tile="white",tint="#ffffff",shade=1) {
  const [x,y,w,h]=tiles[tile],i=group.xyz.length/3;
  for(const [k,[u,v]] of [[0,1],[1,1],[1,0],[0,0]].entries()) {
    vertex(pts[k],[x+1+u*(w-2),y+1+v*(h-2)],tint,Array.isArray(shade)?shade[k]:shade);
  }
  group.indices.push(i,i+1,i+2,i,i+2,i+3);
}
function face(x,y,z,w,h,tile,tint,shade) {
  quad([point(x-w/2,y-h/2,z),point(x+w/2,y-h/2,z),point(x+w/2,y+h/2,z),point(x-w/2,y+h/2,z)],tile,tint,shade);
}
function box(x,y,z,w,h,d,tint,tile="white",front=tile) {
  const v=Array.from({length:8},(_,i)=>point(x+(i&1?.5:-.5)*w,y+(i&2?.5:-.5)*h,z+(i&4?.5:-.5)*d));
  for(const [ids,l] of [[[4,5,7,6],.87],[[1,0,2,3],.47],[[0,4,6,2],.53],
                      [[5,1,3,7],.64],[[6,7,3,2],1],[[0,1,5,4],.31]]) {
    quad(ids.map(i=>v[i]),ids[0]===4 && ids[1]===5 ? front : tile,tint,l);
  }
}
function tube(a,b,r,tint,n=7,end=r) {
  const start=group.xyz.length/3,A=point(...a),B=point(...b);
  const axis=B.clone().sub(A).normalize();
  const v=point(0,Math.abs(axis.y)>.96?0:1,Math.abs(axis.y)>.96?1:0).cross(axis).normalize();
  const w=axis.clone().cross(v);
  for(let j=0;j<n;j++){
    const t=j*PI*2/n, normal=v.clone().multiplyScalar(cos(t)).addScaledVector(w,sin(t));
    const l=.62+.28*normal.y+.14*normal.x+.16*normal.z;
    vertex(A.clone().addScaledVector(normal,r),[730,409],tint,l);
    vertex(B.clone().addScaledVector(normal,end),[730,409],tint,l);
    const i=start+j*2,k=start+((j+1)%n)*2;
    group.indices.push(i,k,i+1,k,k+1,i+1);
    if(j>0&&j<n-1)group.indices.push(start,k,i,start+1,i+1,k+1);
  }
}

// Use the actual UV corners and winding of the ship's placards. Record
// exactly which triangles to suppress on the GLTF clone, including the
// painted keyboards that were laid directly over the papers.
const art={
  Passage:{poster0:"three",ads1:"kernel",poster1:"blender",ads0:"start",ads2:"quiet"},
  Radio:{poster0:"blender",ads2:"kernel",ads0:"start"},
  Berth:{poster1:"shelf"},
  Cafe:{poster1:"ride",ads0:"quiet"},
  Garden:{ads2:"quiet"},
  Gallery:{poster0:"three",poster1:"blender"},
};
// Read the unchanged atlas layout so the mounted props can cast shadows
// into the next deck bake without a circular dependency on its output.
const deck=readFileSync(new URL("Obrii-03-Glazing.glb",source));
const offset=20+deck.readUInt32LE(12), doc=JSON.parse(deck.toString("utf8",20,offset));
const atlas=JSON.parse(readFileSync(new URL("uv.json",source)));
let boards=0;
for(const {name,primitives} of doc.meshes)for(const part of primitives){
  if(part.material!==0 || name==="Surveyors")continue;
  const p=doc.accessors[part.attributes.POSITION],uv=doc.accessors[part.attributes.TEXCOORD_0];
  const view=doc.bufferViews[p.bufferView], index=doc.accessors[part.indices];
  if(index.componentType!==5123 || uv.componentType!==5123 || uv.bufferView!==p.bufferView) {
    throw Error("Verify the interleaved deck format and 16-bit indices before replacing labels.");
  }
  const start=offset+8+doc.bufferViews[index.bufferView].byteOffset+(index.byteOffset||0);
  const base=offset+8+view.byteOffset;
  const labels=["keys",...Object.keys(art[name]??{})];
  for(let i=0;i<index.count;i+=3) {
    const verts=[0,1,2].map(k=>base+view.byteStride*deck.readUInt16LE(start+2*(i+k)));
    const uvs=verts.map(j=>[2048,1024].map((size,k)=>size*deck.readUInt16LE(j+uv.byteOffset+2*k)/65535));
    const key=labels.find(label=>{
      const [x,y,w,h]=atlas[label];
      return uvs.every(([u,v])=>u>=x&&u<=x+w&&v>=y&&v<=y+h);
    });
    if(!key)continue;
    const pos=verts.map(j=>point(...[0,4,8].map(k=>deck.readFloatLE(j+k))));
    // Keep the astronomical travel posters in the rest of the gallery.
    if(name==="Gallery"&&pos[0].x>0)continue;
    if(name==="Passage"&&key==="ads1"&&pos[0].x<0)continue;
    (replaced[name]??=[]).push(i);
    if(key==="keys"){boards++;continue;}
    const tile=art[name][key];
    if(tile==="shelf")continue;
    if(!notes.some(n=>n.room===name&&n.topic===tile)){
      const mid=pos[0].clone().add(pos[2]).multiplyScalar(.5);
      note(name,tile,mid.x,mid.z);
    }
    room(name);
    const [x,y,w,h]=atlas[key], [X,Y,W,H]=tiles[tile];
    for(const [k,[u,v]] of uvs.entries()){
      group.indices.push(group.xyz.length/3);
      vertex(pos[k],[X+(u-x)/w*W,Y+(v-y)/h*H],"#ffffff",v<y+h*.5?.95:.74);
    }
  }
}
if(boards!==14)throw Error("Check the keyboard faces against deck.glb");

// Small rubber feet under the radio. It sits on the same worktop as all
// three keyboards, with the tuning knob clear of the left-hand keycaps.
room("Radio");
const [rx,,rz]=receiverMount.origin;
for(const dz of [-.143,.143])box(rx,radioDesk+.004,rz+dz,.071,.008,.048,ink);

room("Berth");
box(-3.302,1.523,.178,.798,1.102,.026,ink);
face(-3.302,1.523,.192,.766,1.070,"ride");
note("Berth","ride",-3.302,.192);
note("Berth","print",-6.34,2.43);
note("Berth","ride",cycleRack.position[0],cycleRack.position[2]);
note("Radio","draft",-5.88,6.987);
note("Cafe","dune",3.99,6.83);
note("Cafe","atomic",6.34,7.94);
note("Garden","quiet",5.99,3.008);
function book(id,h=.27,d=.041){
  const [tile,tint]=volumes[id];
  const w=h*(tile==="journey" ? 5/7 : 192/282);
  box(0,h/2,0,w-.009,h-.009,d-.009,"#ffffff","pages");
  for(const s of [-1,1])box(0,h/2,s*(d/2-.002),w,h,.004,tint);
  box(-w/2+.002,h/2,0,.006,h-.006,d-.007,tint);
  face(0,h/2,d/2+.0009,w,h,tile,"#ffffff",[.78,.78,1,1]);
}
place([-6.672,0,2.6],[0,PI/2,0],()=>{
  box(0,1.85,.046,1.46,.886,.065,ink);
  box(0,1.85,.083,1.413,.83,.016,"#d8cfc4","wood");
  for(let i=-1;i<=1;i+=2){
    box(.692*i,1.845,.101,.016,.828,.018,brass);
    box(.553*i,1.55,.119,.046,.241,.054,ink);
    box(.553*i,1.594,.166,.046,.024,.168,steel);
    tube([.553*i,1.472,.126],[.553*i,1.585,.229],.013,ink,5);
  }
  box(0,1.624,.173,1.36,.036,.178,"#ffffff","wood");
  box(0,1.627,.263,1.359,.007,.003,brass);
  face(0,2.103,.0925,1.298,.221,"bio");
  for(let i=0;i<5;i++){
    const a=[.29,.26,.28,.269,.29][i];
    place([.256*(i-2),1.642,.168],[0,(2-i)*.053,0],()=>book(i,a,i===0?.06:.04));
  }
});

// Hinged frame. The two windows share a single album spread in the atlas.
place([-6.341,.889,2.406],[0,PI/2-.085,0],()=>{
  box(0,.007,0,.426,.014,.149,ink);
  box(0,.019,0,.42,.01,.13,"#ffffff","wood");
  tube([0,.023,-.055],[0,.183,-.013],.01,brass);
  const pw=.171, ph=.228, w=pw+.05, h=ph+.05;
  place([0,.027,.017],[-.14,0,0],()=>{
    tube([0,.006,.005],[0,h-.006,.005],.005,ink);
    for (const y of [.02,h-.058]) tube([0,y,.007],[0,y+.038,.007],.006,brass);
    for(const side of [-1,1]) place([side*.113,0,.02],[0,-side*.18,0],()=>{
      box(0,h/2,0,w,h,.018,"#ffffff","wood");
      face(0,h/2,.0095,w-.022,h-.022,"white",cream);
      face(0,h/2,.010,pw+.005,ph+.005,"white",ink);
      face(0,h/2,.011,pw,ph,side<0?"leftPrint":"rightPrint");
      for (const s of [-1,1]) {
        box(s*(w-.012)/2,h/2,.013,.012,h,.01,"#e3c9aa","wood");
        box(0,h/2+s*(h-.012)/2,.013,w-.024,.012,.01,"#ffffff","wood");
        box(s*(w-.025)/2,h/2,.012,.002,h-.024,.006,brass);
        box(0,h/2+s*(h-.025)/2,.012,w-.024,.002,.006,brass);
      }
    });
  });
});

// A gravel bike on a pair of fixed wall brackets. The wheel bands share
// their vertices around the full circumference. Flat spokes cost two tris.
const [cx,,cz]=cycleRack.position;
place([cx,1.243,cz],[0,0,0],()=>{
  const black="#121718", gum="#bf9259", silver="#b7b8ae";
  function rim(x,y,z,r,sections,count=32) {
    for (let s=1;s<sections.length;s++){
      const start=group.xyz.length/3;
      for(let j=0;j<count;j++) {
        const a=tau*j/count;
        for(const [dr,dz,tint] of sections.slice(s-1,s+1)){
          vertex(point(x+cos(a)*(r+dr),y+sin(a)*(r+dr),z+dz),[732,412],tint,.77+.2*sin(a));
        }
        const i=start+j*2,k=start+(j+1)%count*2;
        group.indices.push(i,i+1,k,k,i+1,k+1);
      }
    }
  }
  const tau=PI*2;
  for(const x of [-.527,.527]){
    rim(x,0,0,.34,[[0,-.024,black],[.013,-.012,black],[.013,.012,black],[0,.024,black],
      [-.013,.023,gum],[-.016,.013,gum],[-.04,.012,steel],[-.04,-.012,black],[-.016,-.013,steel],[0,-.024,gum]]);
    for(let k=0;k<24;k++){
      const a=tau*k/24, b=a+(k%2?.6:-.6);
      const end=point(x+.302*cos(a),.302*sin(a),0),start=point(x+.021*cos(b),.021*sin(b),k%2?-.029:.029);
      const offset=point(.002*sin(a),-.002*cos(a),0);
      quad([start,end,end.clone().add(offset),start.clone().add(offset)],"white",silver);
    }
    tube([x,0,-.065],[x,0,.065],.025,silver);
    tube([x,0,.062],[x,0,.075],.011,ink);
    rim(x,0,-.037,.083,[[0,0,silver],[-.018,0,steel]],16);
  }
  const crank=[-.1,-.054,0],seat=[-.242,.397,0],steer=[.306,.481,0],fork=[.376,.29,0];
  tube(crank,seat,.022,clay);
  tube(steer,seat,.024,clay,7,.018);
  tube([.36,.333,0],crank,.031,clay);
  tube([.27,.264,0],[.087,.11,0],.0325,cream);
  tube(steer,fork,.029,clay,7,.024);
  tube([-.241,.395,0],[-.304,.612,0],.015,steel);
  tube([-.278,.545,0],[-.294,.604,0],.018,black);
  tube([.299,.466,0],[.28,.57,0],.019,steel);
  tube([.28,.57,0],[.391,.604,0],.016,black);
  tube([.39,.603,-.186],[.39,.603,.186],.014,black);
  tube([-.416,.634,0],[-.215,.613,0],.046,black,8,.022);
  tube([-.38,.631,-.043],[-.38,.631,.043],.038,"#714533",8);
  for(const s of [-1,1]){
    tube([-.527,0,s*.052],crank,.017,clay);
    tube([-.527,0,s*.052],[-.232,.363,0],.012,clay);
    tube([.37,.301,s*.034],[.527,0,s*.053],.019,black,7,.011);
    tube([.37,.301,s*.034],[.456,.11,s*.047],.02,clay,7,.016);
    const bar=[[.39,.603],[.49,.607],[.532,.565],[.515,.485],[.426,.455]];
    bar.slice(1).forEach(([x,y],i)=>tube([...bar[i],s*.186],[x,y,s*.186],.017,ink));
    tube([.48,.61,s*.186],[.515,.647,s*.186],.022,steel,6,.013);
    tube([.514,.64,s*.186],[.556,.534,s*.186],.008,black,5);
    tube([-.1,-.054,.075*s],[-.10+s*.123,-.054+s*.109,.075*s],.013,black);
    box(-.10+s*.123,-.054+s*.109,.116*s,.077,.021,.102,black);
    // Cradle the upper tube on a steel carrier screwed into the bulkhead.
    const x=.016+s*.178, y=.406+.153*x;
    box(x,y,-.263,.081,.28,.055,steel);
    tube([x,y,-.24],[x,y,.047],.017,ink);
    tube([x,y,.047],[x,y+.06,.047],.016,brass);
  }
  for(const [x,y,r] of [[-.1,-.054,.101],[-.527,0,.057]]){
    rim(x,y,.069,r,[[0,0,silver],[-.014,0,steel],[-.024,0,ink]],20);
    for(let i=0;i<5;i++)tube([x,y,.067],[x+r*.85*sin(i*tau/5),y+r*.85*cos(i*tau/5),.067],.009,steel,4);
  }
  tube([-.527,.057,.067],[-.1,.047,.067],.004,black,4);
  tube([-.527,-.057,.067],[-.1,-.155,.067],.004,black,4);
  tube([-.067,.032,0],[-.132,.235,0],.035,cream,8);
  tube([-.132,.235,0],[-.141,.265,0],.026,ink,6,.014);
});

// A working notebook on the far end of the communications desk.
room("Radio");
place([-5.879,radioDesk,6.987],[0,1.525,0],()=>{
  box(0,.006,0,.467,.012,.303,ink);
  box(0,.019,0,.459,.014,.296,"#ffffff","pages");
  place([0,.0267,0],[-PI/2,0,0],()=>face(0,0,0,.458,.295,"draft"));
  tube([.267,.006,-.065],[.271,.006,.118],.006,brass,6);
  tube([.271,.006,.118],[.271,.006,.136],.006,ink,6,.001);
});

room("Cafe");
place([4.136,.886,6.90],[-PI/2,1.29,0],()=>book(0,.292,.07));
place([6.24,1.009,7.936],[-PI/2,-1.32,0],()=>book(2,.253,.048));
place([6.21,1.056,7.97],[-PI/2,-1.63,0],()=>book(1,.263,.046));

// Recess the original animated lenses into housings in the passage batch.
// The breaker backplates go into the wall (|x| = 2.20), the lip overlaps
// both the top of the fuse box (1.546) and the back of the lens (2.118).
room("Passage");
for(const {mount:[x,y,z],tip:[tx,ty,tz]} of wiring) {
  const side = Math.sign(x);
  const sheath = "#41474b";
  tube([x,y,z-.068],[x,y,z+.068],.047,steel,6);
  for (const end of [-1,1]) {
    const a=[x,y,z+end*.034], b=[x-side*.19,y-.084,z+end*.139];
    const c=[tx+side*.043,ty+.22,tz+end*.086];
    const d=[tx,ty+.048,tz+end*.026];
    tube(a,b,.026,sheath,6);
    tube(b,c,.026,sheath,6);
    tube(c,d,.026,end<0?"#633526":sheath,6,.019);
    tube(d,[tx,ty,tz+end*.011],.01,"#f1a978",5);
    tube(d,[tx-side*.027,ty+.007,tz+end*.043],.005,brass,4);
  }
}
function doorLight(x,y,z,yaw) {
  place([x,y,z],[0,yaw,0],()=>{
    box(0,0,-.04,.078,.466,.065,"#c3c5c0","fins","rail");
    for (const side of [-1,1]) box(0,side*.215,-.02,.069,.027,.048,steel);
  });
}
for(const side of [-1,1]) {
  for(const bay of [2.6,7.8]) {
    const z=bay-1.31*side;
    box(side*2.187,1.374,z,.052,.54,.254,"#445152");
    place([side*2.134,1.603,z],[0,-side*PI/2,0],()=>{
      box(0,0,0,.245,.121,.098,"#ffffff","fins","relay");
    });
    for(const end of [-1,1]) doorLight(side*1.914,1.85,bay+end,-side*PI/2);
  }
  doorLight(side*1.94,2.12,-.431,PI);
  doorLight(side*1.94,2.10,.421,0);
  doorLight(side*1.915,2.516,12.428,PI);
  // The eight stair lights were 22 mm ahead of the portal risers.
  for(let step=0;step<4;step++) {
    box(side*(2.022-.202*step),.55+.15*step,17.903+.423*step,.522,.069,.045,ink);
  }
}

// A small brass singing bowl and a wooden striker by the garden terminal.
room("Garden");
place([5.991,.95,3.008],[0,0,0],()=>{
  tube([0,0,0],[0,.016,0],.066,ink,16);
  tube([0,.016,0],[0,.048,0],.056,brass,16,.087);
  tube([0,.048,0],[0,.099,0],.087,"#b7894d",16,.093);
  tube([0,.099,0],[0,.105,0],.094,"#facf82",16);
  tube([0,.1052,0],[0,.1056,0],.084,"#684321",16);
  tube([-.088,.116,0],[.112,.116,.029],.011,"#804028");
  tube([-.084,.116,0],[-.041,.116,.006],.018,"#a44b31");
});

// One unlit, vertex-shaded draw per room. Reuse the same atlas across
// the book jackets, screen prints and objects without loading source art.
const views=[],accessors=[],parts=[];
function view(bytes) {
  const byteOffset=parts.reduce((n,p)=>n+p.length,0);
  parts.push(bytes,Buffer.alloc(-bytes.length&3));
  return views.push({buffer:0,byteOffset,byteLength:bytes.length})-1;
}
function array(values,size,Type,normalized=false) {
  const data=new Type(values);
  const item={
    bufferView:view(Buffer.from(data.buffer)),count:values.length/size,
    type:["","SCALAR","VEC2","VEC3","VEC4"][size],
    componentType:Type===Float32Array?5126:Type===Uint16Array?5123:5121,normalized,
  };
  if(size===3){
    const axes=[0,1,2].map(i=>data.filter((_,j)=>j%3===i));
    item.min=axes.map(v=>Math.min(...v));
    item.max=axes.map(v=>Math.max(...v));
  }
  return accessors.push(item)-1;
}
const nodes=[],meshes=[];
let tris=0;
for(const [name,{xyz,uv,rgb,indices}] of objects){
  const attributes={POSITION:array(xyz,3,Float32Array),TEXCOORD_0:array(uv,2,Uint16Array,true),
    COLOR_0:array(rgb,4,Uint8Array,true)};
  tris+=indices.length/3;
  nodes.push({name:"Prints_"+name,mesh:meshes.length,extras:{camExcludeCollision:true}});
  meshes.push({primitives:[{material:0,attributes,indices:array(indices,1,Uint16Array)}]});
}
const exts=["KHR_materials_unlit","EXT_texture_webp"];
const out={
  asset:{version:"2.0",generator:"Obrii • Personal collection"},
  extensionsUsed:exts,extensionsRequired:["EXT_texture_webp"],
  scene:0,scenes:[{nodes:nodes.map((_,i)=>i),extras:{replaced,notes}}],nodes,meshes,
  materials:[{name:"Letterpress",extensions:{KHR_materials_unlit:{}},doubleSided:true,
    pbrMetallicRoughness:{baseColorTexture:{index:0},metallicFactor:0,roughnessFactor:1}}],
  images:[{bufferView:view(image),mimeType:"image/webp"}],
  textures:[{extensions:{EXT_texture_webp:{source:0}}}],
  accessors,bufferViews:views,buffers:[{byteLength:Buffer.concat(parts).length}],
};
const words=(...args)=>Buffer.from(new Uint32Array(args).buffer);
const json=Buffer.from(JSON.stringify(out)),pad=Buffer.alloc(-json.length&3,32);
const length=json.length+pad.length,bytes=out.buffers[0].byteLength;
const glb=Buffer.concat([words(0x46546c67,2,28+length+bytes,length,0x4e4f534a),json,pad,words(bytes,0x004e4942),...parts]);
writeFileSync(new URL("cabin.glb",target),glb);
console.log("Cabin",tris,"triangles",glb.length,"bytes",nodes.length,"zones",boards/2,"keyboards");
