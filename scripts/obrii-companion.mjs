// Build PIK from rigid, jointed parts. One skinned draw and one sRGB atlas.
// Run with Node and libjpeg-turbo's cjpeg. No generator code ships to the client.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { Vector3, Euler, Matrix4 } from "three";

const { abs, cos, sin, min, max, hypot, PI, exp, round } = Math;
const clamp = x => min(1, max(0, x));
const mix = (a, b, w) => a.map((v, k) => v + (b[k] - v) * clamp(w));
const ice = [151, 218, 255], cobalt = [74, 128, 232], white = [222, 221, 215];
let seed = 7313;
const rand = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
const grain = Float32Array.from({ length: 256 * 256 }, () => rand() - .5);
function noise(x, y, scale) {
  x /= scale; y /= scale;
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
  const at = (x, y) => grain[(x & 255) + (y & 255) * 256];
  return (1 - v) * (at(i, j) * (1 - u) + at(i + 1, j) * u)
    + v * (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u);
}

const size = 1024;
const rgb = Buffer.alloc(size * size * 3);
const rects = {};
function tile(name, x0, y0, w, h, paint) {
  rects[name] = [x0, y0, w, h];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const pixel = paint((i + .5) / w, (j + .5) / h, i + x0, j + y0);
    const offset = 3 * ((j + y0) * size + x0 + i);
    for (let k = 0; k < 3; k++) rgb[offset + k] = round(255 * clamp(pixel[k] / 255));
  }
}

// A convex smoked display, traces under the glass and a phosphor dot matrix.
// Matching unlit and lit regions let the shader blink without repainting a canvas.
function face(u, v, x, y, on) {
  x %= 512;
  const a = abs(u - .5), b = abs(v - .5);
  const edge = clamp(1.28 - 2.5 * (a ** 3 + b ** 3));
  const bend = u + .32 * (v - .4) ** 2 + .022 * sin(v * 6);
  const reflect = clamp(1 - 3.5 * v) * (bend < .34 || bend > .49 && bend < .69 ? 1 : .33)
    + .60 * exp(-((bend - .124) ** 2) * 55 - (v - .29) ** 2 * 22)
    + .72 * exp(-((bend - .88) ** 2) * 78 - (v - .32) ** 2 * 21);
  const trace = abs((x + max(0, 180 - y) * .54) % 29 - 3) < 1.1 && sin(x * .091) > -.1
    || y % 13 === 1 && (x < 90 || x > 387 || y < 90);
  let c = mix([8, 15, 26], on ? [20, 54, 93] : [20, 31, 47], edge);
  c = mix(c, [146, 207, 252], reflect * .36 + (trace ? .068 : 0));
  if (on) {
    const eye = hypot((a - .29) / .080, (v - .582) / .118);
    const mouth = abs(v - .753 + (a / .063) ** 2 * .021);
    const mask = min(eye, a < .065 ? mouth / .007 : 30);
    const grid = (x % 4 === 0 || y % 4 === 0) ? .64 : 1;
    c = mix(c, [61, 156, 255], .47 * exp(-(mask ** 2) * .54));
    c = mix(c, ice, grid * clamp((1.065 - mask) * 13));
  }
  const gleam = (v < .093 && v > .077 && u > .19 && u < .6 ? .19 : 0);
  return mix(c, [205, 228, 249], gleam).map(k => k + noise(x, y, 2) * 3);
}
for (let i = 0; i < 2; i++) tile(i ? "smile" : "sleep", i * 512, 0, 512, 384, (u,v,x,y) => face(u,v,x,y,i));

const materials = {
  ceramic: white, side: [208, 208, 201], cap: [192, 192, 182], chest: white,
  arm: [142, 149, 159], boot: [191, 193, 191], iron: [90, 94, 97], carbon: [40, 44, 50],
  seam: [21, 24, 29], steel: [159, 164, 171], vent: [62, 66, 74], stripe: cobalt,
};
for (const [index, [name, base]] of Object.entries(materials).entries()) {
  tile(name, index % 4 * 256, 384 + Math.floor(index / 4) * 256, 256, index < 8 ? 256 : 128, (u, v, x, y) => {
    const a = abs(u - .5), b = abs(v - .5), r = hypot(a, b);
    const edge = min(.5 - a, .5 - b, name === "cap" ? abs(.484 - r) : 1);
    const pores = noise(x, y, 1);
    const grime = noise(x, y, 26) * .52 + noise(x, y, 8) * .58 + noise(x, y, 3) * .51 + pores * .39;
    let c = base;
    let seam = 1;
    if (name === "side") {
      seam = min(abs(u - .26 - .13 * max(0, v - .65)), abs(u - .81 - .066 * v));
      if (v > .73 && v < .80 && a > .31 && a < .446 && (u * 23 + v * 8) % 1 < .43) c = materials.seam;
    }
    if (name === "cap") {
      c = r > .458 ? materials.seam : r > .378 ? materials.iron : base;
      seam = min(abs(r - .371), abs(r - .419), abs(r - .457));
      if (r > .274 && r < .368 && abs(Math.sin(3 * Math.atan2(v - .5, u - .5))) < .12) c = materials.iron;
      if (r < .132) c = r > .101 ? materials.carbon : materials.steel;
      if (r < .06) c = base;
    }
    if (name === "chest") {
      seam = min(abs(r - .094), abs(v - .88));
      if (r < .089) c = r > .069 ? materials.iron : [168,185,201];
      if (r < .043) c = cobalt;
      if (v > .137 && v < .212 && a > .238 && a < .379) c = u > .72 ? cobalt : materials.iron;
      if (v > .137 && v < .212 && a > .305 && a < .32) c = white;
      if (a < .201 && v > .756 && v < .787) c = materials.iron;
    }
    if (name === "boot" || name === "arm") {
      if (a < .149 && v > .17 && v < .219) c = materials.carbon;
      if (a < .09 && v > .183 && v < .21) c = name === "boot" ? white : cobalt;
      seam = abs(v - .841 + max(0, a - .26) * .58);
      if (a > .325 && a < .405 && v > .66 && v < .767) c = materials.iron;
    }
    if (name === "vent") c = v % .16 < .098 ? materials.seam : materials.iron;
    const pit = hypot(a - .378, b - .375);
    if (pit < .022 && name !== "cap") c = pit < .013 ? materials.seam : materials.steel;
    if (seam < .006) c = materials.carbon;
    else if (seam < .014) c = mix(c, white, .44);
    const wear = exp(-edge * 32) + .51 * exp(-seam * 60);
    const n = pores * 16 + 18 * grime + noise(x, y, 14) * 8 + noise(x, y, 2) * 7;
    const scratch = abs(Math.sin(x * .19 - y * .098 + noise(x, y, 25) * .22)) < .045 && grime > .21;
    const chip = clamp((grime + .38 * wear - .404) * 4.3);
    const oxidized = mix(c, [55, 49, 40], chip * .96 + (scratch ? .43 : 0));
    return oxidized.map(k => (k + n) * (.965 - .25 * wear + .08 * (1 - v)));
  });
}
const jpg = execFileSync("cjpeg", ["-quality", "83", "-optimize", "-sample", "1x1"], {
  input: Buffer.concat([Buffer.from("P6\n1024 1024\n255\n"), rgb]),
});

// Build in bind space (+Y up, +Z forward). Each vertex belongs to exactly one
// rigid bone. This keeps the mechanisms hard edged even during the walk cycle.
const positions = [], normals = [], coords = [], colors = [], weights = [], joints = [], indices = [];
const bones = [], bind = [];
let owner;
function joint(name, p, parent) {
  owner = bones.length;
  const translation = p.map((v,i) => v - (parent == null ? 0 : bones[parent].p[i]));
  bones.push({ name, p, translation });
  if (parent != null) (bones[parent].children ??= []).push(owner);
  bind.push(...new Matrix4().makeTranslation(...p).invert().elements);
  return owner;
}
function vertex(p, n, tile, u, v, light) {
  const [x,y,w,h] = rects[tile];
  coords.push(round((x + 4 + (w - 8) * u) / size * 65535), round((y + 4 + (h - 8) * (1 - v)) / size * 65535));
  positions.push(...p);
  normals.push(...n.normalize());
  const l = clamp(light * (.85 + .15 * n.y));
  colors.push(round(255 * l), round(255 * l), round(255 * min(1, l * 1.045)), 255);
  joints.push(owner, 0, 0, 0);
  weights.push(255, 0, 0, 0);
  return positions.length / 3 - 1;
}

// Rounded rectangular extrusions, as well as flanges with circular end caps.
function casework(center, dims, material, radius, bevel, options = {}) {
  const [w,h,d] = dims.map(v => v * .5);
  const { face = material, angle = [0,0,0], segments = 1, light = 1, taper = 0, dome = 0 } = options;
  const rot = new Euler(...angle);
  const points = [];
  const circular = radius === w && radius === h;
  for (let i = 0; i < 4; i++) {
    const sx = [1,1,-1,-1][i], sy = [-1,1,1,-1][i];
    for (let j = 0; j < segments + Number(!circular); j++) {
      const a = (i - 1 + j / segments) * PI * .5;
      points.push([(w - radius) * sx, (h - radius) * sy, cos(a), sin(a)]);
    }
  }
  const V = (x, y, z, nx, ny, nz, tile, u, v) =>
    vertex(new Vector3(x * (1 + taper * y / h),y,z).applyEuler(rot).add(new Vector3(...center)),
      new Vector3(nx,ny,nz).applyEuler(rot), tile, u,v,light);
  const join = (a,b) => {
    for (let i=0; i<points.length; i++) {
      const j=(i+1)%points.length;
      indices.push(a+i,a+j,b+i, b+i,a+j,b+j);
    }
  };
  let previous;
  for (const [z, shrink, nz] of [[-d,bevel,-.84],[-d+bevel,0,-.22],[d-bevel,0,.22],[d,bevel,.84]]) {
    const start = positions.length/3;
    for (const [ox,oy,ax,ay] of points) {
      const x = ox + ax * (radius-shrink), y = oy + ay * (radius-shrink);
      V(x,y,z,ax,ay,nz,material,.5 + .49 * (x/w + z/d) * .49,.5 + y/h * .49);
    }
    if (previous != null) join(previous,start);
    previous = start;
  }
  for (const sign of [-1,1]) {
    let outer;
    const tile = sign > 0 ? face : material;
    for (const scale of sign > 0 && dome ? [1,.72,.4] : [1]) {
      const start = positions.length / 3;
      for (const [ox,oy,ax,ay] of points) {
        const x = (ox+ax*(radius-bevel))*scale, y = (oy+ay*(radius-bevel))*scale;
        const bulge = sign > 0 ? dome : 0;
        V(x,y,sign*d + bulge*(1 - scale*scale),x/w*bulge*16,y/h*bulge*16,sign,
          tile,.5+x/(w-bevel)*.5,.5+y/(h-bevel)*.5);
      }
      if (outer != null) join(outer,start);
      outer = start;
    }
    for (let i = 1; i < points.length - 1; i++) {
      if (sign > 0) indices.push(outer,outer+i,outer+i+1);
      else indices.push(outer,outer+i+1,outer+i);
    }
  }
}
function disc(p, r, depth, mat, face, side = 0, segments = 3) {
  casework(p, [2*r,2*r,depth], mat, r, min(depth*.28,r*.16), {
    angle: [0,side*PI/2,0], face, segments,
  });
}
const frame = joint("Frame", [0,.337,0]);
casework([0,.344,0],[.246,.093,.178],"carbon",.028,.008);
casework([0,.362,.064],[.19,.108,.118],"iron",.022,.009,{face:"ceramic",taper:.16});
casework([0,.419,.014],[.145,.07,.138],"seam",.013,.006);
casework([0,.531,0],[.287,.203,.198],"iron",.048,.015,{segments:2,taper:.065});
casework([0,.542,.069],[.28,.20,.168],"ceramic",.037,.013,{angle:[-.20,0,0],taper:-.08,segments:2});
casework([0,.543,.138],[.25,.154,.044],"iron",.019,.006,{face:"chest",angle:[-.20,0,0],taper:-.063});
casework([0,.46,.117],[.177,.027,.066],"carbon",.01,.003,{face:"vent"});
casework([0,.526,-.106],[.198,.136,.046],"carbon",.018,.005,{angle:[0,PI,0],face:"vent"});
casework([0,.664,0],[.158,.119,.118],"iron",.018,.007,{face:"vent"});
disc([0,.699,0],.051,.203,"carbon","cap",1);
joint("Visor", [0,.705,0], frame);
casework([0,.736,.003],[.284,.068,.21],"steel",.028,.01,{taper:.125});
casework([0,.95,-.011],[.546,.44,.433],"ceramic",.078,.032,{segments:4,taper:.028});
casework([0,.955,-.224],[.39,.297,.026],"iron",.049,.006,{angle:[0,PI,0],face:"side",segments:2});
casework([0,.944,.196],[.53,.42,.052],"ceramic",.064,.012,{segments:4});
casework([0,.944,.212],[.495,.368,.045],"seam",.051,.009,{segments:4});
casework([0,.944,.229],[.474,.347,.028],"carbon",.045,.007,{segments:4,face:"smile",dome:.014});
for (const s of [-1,1]) {
  casework([s*.268,.95,-.007],[.378,.364,.026],"ceramic",.053,.006,
    {angle:[0,s*PI/2,0],face:"side",segments:3});
  disc([s*.279,.96,-.004],.121,.029,"carbon","iron",s,5);
  disc([s*.297,.96,-.004],.108,.025,"steel","cap",s,6);
  casework([s*.143,1.17,-.008],[.004,.003,.342],"iron",.001,.0005);
  for (const k of [-1,1]) {
    const x=s*.204,y=.944+k*.143;
    disc([x,y,.244],.023,.013,"seam","seam");
    disc([x,y,.253],.018,.011,"steel","cap");
  }
}
for (const s of [-1,1]) {
  const suffix = s > 0 ? "L" : "R";
  joint("Arm"+suffix, [s*.174,.592,0], frame);
  disc([s*.171,.587,0],.068,.095,"carbon","cap",s);
  casework([s*.193,.595,0],[.119,.102,.152],"steel",.034,.01,{angle:[0,0,s*.22],segments:2});
  casework([s*.201,.518,0],[.076,.1,.072],"carbon",.012,.004);
  casework([s*.221,.448,.011],[.116,.17,.129],"arm",.024,.01,{angle:[-.19,0,s*.18],taper:-.07});
  disc([s*.227,.353,.026],.035,.077,"carbon","cap",s);
  casework([s*.228,.337,.046],[.088,.071,.083],"iron",.021,.007,{face:"steel"});
  for (let i=-1;i<=1;i++) casework([s*.228+.024*i,.317,.078],[.021,.041,.038],"steel",.006,.002,{angle:[.3,0,0]});
  joint("Hip"+suffix,[s*.098,.331,0],frame);
  disc([s*.114,.326,0],.053,.087,"carbon","cap",s);
  casework([s*.107,.252,.014],[.136,.153,.144],"ceramic",.025,.01,{angle:[-.22,0,s*-.066],face:"boot",taper:-.055});
  const knee=joint("Knee"+suffix,[s*.11,.186,.026],owner);
  disc([s*.108,.182,.023],.056,.145,"carbon","cap",s);
  casework([s*.108,.167,.054],[.122,.092,.106],"arm",.022,.007,{angle:[-.15,0,0],taper:.13});
  casework([s*.11,.126,0],[.114,.116,.126],"steel",.019,.008,{angle:[.31,0,0],face:"boot",taper:.12});
  joint("Foot"+suffix,[s*.11,.064,-.018],knee);
  disc([s*.11,.054,-.018],.047,.15,"iron","cap",s);
  casework([s*.11,.025,.033],[.137,.043,.196],"carbon",.014,.006);
  casework([s*.11,.055,.064],[.143,.062,.14],"arm",.016,.006,{angle:[.22,0,0],face:"boot",taper:-.10});
}

const blocks=[], views=[], accessors=[];
function view(bytes) {
  const byteOffset = blocks.reduce((sum,b) => sum+b.length,0);
  blocks.push(bytes,Buffer.alloc((-bytes.length)&3));
  return views.push({ buffer:0, byteOffset, byteLength:bytes.length })-1;
}
function array(values, size, Type = Float32Array, normalized = false) {
  const a = new Type(values);
  const acc = {
    bufferView:view(Buffer.from(a.buffer)), count:a.length/size,
    type:({1:"SCALAR",2:"VEC2",3:"VEC3",4:"VEC4",16:"MAT4"})[size],
    componentType: Type === Float32Array ? 5126 : Type === Uint16Array ? 5123 : 5121,
  };
  if (normalized) acc.normalized=true;
  if (values === positions) {
    const bounds = [0,1,2].map(i=>a.filter((_,j)=>j%3===i));
    acc.min=bounds.map(x=>Math.min(...x));acc.max=bounds.map(x=>Math.max(...x));
  }
  return accessors.push(acc)-1;
}
const attributes = {
  POSITION:array(positions,3), NORMAL:array(normals,3), TEXCOORD_0:array(coords,2,Uint16Array,true),
  COLOR_0:array(colors,4,Uint8Array,true), JOINTS_0:array(joints,4,Uint8Array), WEIGHTS_0:array(weights,4,Uint8Array,true),
};
const doc = {
  asset:{version:"2.0",generator:"Obrii • PIK"}, scene:0, scenes:[{nodes:[0,bones.length]}],
  nodes:[...bones.map(({name,translation,children})=>({name,translation,children})),{name:"PIK",mesh:0,skin:0}],
  skins:[{skeleton:0,joints:bones.map((_,i)=>i),inverseBindMatrices:array(bind,16)}],
  meshes:[{primitives:[{attributes,indices:array(indices,1,Uint16Array),material:0}]}],
  materials:[{name:"Enamel",pbrMetallicRoughness:{baseColorTexture:{index:0},metallicFactor:.12,roughnessFactor:.64}}],
  textures:[{source:0}],images:[{bufferView:view(jpg),mimeType:"image/jpeg"}],
  accessors,bufferViews:views,buffers:[{byteLength:Buffer.concat(blocks).length}],
};
const words = (...args) => Buffer.from(new Uint32Array(args).buffer);
const json=Buffer.from(JSON.stringify(doc)), pad=Buffer.alloc((-json.length)&3,32);
const length=json.length+pad.length, bytes=doc.buffers[0].byteLength;
const output=Buffer.concat([words(0x46546c67,2,28+length+bytes,length,0x4e4f534a),json,pad,words(bytes,0x004e4942),...blocks]);
writeFileSync(new URL("../public/3d-models/obrii/pik.glb",import.meta.url),output);
console.log("PIK",indices.length/3,"triangles",positions.length/3,"vertices",output.length,"bytes");
