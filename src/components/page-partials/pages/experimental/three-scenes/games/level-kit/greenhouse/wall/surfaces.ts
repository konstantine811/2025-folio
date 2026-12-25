import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace, Vector2, type Texture } from "three";
import { MeshStandardNodeMaterial } from "three/webgpu";
import { abs, cameraPosition, float, fract, max, min, mix, normalMap, positionWorld, smoothstep, texture, uniform, uv, vec2, vec3 } from "three/tsl";
import { randomSequence } from "../geometry";
import type { Vec3 } from "../../level.types";
import { channels } from "./runoff";

export const maps = ["wall","floor","iron"].flatMap(id =>
  ["","-nor_gl","-rough"].map(s => "/textures/greenhouse-9/" + id + s + ".webp"));

// R = contact shadow, G = seepage, B = stencil. No per-frame texture uploads.
function mask(floor: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = floor ? 2048 : 1024;
  const c = canvas.getContext("2d")!;
  const rand = randomSequence(floor ? 307 : 721);
  c.scale(204.8,204.8);
  c.translate(5,0);
  c.fillStyle = "#fc0000";
  c.fillRect(-5,0,10,10);
  function shade(x:number, y:number, w:number, h:number, strength:number) {
    c.save();
    c.translate(x,y);
    c.scale(w,h);
    const g = c.createRadialGradient(0,0,0,0,0,1);
    g.addColorStop(0,"rgba(0,0,0,"+strength+")");
    g.addColorStop(1,"rgba(0,0,0,0)");
    c.fillStyle = g;
    c.fillRect(-1,-1,2,2);
    c.restore();
  }
  if (floor) {
    for (const x of [-5,5]) shade(x,5,.83,14,.92);
    for (const z of [0,10]) shade(0,z,12,.96,.95);
    for (const x of [-4.86,-1.72,1.72,4.86]) shade(x,0,.87,.88,.95);
    c.globalCompositeOperation = "lighter";
    c.fillStyle = "#0000ff";
    for (let z=1.6; z<4; z+=1.85) c.fillRect(-.075,z,.15,1.25);
    for (const x of [-1.85,1.78]) c.fillRect(x,0,.07,3.2);
    for (let i=0;i<62;i++) {
      const x = rand()*10-5, z = rand()*10;
      const g = c.createRadialGradient(x,z,0,x,z,.31+rand()*1.5);
      g.addColorStop(0,"#006c00");
      g.addColorStop(1,"#000000");
      c.fillStyle = g;
      c.fillRect(x-2,z-2,4,4);
    }
    for (const x of [2.48,-4]) {
      const g = c.createRadialGradient(x,.3,.48,x,.3,2.1);
      g.addColorStop(0,"#00ff00"); g.addColorStop(1,"#000000");
      c.fillStyle = g;
      c.fillRect(x-2.2,0,4.4,3);
    }
  } else {
    for (const x of [-5,-1.65,1.65,5]) shade(x,2.5,.67,9,.96);
    for (const y of [0,5]) shade(0,y,14,.42,.83);
    shade(0,.9,10,.56,.62);
    shade(0,1.4,2.8,.45,.76);
    for (let i=0;i<660;i++) {
      const x = rand()*10-5;
      shade(x,rand()*.75,.012+rand()*.12,1+rand()*4,.08+rand()*.32);
      shade(x,5,.02+rand()*.23,.12+rand()*.58,.26);
    }
    for (const path of channels) {
      shade(path.x,1.5,path.width*9,3+rand()*3,.078);
      c.beginPath();
      for (let y=path.top; y>=0; y-=.02) c.lineTo(path.at(y),5-y);
      c.lineWidth = path.width*3;
      c.strokeStyle = "#0000000e";
      c.stroke();
    }
    c.globalCompositeOperation = "lighter";
    for (const path of channels) {
      c.beginPath();
      for (let y=path.top; y>=0; y-=.02) c.lineTo(path.at(y),5-y);
      for (const [size,green] of [[8,8],[2,26],[.81,125]]) {
        c.strokeStyle = "rgb(0,"+green+",0)";
        c.lineWidth = path.width*size;
        c.stroke();
      }
    }
    c.fillStyle = "#0000ff";
    c.textAlign = "center";
    c.font = "900 1.27px Arial, sans-serif";
    c.fillText("09",-3,2.88,1.6);
    c.font = "bold .15px Arial, sans-serif";
    c.fillText("Т Е П Л И Ц Я",-3,3.14);
    c.fillRect(-3.74,3.27,1.48,.029);
    c.globalCompositeOperation = "source-over";
    c.fillStyle = "#bb0000";
    for (const x of [-3.35,-2.65]) c.fillRect(x-.024,1.97,.048,.935);
  }
  const result = new CanvasTexture(canvas);
  result.anisotropy = 4;
  return result;
}

// A small repeatable noise tile provides breakup at several physical scales.
function noiseTile() {
  const rand = randomSequence(109);
  const map = new DataTexture(Uint8Array.from({length:256*256*4},()=>rand()*256),256,256);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

export function surfaces(images:Texture[], origin?:Vec3) {
  const [x0,y0,z0]=origin ?? [0,0,0];
  const roomXZ=origin ? vec2(positionWorld.z.sub(z0),float(x0).sub(positionWorld.x)) : positionWorld.xz;
  const eyeXZ=origin ? vec2(cameraPosition.z.sub(z0),float(x0).sub(cameraPosition.x)) : cameraPosition.xz;
  const tiles = images.map((original,i) => {
    const m = original.clone();
    m.name = maps[i];
    if (i%3===0) m.colorSpace = SRGBColorSpace;
    m.wrapS = m.wrapT = RepeatWrapping;
    m.anisotropy = 4;
    m.needsUpdate = true;
    return m;
  });
  const [concrete,relief,grain,slab,pits,grit,iron,ironNormal,ironRough] = tiles;
  const wallMask = mask(false), floorMask = mask(true), noise = noiseTile();
  const wall = new MeshStandardNodeMaterial({normalMap:relief, normalScale:new Vector2(1.4,1.4)});
  relief.repeat.set(2,1);
  const front = float(1).sub(smoothstep(.01,.02,roomXZ.y.abs()));
  const p = mix(uv().mul(vec2(10,5)),vec2(roomXZ.x.add(5),positionWorld.y.sub(y0)),front), y = p.y;
  const w = texture(wallMask,p.div(vec2(10,5)));
  const base = texture(concrete,p.div(5)).rgb;
  const dirt = texture(grit,p.div(2.4)).r;
  const flecks = texture(noise,p.mul(.27)).r;
  const mottling = texture(noise,p.mul(.033)).r;
  const wear = smoothstep(.32,.53,flecks.mul(.46).add(mottling.mul(.36)).add(base.g.mul(.77)));

  const stain = texture(noise,p.mul(vec2(.044,.007))).g.mul(.45)
    .add(texture(noise,p.mul(vec2(.21,.019))).b.mul(.28)).add(mottling.mul(.27));
  const moss = smoothstep(.25,.7,stain.add(abs(y.sub(2.5)).mul(.063)));
  const painted = float(1).sub(smoothstep(1.92,1.95,y)).mul(wear);
  const chips = smoothstep(.5,.81,stain.mul(.7).add(flecks.mul(.3)));
  const tracks = w.g.mul(mottling.mul(.6).add(.67));
  const damp = min(tracks.add(float(1).sub(smoothstep(.02,.46,y)).mul(dirt)),1);
  const joints = abs(fract(p.mul(4)).sub(.5));
  const grout = smoothstep(.47,.5,max(joints.x,joints.y)).mul(float(1).sub(smoothstep(1.26,1.27,y)));
  const concreteColor = base.mul(vec3(1.09,1.12,1.11)).mul(mix(1.45,1,smoothstep(1.25,1.28,y)));
  const paint = mix(concreteColor,base.mul(vec3(.18,.55,.53)),painted);
  const undercoat = mix(paint,vec3(.096,.054,.028),chips.mul(.86)).mul(moss.mul(-.73).add(1));
  const markings = mix(undercoat, vec3(.79,.76,.58), w.b.mul(wear).mul(front));
  wall.colorNode = markings.mul(w.r.mul(.79).add(.21)).mul(grout.mul(-.49).add(1))
    .mul(damp.mul(-.38).add(1)).mul(mottling.mul(.2).add(.9));
  wall.roughnessNode = mix(texture(grain,p.div(5)).g.mul(.95),.18,damp);
  const floor = new MeshStandardNodeMaterial();
  const f = uv().mul(10);
  const data = texture(floorMask,uv());
  const n = texture(grit,f.div(3)).r;
  const cloud = texture(noise,f.mul(.007)).g.mul(.41).add(texture(noise,f.mul(.019)).b.mul(.2))
    .add(texture(noise,f.mul(.073)).r.mul(.12));
  const wet = smoothstep(.68,.89,data.g.mul(.9).add(n.mul(.38)).add(cloud));
  const score = abs(fract(f).sub(.5));
  const edges = smoothstep(.493,.5,max(score.x,score.y));
  const tile = texture(slab,f.div(3)).rgb;
  const yellow = tile.mul(vec3(5.5,3.1,.58));
  const foot = uniform(new Vector2(0,3.55));
  const fromBoots = positionWorld.xz.sub(foot).mul(vec2(1.2,1));
  const contact = smoothstep(.01,.81,fromBoots.length()).mul(.78).add(.22);
  floor.colorNode = mix(tile.mul(.93),yellow,data.b.mul(smoothstep(.18,.37,cloud)))
    .mul(data.r).mul(edges.mul(-.68).add(1)).mul(wet.mul(-.48).add(1)).mul(cloud.add(.58)).mul(contact);
  floor.roughnessNode = mix(n.mul(.48).add(.13),n.mul(.06).add(.105),wet);
  floor.normalNode = normalMap(texture(pits,f.div(3)),vec2(mix(.92,.16,wet)));
  // Intersect the reflected viewing ray with the height of each strip light.
  // This avoids a second scene pass for the two wet highlights.
  const slope = roomXZ.sub(eyeXZ).div(max(cameraPosition.y.sub(y0),.08));
  const distortion = texture(pits,f.div(3)).rg.sub(.5).mul(1.9).add(texture(noise,f.mul(.19)).rg.sub(.5).mul(.19));
  function glint(x:number,y:number,z:number,span:number) {
    const hit = roomXZ.add(slope.add(distortion).mul(y)).sub(vec2(x,z));
    const distance = vec2(max(abs(hit.x).sub(span),0),hit.y.mul(.39)).length();
    return float(1).div(distance.mul(distance).mul(36).add(1));
  }
  const warm = vec3(.28,.17,.092).mul(glint(0,3.56,.37,.47));
  const cool = vec3(.3,.46,.48).mul(glint(3.37,3.12,.19,.59));
  const sky = glint(1.435,3.44,9.94,1.08);
  const windowReflection = vec3(.71,.86,.9).mul(sky).mul(1.42);
  floor.emissiveNode = warm.add(cool).add(windowReflection).mul(wet.mul(.68).add(.018)).mul(contact);
  return {wall, floor, iron, ironNormal, ironRough, noise, foot, dispose() {
    for (const map of [...tiles,wallMask,floorMask,noise]) map.dispose();
    wall.dispose();
    floor.dispose();
  }};
}
