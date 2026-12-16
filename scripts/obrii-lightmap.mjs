// Offline only. Bake broad surfaces into one low-frequency light map.
// Small props keep per-vertex lighting and sample the neutral corner at (0,0).
import { readFileSync } from "node:fs";
import { createCanvas } from "@napi-rs/canvas";
import { BoxGeometry, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Ray, Vector3 } from "three";
import { MeshBVH } from "three-mesh-bvh";
import { deskLamp, oldDeskLamp } from "../src/components/page-partials/pages/experimental/three-scenes/demo-scenes/obrii/deck/deck-layout.ts";
import { deskEmitter, deckLight, inPassage, lightRange } from "../src/components/page-partials/pages/experimental/three-scenes/demo-scenes/obrii/deck/deck-light.ts";

const size = 1024;
const rooms = new Set(["Gallery","Bridge","Passage","Berth","Garden","Cafe","Radio","GateHall","Roof"]);
const emitters = new Set(["warm","cool","aqua","gold","red","pink","blue","light","crt0","crt1","crt2"]);
const axes = [0,1,2];

// Include the real books, keys and photo frame as occluders without decoding
// their textures. The cabin exporter writes tightly packed float/ushort data.
function cabinShadows(triangles) {
  const file = readFileSync(new URL("../public/3d-models/obrii/cabin.glb",import.meta.url));
  const end = 20 + file.readUInt32LE(12);
  const doc = JSON.parse(file.toString("utf8",20,end));
  const stream = (id, Type, n) => {
    const a = doc.accessors[id];
    const view = doc.bufferViews[a.bufferView];
    return new Type(file.buffer,file.byteOffset + end + 8 + view.byteOffset,a.count*n);
  };
  for (const {primitives} of doc.meshes) for (const part of primitives) {
    const xyz = stream(part.attributes.POSITION,Float32Array,3);
    for (const i of stream(part.indices,Uint16Array,1)) {
      triangles.push(xyz[3*i], xyz[3*i+1], xyz[3*i+2]);
    }
  }
  return doc.scenes[0].extras.replaced;
}

// A few fixed hemisphere directions leave the existing long-range vertex
// shading intact and darken the floor immediately under furniture and rails.
function contacts(triangles) {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(triangles, 3));
  const bvh = new MeshBVH(geometry);
  const ray = new Ray();
  const directions = Array.from({length:8}, (_,i) => {
    const phi = i * Math.PI / 4 + .17;
    return new Vector3(Math.sin(phi),Math.cos(phi),i%2 ? .58 : 1.62).normalize();
  });
  const normal = new Vector3();
  function shadow(p, axis, sign) {
    let shade = 0;
    const a = (axis+1)%3, b = (axis+2)%3;
    ray.origin.fromArray(p).setComponent(axis, p[axis] + .004*sign);
    normal.set(0,0,0).setComponent(axis,sign);
    for (const dir of directions) {
      ray.direction.setComponent(axis, sign*dir.z).setComponent(a,dir.x).setComponent(b,dir.y);
      const hit = bvh.raycastFirst(ray,DoubleSide,.002,.78);
      if (hit) shade += 1 - hit.distance/.78;
    }
    return Math.max(.12,1 - shade*.127);
  }

  // Trace back to a small patch on the diffuser. Start at the same biased
  // surface as the contact rays, and stop before the fixture itself.
  const samples = [[0,0],[-.066,-.049],[-.042,.072],[.067,.041],[.05,-.064]];
  function visibility(source) {
    ray.direction.subVectors(source,ray.origin).normalize();
    const incidence = normal.dot(ray.direction);
    if (incidence <= 0) return 0;
    // Sample the glass on the side facing this texel, outside the opaque
    // proxy. Rays to the centre would all terminate inside the marble.
    const desk = source === deskEmitter.source;
    const side = Math.abs(ray.direction.x) > Math.abs(ray.direction.z) ? "x" : "z";
    const offset = -Math.sign(ray.direction[side]) * (deskLamp.half[0] + .002);
    let open = 0;
    for (const [x,z] of samples) {
      ray.direction.subVectors(source,ray.origin);
      if (desk) {
        ray.direction[side] += offset;
        ray.direction[side==="x" ? "z" : "x"] += x*.85;
        ray.direction.y += z*.75;
      } else {
        ray.direction.x += x;
        ray.direction.z += z;
      }
      const d = ray.direction.length();
      if (d < .05) { open++; continue; }
      ray.direction.multiplyScalar(1/d);
      if (!bvh.raycastFirst(ray,DoubleSide,.002,d-.03)) open++;
    }
    return incidence * open / samples.length;
  }
  return {shadow,visibility};
}

function bulb(tile,x,y,z) {
  if (inPassage(x,z)) return [.004,.008,.009];
  if (z>0 && z<10.45) {
    if (tile.startsWith("crt")) return [.48,.57,.59];
    if (tile==="light") {
      if (x>0) return z<5.2 ? [.34,.88,.53] : [1,.67,.32];
      return z<5.2 ? [.73,.4,.16] : [.32,.55,.67];
    }
    if (tile==="warm" || tile==="cool") {
      // Only part of the back wall rail is wired in each room.
      const rail = Math.floor(z*3/5.2);
      if (y>2.3 && (x>0 ? [0,2,3] : [2,5]).includes(rail)) return [.018,.021,.022];
      if (x>0 && z<5.2) return [.33,.77,.59];
      return x<0 && z>5.2 ? [.23,.44,.56] : [.84,.49,.21];
    }
  }
  if (tile === "warm" && y>5) return [.74,.82,.85];
  return [1,1,1];
}

export function bakeLight(doc, blocks, tiles) {
  const charts = [], triangles = [], batches = [];
  const replaced = cabinShadows(triangles);
  // Match fitCollection's removal of the retired shade and stand. The new
  // square housing occludes the overhead lights and casts contact shadows.
  const [rx,ry,rz] = deskLamp.half;
  const centre = deskEmitter.source;
  const housing = new BoxGeometry(2*rx,2*ry,2*rz).translate(centre.x,centre.y,centre.z).toNonIndexed();
  triangles.push(...housing.attributes.position.array);
  const swatches = Object.entries(tiles);
  for (const {name,primitives} of doc.meshes) for (const part of primitives) {
    if (["Hull","PortalSurface","ObservationChair"].includes(name)) continue;
    const {POSITION, TEXCOORD_0, COLOR_0} = part.attributes;
    const pos = doc.accessors[POSITION], tex = doc.accessors[TEXCOORD_0], col = doc.accessors[COLOR_0];
    const bytes = blocks[pos.bufferView], stride = doc.bufferViews[pos.bufferView].byteStride;
    if (pos.componentType!==5126 || tex.componentType!==5123 || col.componentType!==5121 ||
      pos.bufferView!==tex.bufferView || pos.bufferView!==col.bufferView) throw Error("Check deck vertex layout");
    const vertices = Array.from({length:pos.count},(_,i)=>{
      const base = i*stride, c = base + col.byteOffset;
      const xyz = axes.map(k=>bytes.readFloatLE(base+(pos.byteOffset??0)+4*k));
      const u = 2048*bytes.readUInt16LE(base+tex.byteOffset)/65535;
      const v = 1024*bytes.readUInt16LE(base+tex.byteOffset+2)/65535;
      const tile = part.material===0 ? swatches.find(([, [x,y,w,h]])=>
        u>=x-.02 && v>=y-.02 && u<=x+w+.02 && v<=y+h+.02)?.[0] : null;
      return {xyz, tile, c, count:0};
    });
    const index = doc.accessors[part.indices];
    const data = blocks[index.bufferView];
    const ids = Array.from({length:index.count},(_,i)=>data.readUInt16LE((index.byteOffset??0)+2*i));
    const mapped = rooms.has(name);
    batches.push({name,bytes,part,vertices,mapped});
    if (!mapped) continue;
    const skip = new Set(replaced[name]);
    if (name==="Berth") {
      const inside = id => vertices[id].xyz.every((v,k)=>v>=oldDeskLamp.min[k] && v<=oldDeskLamp.max[k]);
      for (let i=0;i<ids.length;i+=3) if (ids.slice(i,i+3).every(inside)) skip.add(i);
    }
    for (const [i,id] of ids.entries()) {
      vertices[id].count++;
      if (!skip.has(i-i%3)) triangles.push(...vertices[id].xyz);
    }
    // The rounded worktops are triangulated around the feet of the cups.
    // Give the whole top one continuous, denser patch for small cast shadows.
    const tops = new Map();
    for (let i=0;i<ids.length;i+=3) {
      const tri = ids.slice(i,i+3).map(id=>vertices[id]);
      const [p,q,r] = tri.map(v=>v.xyz);
      if (p[1]!==q[1] || p[1]!==r[1] || p[1]<.84 || p[1]>1 ||
          (p[2]-q[2])*(p[0]-r[0]) <= (p[0]-q[0])*(p[2]-r[2])) continue;
      const mm = Math.round(1000*p[1]);
      if (!((tri[0].tile==="formica" && (name==="Berth" || name==="Cafe")) ||
        (tri[0].tile==="sage" && (name==="Radio" && mm===957 || name==="Garden" && mm===950)))) continue;
      if (!tops.has(mm)) tops.set(mm,new Set());
      for (const v of tri) {
        tops.get(mm).add(v);
        v.top = (v.top??0)+1;
      }
    }
    for (const set of tops.values()) {
      const quad = [...set];
      if (quad.some(v=>v.top!==v.count)) throw Error("Split the worktop rim before baking: "+name);
      const lo = axes.map(k=>Math.min(...quad.map(v=>v.xyz[k])));
      const span = axes.map(k=>Math.max(...quad.map(v=>v.xyz[k]))-lo[k]);
      charts.push({quad,lo,span,axis:1,a:2,b:0,sign:1,w:Math.ceil(span[2]*65),h:Math.ceil(span[0]*65)});
    }
    // All other mapped surfaces are independent pairs of triangles.
    for(let i=0;i+5<ids.length;i+=6) {
      const order = ids.slice(i,i+6);
      const quad = [...new Set(order)].map(id=>vertices[id]);
      if (quad.length!==4 || quad.some(v=>v.top) ||
        quad.reduce((n,v)=>n+v.count,0)!==6) continue;
      const lo = axes.map(k=>Math.min(...quad.map(v=>v.xyz[k])));
      const span = axes.map(k=>Math.max(...quad.map(v=>v.xyz[k]))-lo[k]);
      const axis = span.indexOf(0), a=(axis+1)%3, b=(axis+2)%3;
      const fixture = axis===1 && lo[1]>2 && lo[2]>0 && lo[2]<10.4 &&
        Math.abs(lo[0])>2.4 && ["light","warm","cool"].includes(quad[0].tile);
      if (fixture) {
        // Bake a bright filament behind a ribbed diffuser directly into UV1.
        const rail = span[0]<.2;
        charts.push({quad,lo,span,axis,a,b,fixture:true,rail,w:rail?42:18,h:rail?6:54});
        continue;
      }
      if (name==="Roof" || quad.some(v=>emitters.has(v.tile))) continue;
      const rail = name==="Passage" && span[1]>2 && Math.abs(lo[0])<2.1;
      if(axis<0 || Math.min(span[a],span[b])<(rail ? .11 : .14) || Math.max(span[a],span[b])<.48) continue;
      const [v0,v1,v2] = order.map(id=>vertices[id].xyz);
      const sign = Math.sign((v1[a]-v0[a])*(v2[b]-v0[b]) - (v2[a]-v0[a])*(v1[b]-v0[b]));
      if(!sign) continue;
      const density = name==="Gallery" || name==="GateHall" ? 8 : name==="Bridge" ? 10 : 12;
      const w = Math.ceil(span[a]*density), h = Math.ceil(span[b]*density);
      charts.push({quad,lo,span,axis,a,b,sign,w,h});
    }
  }

  const canvas = createCanvas(size,size), ctx=canvas.getContext("2d");
  const pixels = ctx.createImageData(size,size);
  // sRGB storage keeps near-black occlusion gradients and the sub-1%
  // reflected light in the corridor from collapsing into a single byte.
  const neutral = Math.round(255 * new Color().multiplyScalar(1/lightRange).convertLinearToSRGB().r);
  for (let k=0;k<pixels.data.length;k+=4) {
    pixels.data[k]=pixels.data[k+1]=pixels.data[k+2]=neutral;
    pixels.data[k+3]=255;
  }
  const {shadow,visibility} = contacts(triangles), light = new Color();
  // One shared lens in the top margin for the sides and undersides of
  // the wall strips, the shaded desk lamp and the pendant over the cups.
  for (let j=0;j<=20;j++) for (let i=0;i<=64;i++) {
    const u=(i-32)/32, v=(j-10)/10;
    const fade = Math.min(1,(1-Math.abs(u))*9,(1-Math.abs(v))*6);
    const hot = Math.exp(-u*u*5-v*v*2);
    const value = .035+fade*(.18+.57*(1-v*v)+1.77*hot);
    const k = 4*((j+2)*size + i+12);
    light.setScalar(value/lightRange).convertLinearToSRGB();
    pixels.data[k]=pixels.data[k+1]=pixels.data[k+2]=255*light.r;
  }
  function lens(tile,x,y,z) {
    if (tile!=="warm" && tile!=="cool" || z<=0 || z>=10.4 || Math.abs(x)<2.4) return;
    const uv=(u,v)=>[44.5+31*u,12.5+9*v].map(n=>Math.round(65535*n/size));
    if (y>2.38 && Math.abs(x)>6.29) {
      const centre = (Math.floor(z*3/5.2)+.5)*5.2/3;
      return uv((z-centre)/.722,(y-2.413)/.03);
    }
    if (Math.abs(y-2.153)<.001 && x>3 && x<5) return uv((z-6.689)/.341,(x-3.982)/.211);
    if (y>=1.36 && y<=1.5 && x< -6 && z<3.5) return uv((z-3.19)/.166,(y-1.431)/.07);
  }
  let x=0,y=26,row=0;
  for(const {quad,lo,span,axis,a,b,sign,w,h,fixture,rail} of charts.sort((l,r)=>r.h-l.h)) {
    if (x+w+5>size) { y+=row; x=0; row=0; }
    if (y+h+5>size) throw Error("Increase the light atlas or reduce texel density");
    row = Math.max(row,h+5);
    for(const v of quad) {
      const u = x+2.5 + w*(v.xyz[a]-lo[a])/span[a];
      const t = y+2.5 + h*(v.xyz[b]-lo[b])/span[b];
      v.uv = [u,t].map(n=>Math.round(65535*n/size));
    }
    const p = lo.slice();
    for(let j=0;j<=h;j++)for(let i=0;i<=w;i++) {
      const offset=4*((y+2+j)*size + x+2+i);
      p[a]=lo[a]+i*span[a]/w;
      p[b]=lo[b]+j*span[b]/h;
      if (fixture) {
        const u = rail ? i/w : j/h, v = (rail ? j/h : i/w) - .5;
        const r = (u-.5)**2*8 + v*v;
        const edge = Math.min(u*12,(1-u)*12,1-4*v*v,1);
        const lens = .037 + edge*(.24+1.52*Math.exp(-r*3.7)+.65*Math.exp(-r*24));
        light.setScalar(lens * (1-.12*Math.cos(u*Math.PI*28)));
      } else {
        const ao = shadow(p,axis,sign);
        deckLight(light,...p,undefined,visibility).multiplyScalar(ao);
      }
      light.multiplyScalar(1/lightRange).convertLinearToSRGB();
      pixels.data[offset]=255*light.r;
      pixels.data[offset+1]=255*light.g;
      pixels.data[offset+2]=255*light.b;
    }
    // Duplicate each edge into a two-pixel gutter for WebP chroma filtering.
    for(let j=-2;j<=h+2;j++)for(let i=-2;i<=w+2;i++) {
      const u=Math.min(w,Math.max(i,0)), v=Math.min(h,Math.max(j,0));
      if(i===u && j===v) continue;
      const edge=4*((y+2+v)*size + x+2+u);
      pixels.data.copyWithin(4*((y+2+j)*size + x+2+i),edge,edge+4);
    }
    x+=w+5;
  }
  const add = values => {
    const buffer = Buffer.from(new Uint16Array(values).buffer);
    blocks.push(buffer);
    return doc.bufferViews.push({buffer:0,byteLength:buffer.length})-1;
  };
  for(const {name,bytes,vertices,part,mapped} of batches) {
    const indices=[], coords=[];
    for(const [i,{c,xyz,tile,uv:patch}] of vertices.entries()) {
      const uv=patch ?? lens(tile,...xyz);
      const level = .25*bytes[c] + .64*bytes[c+1] + .11*bytes[c+2];
      if(uv) {
        indices.push(i); coords.push(...uv);
        if (emitters.has(tile)) light.fromArray(bulb(tile,...xyz));
        else light.setRGB(1,1,1);
      } else if(emitters.has(tile)) light.fromArray(bulb(tile,...xyz));
      else {
        deckLight(light,...xyz);
        // Leaf cards see the grow lights at their tips. Keep their roots
        // shaded even with a bright ceiling panel directly overhead.
        if(name==="CrewDetails" && xyz[0]>2.35 && xyz[2]>0 && xyz[2]<5.2) {
          light.multiplyScalar(Math.min(1,.36+.54*Math.max(0,xyz[1]-.8)));
        }
      }
      for(const [k,factor] of [light.r,light.g,light.b].entries()) {
        bytes[c+k]=Math.min(255,Math.round(level*factor));
      }
    }
    if(mapped) part.attributes.TEXCOORD_1 = doc.accessors.push({
      type:"VEC2", componentType:5123, normalized:true, count:vertices.length,
      sparse:{count:indices.length, indices:{bufferView:add(indices),componentType:5123}, values:{bufferView:add(coords)}},
    })-1;
  }
  ctx.putImageData(pixels,0,0);
  const webp = canvas.toBuffer("image/webp",87);
  console.log("Light map:",charts.length,"patches,",y+row,"rows,",webp.length,"bytes");
  return webp;
}
