import {
  BufferAttribute, BufferGeometry, Color, DataTexture, DynamicDrawUsage, Group, LinearFilter,
  MathUtils, Mesh, MeshStandardMaterial, Vector3, type Matrix4, type Vector3Like,
} from "three";
import type { GroundHit, GroundQuery } from "../../../character-controller/character-animation/foot-ik-core";
import type { LevelObject } from "../level.types";
import { sandColor } from "./desert";
import { PRINT_RADIUS, type DesertTrail } from "./desert-tracks";
import { stalkerPaw } from "./stalker-paw";

const LIMIT = 96, RANGE = 15, MAX_DENTS = 4;
const DELAY = 2, FADE = 1;
const COLS = 4, ROWS = 6, VERTICES = (COLS+1)*(ROWS+1);
const GRAINS = 128;
type Contact = "walk" | "sprint" | "takeoff" | "land";

function decals() {
  const geometry = new BufferGeometry();
  const attribute = (size: number) => new BufferAttribute(new Float32Array(LIMIT*VERTICES*size),size);
  const position=attribute(3), normal=attribute(3), uv=attribute(2), color=attribute(4).setUsage(DynamicDrawUsage);
  geometry.setAttribute("position",position);
  geometry.setAttribute("normal",normal);
  geometry.setAttribute("uv",uv);
  geometry.setAttribute("color",color);
  const indices = [];
  for (let i=0; i<LIMIT; i++) for (let j=0; j<ROWS; j++) for (let k=0; k<COLS; k++) {
    const a=i*VERTICES+j*(COLS+1)+k, b=a+COLS+1;
    indices.push(a,b,a+1,b,b+1,a+1);
  }
  geometry.setIndex(indices);
  const { map, normalMap, pressure }=stalkerPaw();
  const mesh = new Mesh(geometry,new MeshStandardMaterial({
    map, normalMap, vertexColors:true, roughness:.98, transparent:true, depthWrite:false,
    polygonOffset:true, polygonOffsetFactor:-1, polygonOffsetUnits:-1,
  }));
  mesh.receiveShadow = true;
  return { mesh, pressure, position, normal, uv, color, wind:new Float32Array(LIMIT*VERTICES) };
}

// Both the fine spray and the soft drifting dust share one draw. Keep
// normals pointing up so their lighting follows the sand as the camera turns.
function particles() {
  const geometry=new BufferGeometry();
  const position=new BufferAttribute(new Float32Array(GRAINS*12),3).setUsage(DynamicDrawUsage);
  const color=new BufferAttribute(new Float32Array(GRAINS*16),4).setUsage(DynamicDrawUsage);
  const normal=new BufferAttribute(new Float32Array(GRAINS*12),3);
  const uv=new BufferAttribute(new Float32Array(GRAINS*8),2);
  const indices=[];
  for (let i=0; i<GRAINS*4; i+=4) {
    for (let j=0; j<4; j++) normal.setY(i+j,1);
    uv.setXY(i,0,0).setXY(i+1,1,0).setXY(i+2,1,1).setXY(i+3,0,1);
    indices.push(i,i+1,i+2,i,i+2,i+3);
  }
  geometry.setIndex(indices);
  geometry.setAttribute("position",position);
  geometry.setAttribute("color",color);
  geometry.setAttribute("normal",normal);
  geometry.setAttribute("uv",uv);
  const pixels=new Uint8Array(64*64*4).fill(255);
  for (let i=0; i<64*64; i++) {
    const x=(i%64-31.5)/32, y=(Math.floor(i/64)-31.5)/32;
    const r=Math.hypot(x,y)+.045*Math.sin(14*x+5*y)*Math.cos(11*y-2*x);
    pixels[i*4+3]=255*(1-MathUtils.smoothstep(r,.05,.96))*(.8+.2*Math.random());
  }
  const map=new DataTexture(pixels,64,64);
  map.magFilter=map.minFilter=LinearFilter;
  map.needsUpdate=true;
  const mesh=new Mesh(geometry,new MeshStandardMaterial({
    map, vertexColors:true, transparent:true, depthWrite:false, roughness:1,
  }));
  mesh.renderOrder=1;
  return {mesh,position,color};
}

// The independent Sand field renders a layer above its collider and tapers
// to zero at its borders. Only place decals on the exposed sand surface.
function fieldHeight(field: LevelObject, point: Vector3) {
  const [x,y,z]=field.position, [w,h,d]=field.scale;
  const edge=Math.min(.6,w/2,d/2);
  const u=w/2-Math.abs(point.x-x), v=d/2-Math.abs(point.z-z);
  return y+h*MathUtils.smoothstep(u,0,edge)*MathUtils.smoothstep(v,0,edge);
}

/** World-space, shared by all hunters and all sand tiles in one Play session. */
export class StalkerTracks {
  readonly group = new Group();
  private readonly batch = decals();
  private readonly marks = Array.from({length:LIMIT}, () => ({
    point:new Vector3(), age:0, delay:0, strength:0, id:0, trail:undefined as DesertTrail | undefined,
  }));
  private dents = 0;
  private readonly grains = particles();
  private readonly spray = Array.from({length:GRAINS}, () => ({
    point:new Vector3(), velocity:new Vector3(), tint:new Color(), age:0, lifetime:0, size:0, dust:false,
  }));
  private grain = 0;
  private readonly right = new Vector3(1,0,0);
  private readonly up = new Vector3(0,1,0);
  private readonly point = new Vector3();
  private readonly direction = new Vector3();
  private readonly vertex = new Vector3();
  private readonly tint = new Color();

  constructor(private trails: DesertTrail[], private fields: LevelObject[]) {
    this.group.name = "Stalker sand tracks";
    this.group.userData.camExcludeCollision = true;
    for (const mesh of [this.batch.mesh,this.grains.mesh]) {
      mesh.frustumCulled=false;
      mesh.raycast=()=>{};
      // Let Play warm up both materials with a degenerate triangle.
      mesh.geometry.setDrawRange(0,3);
      this.group.add(mesh);
    }
  }

  // Called only on a planted step, the push off, or the landing key.
  contact(kind: Contact, ankle: Vector3, toe: Vector3, side: number, floorY: number, viewer: Vector3Like, ground: GroundQuery) {
    const p=this.point, dir=this.direction.subVectors(toe,ankle).setY(0);
    if (dir.lengthSq()<.0001) return;
    dir.normalize();
    p.copy(ankle).addScaledVector(dir,.112).setY(floorY);
    if (p.distanceToSquared(viewer)>RANGE*RANGE) return;
    const hit=ground(p.x,p.z,floorY+.55,1.1);
    if (!hit || hit.ny<.6) return;
    p.y=hit.y;
    let surface=this.fields.find(f=>Math.abs(f.position[1]-p.y)<.025 && fieldHeight(f,p)>f.position[1]);
    let trail: DesertTrail | undefined;
    if (surface) p.y=fieldHeight(surface,p);
    else for (const desert of this.trails) {
      if (!desert.settings.trackDelay) continue;
      surface=desert.project(p);
      if (surface) {
        trail=desert;
        break;
      }
    }
    if (!surface) return;
    this.tint.set(surface.color ?? (trail ? sandColor : "#dcbb84"));
    // Reuse the oldest slot under pressure, never evict a player contact.
    let slot=0;
    for (let i=0; i<LIMIT; i++) {
      if (!this.marks[i].delay) { slot=i; break; }
      if (this.marks[i].age>this.marks[slot].age) slot=i;
    }
    const mark=this.marks[slot];
    if (mark.delay) this.release(slot);
    mark.point.copy(p);
    mark.age=0;
    mark.delay=Math.min(DELAY,trail?.settings.trackDelay ?? DELAY);
    mark.strength=kind==="land" ? 1 : kind==="walk" ? .78 : .9;
    if (kind==="land" && trail && trail.settings.trackDepth && this.dents<MAX_DENTS) {
      mark.trail=trail;
      mark.id=trail.indent(p,this.vertex.copy(p).add(dir),side,{
        pressure:this.batch.pressure, delay:mark.delay, fade:FADE,
      });
      this.dents++;
    } else {
      this.writeDecal(slot,side,hit,surface,trail);
    }
    if (kind!=="walk") this.scatter(kind,p,dir,side);
  }

  // Drape a small grid over the real dune triangles, including across
  // streamed seams. One central ground query per foot is enough.
  private writeDecal(slot: number, side: number, hit: GroundHit, surface: LevelObject, trail?: DesertTrail) {
    const {position,normal,color,uv,wind}=this.batch;
    const { point:p, strength }=this.marks[slot];
    const dir=this.direction;
    const angle=MathUtils.degToRad(trail?.settings.wind ?? 0)-surface.rotation[1];
    const wx=Math.cos(angle), wz=Math.sin(angle);
    const scale=(trail?.settings.trackSize ?? 100)/100;
    let k=slot*VERTICES;
    for (let j=0; j<=ROWS; j++) for (let i=0; i<=COLS; i++,k++) {
      const u=i/COLS, v=j/ROWS;
      const x=(2*u-1)*PRINT_RADIUS, z=(2*v-1)*PRINT_RADIUS;
      const dx=x*dir.z+z*dir.x, dz=z*dir.z-x*dir.x;
      const q=this.vertex.set(p.x+dx*scale,p.y,p.z+dz*scale);
      if (!trail) q.y=fieldHeight(surface,q);
      else if (!trail.project(q,Infinity)) q.copy(p);
      position.setXYZ(k,q.x,q.y+.002,q.z);
      normal.setXYZ(k,hit.nx,hit.ny,hit.nz);
      uv.setXY(k,side>0 ? u : 1-u,v);
      color.setXYZW(k,this.tint.r,this.tint.g,this.tint.b,strength);
      wind[k]=MathUtils.clamp(.225+1.15*(dx*wx+dz*wz),0,.45);
    }
    position.needsUpdate=normal.needsUpdate=uv.needsUpdate=color.needsUpdate=true;
  }

  private release(slot: number) {
    const mark=this.marks[slot];
    if (mark.trail) {
      mark.trail.removeIndent(mark.id);
      mark.trail=undefined;
      mark.id=0;
      this.dents--;
    } else {
      const {position}=this.batch;
      position.array.fill(0,slot*VERTICES*3,(slot+1)*VERTICES*3);
      position.needsUpdate=true;
    }
    mark.delay=0;
  }

  private scatter(kind: Contact, p: Vector3, dir: Vector3, side: number) {
    const sprint=kind==="sprint", land=kind==="land";
    const count=sprint ? 5 : land ? 14 : 20;
    for (let i=0; i<count; i++) {
      const g=this.spray[this.grain++%GRAINS];
      const across=(Math.random()-.5)*.16;
      g.point.set(p.x+dir.z*across,p.y+.025,p.z-dir.x*across);
      const forward=land ? Math.random()*3-1 : -(1+Math.random()*2.9);
      const lateral=side*(Math.random()-.25)*(land ? 3 : 1.6);
      const up=(1.1+Math.random()*2.2)*(sprint ? .63 : 1);
      g.velocity.set(dir.x*forward+dir.z*lateral,up,dir.z*forward-dir.x*lateral);
      g.dust=i%5===0;
      if (g.dust) g.velocity.multiplyScalar(.52);
      g.tint.copy(this.tint).multiplyScalar(g.dust ? 1.32 : .55+Math.random()*.9);
      g.size=(g.dust ? .18+Math.random()*.17 : .007+.012*Math.random())*(sprint ? .6 : 1);
      g.age=sprint ? -.12 : 0; // kick at toe-off after the loaded stance
      g.lifetime=g.dust ? .42+.25*Math.random() : 2*up/14;
    }
  }

  advance(dt: number, viewer: Vector3Like, camera?: Matrix4) {
    const {mesh,color,wind}=this.batch;
    let last=0;
    for (let i=0; i<LIMIT; i++) {
      const mark=this.marks[i];
      if (!mark.delay) continue;
      mark.age+=dt;
      const distance=mark.point.distanceToSquared(viewer);
      if (mark.age>=mark.delay+FADE || distance>RANGE*RANGE) {
        this.release(i);
        continue;
      }
      if (mark.trail) continue;
      last=i+1;
      const opacity=mark.strength*(1-MathUtils.smoothstep(distance,(RANGE-2)**2,RANGE*RANGE));
      const fade=(mark.age-mark.delay)/FADE;
      for (let k=i*VERTICES; k<(i+1)*VERTICES; k++) {
        color.setW(k,opacity*(1-MathUtils.smoothstep(fade,wind[k],wind[k]+.55)));
      }
    }
    mesh.visible=last>0;
    if (last) {
      color.needsUpdate=true;
      mesh.geometry.setDrawRange(0,last*ROWS*COLS*6);
    }
    if (camera) {
      this.right.setFromMatrixColumn(camera,0);
      this.up.setFromMatrixColumn(camera,1);
    }
    this.advanceSpray(dt,viewer);
  }

  private advanceSpray(dt: number, viewer: Vector3Like) {
    const {mesh,position,color}=this.grains;
    const {right,up,vertex}=this;
    let count=0;
    for (const g of this.spray) {
      if (g.age>=g.lifetime) continue;
      g.age+=dt;
      if (g.age<=0 || g.age>=g.lifetime || g.point.distanceToSquared(viewer)>RANGE*RANGE) continue;
      const t=g.age/g.lifetime;
      const size=g.size*(g.dust ? .25+Math.sqrt(t) : 1-t*t);
      const alpha=g.dust ? .44*(1-t)**2 : 1-t*t;
      // Fine dust loses momentum in air. Heavier grains follow an arc.
      vertex.copy(g.point).addScaledVector(g.velocity,g.dust ? (1-Math.exp(-4*g.age))*.25 : g.age);
      if (!g.dust) vertex.y-=7*g.age*g.age;
      for (let j=0; j<4; j++) {
        const x=(j===1 || j===2 ? size : -size), y=(j<2 ? -size : size)*.8;
        const k=count*4+j;
        position.setXYZ(k,vertex.x+right.x*x+up.x*y,vertex.y+right.y*x+up.y*y,vertex.z+right.z*x+up.z*y);
        color.setXYZW(k,g.tint.r,g.tint.g,g.tint.b,alpha);
      }
      count++;
    }
    mesh.visible=count>0;
    mesh.geometry.setDrawRange(0,count*6);
    if (count) position.needsUpdate=color.needsUpdate=true;
  }

  dispose() {
    this.marks.forEach((mark,i)=>{ if (mark.delay) this.release(i); });
    for (const {mesh} of [this.batch,this.grains]) {
      mesh.geometry.dispose();
      mesh.material.map?.dispose();
      mesh.material.normalMap?.dispose();
      mesh.material.dispose();
    }
  }
}
