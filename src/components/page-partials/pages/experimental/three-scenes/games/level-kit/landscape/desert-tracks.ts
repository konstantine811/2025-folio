import {
  BufferGeometry, Euler, BufferAttribute, Group, Matrix4, Mesh, Quaternion, Vector3,
  type Material,
} from "three";
import type { FootIKSolver, GroundQuery } from "../../../character-controller/character-animation/foot-ik-core";
import type { LevelObject } from "../level.types";
import type { DesertField, DesertSettings } from "./desert";
import { reliefOf, reliefShape } from "./reliefs.ts";

// Short-lived impacts share the terrain grid with player footprints. Positive
// pressure compresses the surface, negative pressure raises a rim.
export type SandImpact = {
  pressure: (lateral: number, forward: number) => number;
  delay: number;
  fade: number;
};

export type Print = {
  age: number; weight: number; load: number; loaded: boolean; fade: number; seed: number; id: number;
  x: number; z: number; dx: number; dz: number; side: number;
  windX: number; windZ: number; phase: number;
  impact?: SandImpact;
};

export const STEP = .014;
export const PRINT_RADIUS = .23; // Includes the bank and the normal samples beyond it.
const STANCE_DURATION = .48;
// Do not consume an entire settling animation on a single stalled frame.
const stanceDelta = (delta: number) => Math.min(.05,delta);

// Begin taking weight at contact, easing to rest as the sand compacts.
// Both the IK offset and the sand deformation use this same curve.
function compression(age: number, standing: boolean, impact?: SandImpact) {
  const t = Math.min(1, age / (standing ? STANCE_DURATION : impact ? .16 : .24));
  return standing ? t*(1+t-t*t) : t*t*(3-2*t);
}

// Smooth falloff reaches the surrounding sand with a horizontal tangent.
function pressure(x: number, z: number) {
  const t = Math.max(0,1-x*x-z*z);
  return t*t;
}

// Cache the contact profile at the vertex and its four normal samples.
// Wind only changes the weights, never the local shape of a step.
const PROFILE_STRIDE = 2 + 5*3;
function profile(p: Print, a: number, b: number, out: Float32Array, k: number) {
  const u = (a*p.dz-b*p.dx)*p.side;
  const v = a*p.dx+b*p.dz;
  // Only broad variations belong in the relief. Grain-sized ridges alias
  // against the patch grid and produce alternating bright and dark teeth.
  const drift = Math.sin(21*v+8*u+p.seed);
  // Wind fills the upwind end first. A broad, uneven front softens the
  // rim before filling the hollow. Coordinates are local to the print,
  // so a footprint split between tiles has the same erosion on both.
  const delay = Math.max(0,Math.min(.45,.225+(a*p.windX+b*p.windZ)*1.15+.025*drift));
  if (p.impact) {
    const depth = p.impact.pressure(u, v);
    out[k] = Math.max(0, depth);
    out[k+1] = Math.max(0, -depth);
    out[k+2] = delay;
    return;
  }
  // A continuous sole avoids hard creases where separate pressure
  // lobes used to meet. Keep a narrower, shallower inner arch.
  const arch = pressure((v+.022)/.081,0);
  const lateral = u-.011*arch+.0015*drift;
  const end = Math.max(0,Math.abs(v)-.083);
  const distance = Math.sqrt(lateral*lateral+end*end);
  const width = .071+.044*v-.012*arch;
  const sole = pressure(distance/width,0);
  const load = (.96-.4*v-.33*arch)*(1-.12*pressure((v-.137)/.064,0));
  const depth = load+p.load*(1-load)*.75;

  // One soft bank follows the same contour through loading and release.
  const bank = pressure((distance-width+.004-.008*p.load)/.046,0);
  const height = (.55+1.85*p.load)*(1+.065*drift);
  out[k]=sole*depth; out[k+1]=bank*height; out[k+2]=delay;
}

// Only store samples that can affect the sole, its bank or its shadow.
function bakePrint(p: Print, grid: Float32Array, scale: number, out: Float32Array) {
  let start=0;
  for(let i=0;i<grid.length;i+=6) {
    const ax=grid[i]-p.x, az=grid[i+1]-p.z;
    const a=ax/scale, b=az/scale;
    if (a*a+b*b>PRINT_RADIUS*PRINT_RADIUS) continue;
    const lateral=a*p.dz-b*p.dx, end=Math.max(0,Math.abs(a*p.dx+b*p.dz)-.085);
    if (!p.impact && lateral*lateral+end*end>.15*.15) continue;
    const shade=p.load ? .36*p.load*pressure(lateral/.115,end/.1) : 0;
    out[start]=i/6;
    out[start+1]=shade;
    profile(p,a,b,out,start+2);
    profile(p,a+STEP,b,out,start+5);
    profile(p,a-STEP,b,out,start+8);
    profile(p,a,b+STEP,out,start+11);
    profile(p,a,b-STEP,out,start+14);
    let empty=!shade;
    for(let j=start+2;empty && j<start+PROFILE_STRIDE;j+=3) {
      if(out[j] || out[j+1]) empty=false;
    }
    if(!empty) start+=PROFILE_STRIDE;
  }
  return out.slice(0,start);
}

// Per vertex: five pairs of maximum pressure and rim height, then shadow.
function composite(out: Float32Array, data: Float32Array, p: Print) {
  for(let i=0;i<data.length;i+=PROFILE_STRIDE) {
    const base=data[i]*11;
    out[base+10]=Math.max(out[base+10],p.weight*data[i+1]);
    for(let j=0;j<5;j++) {
      const k=i+2+j*3, dst=base+j*2;
      const t=Math.max(0,Math.min(1,(p.fade-data[k+2])/.55));
      const amount=1-t*t*(3-2*t);
      const weight=p.weight*amount;
      // Cavities remain readable on the shaded side of a dune. Erode
      // their occlusion on the same wind front as the displacement.
      if (j===0 && p.impact) out[base+10]=Math.max(out[base+10],weight*Math.min(.51,.2*data[k]));
      out[dst]=Math.max(out[dst],weight*data[k]);
      out[dst+1]=Math.max(out[dst+1],weight*amount*data[k+1]);
    }
  }
}

export interface SandCompute {
  material: Material;
  flush(): void;
  create(patch: BufferGeometry, capacity: number): (next?: Print[])=>void;
}

/** Small play-only patches replace the exact triangles under recent steps.
 * The original heightfield stays intact for Rapier, IK and the next step. */
export class DesertTracks {
  readonly group = new Group();
  private readonly inverse: Matrix4;
  private readonly transform: Matrix4;
  private readonly sample = new Vector3();
  private readonly prints: Print[] = [];
  private readonly patches = new Map<number, Mesh>();
  private readonly updates = new Map<number, {
    edges:string; capacity:number; gpu:boolean;
    update:(next?:Print[])=>void;
  }>();
  private scratch = new Float32Array(0);
  private profileScratch = new Float32Array(0);
  private elapsed = 0;
  private readonly block: number;
  private readonly ankle = new Vector3();
  private readonly toe = new Vector3();
  private readonly original;

  constructor(private field: DesertField, private object: LevelObject, readonly gpu?: SandCompute) {
    const rotation = new Quaternion().setFromEuler(new Euler(...object.rotation));
    this.transform = new Matrix4().compose(new Vector3(...object.position), rotation, new Vector3(1,1,1));
    this.inverse = this.transform.clone().invert();
    this.original = field.geometry.index!.array.slice();
    // Group fine terrain cells into roughly metre-sized patches.
    this.block = Math.max(1, Math.round(field.cols / Math.max(.1,object.scale[0])));
  }

  // The visible index has holes wherever a detailed patch takes over.
  // Shadow passes instead draw this continuous, undeformed grid once.
  createShadowGeometry() {
    const proxy = new BufferGeometry();
    proxy.setAttribute("position", this.field.geometry.attributes.position.clone());
    proxy.setIndex(new BufferAttribute(this.original, 1));
    return proxy;
  }

  // Render with the same material as the surrounding terrain.
  material?: Material;

  private height(a: Vector3) {
    const [w,h,d] = this.object.scale;
    const { cols, rows, heights } = this.field;
    const u = (a.x/w+.5)*cols, v = (a.z/d+.5)*rows;
    if (u<0 || v<0 || u>=cols || v>=rows) return;
    const col = Math.floor(u), row = Math.floor(v);
    const fx = u-col, fz = v-row;
    const i = col*(rows+1)+row;
    const y = fx+fz<=1
      ? heights[i]*(1-fx-fz) + heights[i+1]*fz + heights[i+rows+1]*fx
      : heights[i+rows+2]*(fx+fz-1) + heights[i+1]*(1-fx) + heights[i+rows+1]*(1-fz);
    return y*h;
  }

  // Project the corners of a decal onto the same triangles as Rapier,
  // without a raycast per vertex. Validate the contact centre first.
  project(point: Vector3, tolerance: number) {
    const local = this.sample.copy(point).applyMatrix4(this.inverse);
    const y = this.height(local);
    if (y === undefined || Math.abs(local.y-y) > tolerance) return;
    point.copy(local).setY(y).applyMatrix4(this.transform);
    return this.object;
  }

  stamp(heel: Vector3, toe: Vector3, side: number, id=0, adjacent=false, age=0, batch?: Set<number>, impact?: SandImpact) {
    const { trackSize, trackDelay, trackFade } = this.field.settings;
    if (!trackDelay || (id>=0 && age>=trackDelay+trackFade)) return false;
    const a = this.ankle.copy(heel).applyMatrix4(this.inverse);
    const b = this.toe.copy(toe).applyMatrix4(this.inverse);
    const [w,,d] = this.object.scale;
    const relief = reliefOf(this.object), shape = relief && reliefShape(relief);
    if (shape?.lake) {
      const { x,z,rx,rz } = shape.lake;
      if (Math.hypot((a.x/w*shape.size[0]-x)/rx, (a.z/d*shape.size[2]-z)/rz) < .94) return false;
    }
    if (!adjacent) {
      const y = this.height(a);
      if (y === undefined || Math.abs(a.y-y) > .025) return false;
    }
    const length = Math.hypot(b.x-a.x,b.z-a.z);
    if (length < .025) return false;
    const dx = (b.x-a.x)/length, dz = (b.z-a.z)/length;
    const offset = impact ? 0 : .07*trackSize/100;
    const wind = this.field.settings.wind*Math.PI/180;
    const p = {
      x: a.x+offset*dx, z: a.z+offset*dz, dx, dz, side, id, impact,
      seed: heel.x*11+heel.z*7, age, weight: compression(age,id<0,impact),
      loaded:id<0, load: id<0 ? 1 : 0, fade:id>=0 && age>=trackDelay ? (age-trackDelay)/trackFade : -1,
      windX:Math.cos(wind), windZ:Math.sin(wind),
      // Nearby prints share a refresh slot. World coordinates also keep
      // both halves of a footprint on adjoining tiles in sync.
      phase: Math.floor(heel.x/2)*.41421356+Math.floor(heel.z/2)*.61803399,
    };
    const radius = PRINT_RADIUS*trackSize/100;
    if (Math.abs(p.x)>w/2+radius || Math.abs(p.z)>d/2+radius) return false;
    this.prints.push(p);
    this.changed(p,batch);
    return true;
  }

  // Keep the existing patch, orientation and grain pattern as the foot
  // lifts. Confirmation starts the lifetime clock without resetting depth.
  setContact(id: number, loaded: boolean, confirmedId?: number) {
    const p=this.prints.find(print=>print.id===id);
    if (!p) return;
    p.loaded=loaded;
    if (confirmedId!==undefined) {
      p.id=confirmedId;
      p.age=0;
    }
  }

  removePrint(id: number, batch?: Set<number>) {
    const index = this.prints.findIndex(p=>p.id===id);
    if (index<0) return;
    this.changed(this.prints.splice(index,1)[0],batch);
  }

  private changed(p: Print, batch?: Set<number>) {
    const keys = batch ?? new Set<number>();
    this.touch(p,keys);
    if (!batch) this.flush(keys);
  }

  flush(keys: Set<number>) {
    for (const key of keys) this.rebuild(key);
  }

  advance(delta: number, elapsed=this.elapsed+delta) {
    this.elapsed=elapsed;
    if (!this.prints.length || delta<=0) return;
    const dirty = new Set<number>(), remove = new Set<number>();
    for (let i=this.prints.length-1;i>=0;i--) {
      const p=this.prints[i];
      const trackDelay=p.impact?.delay ?? this.field.settings.trackDelay;
      const trackFade=p.impact?.fade ?? this.field.settings.trackFade;
      p.age+=p.id<0 ? stanceDelta(delta) : delta;
      if (p.id>=0 && p.age>=trackDelay+trackFade) {
        this.prints.splice(i,1);
        this.touch(p,remove);
        continue;
      }
      if (p.id>=0 && p.age>=trackDelay) {
        const before=p.fade;
        p.fade=(p.age-trackDelay)/trackFade;
        // Refresh a region at most 30 times/sec, with at least 180
        // increments for slow fades. Contact animation still runs every frame.
        const rate=Math.min(30,180/trackFade);
        if (before>=0 && Math.floor((elapsed-delta)*rate+p.phase)===Math.floor(elapsed*rate+p.phase)) continue;
        p.weight=1;
      } else {
        const load=p.loaded ? 1 : 0;
        if (p.weight===1 && p.load===load) continue;
        const step=stanceDelta(delta)/.16;
        p.load+=Math.max(-step,Math.min(step,load-p.load));
        // Keep the lifetime on the world clock, but even after a hitch
        // let footprints take at least four frames to reach full depth.
        const weight = compression(p.age,p.id<0,p.impact);
        p.weight=Math.max(p.weight,p.impact ? weight : Math.min(weight,p.weight+.25));
      }
      this.touch(p,dirty);
    }
    for (const key of remove) this.rebuild(key);
    for (const key of dirty) if (!remove.has(key)) this.updates.get(key)?.update();
  }

  private touch(p: Print, dirty: Set<number>) {
    const radius = PRINT_RADIUS*this.field.settings.trackSize/100;
    const [w,,d] = this.object.scale;
    const { cols, rows } = this.field;
    const start = (x: number, length: number, n: number) =>
      Math.max(0,Math.floor(((x-radius)/length+.5)*n/this.block)*this.block);
    for (let r=start(p.z,d,rows); r<rows && (r/rows-.5)*d<=p.z+radius; r+=this.block) {
      for (let c=start(p.x,w,cols); c<cols && (c/cols-.5)*w<=p.x+radius; c+=this.block) {
        dirty.add(r*cols+c);
      }
    }
  }

  private rebuild(key: number) {
    const radius = PRINT_RADIUS*this.field.settings.trackSize/100;
    const previous = this.patches.get(key);
    const { cols, rows, geometry } = this.field;
    const [w,,d] = this.object.scale;
    const x0 = key%cols, z0 = Math.floor(key/cols);
    const x1 = Math.min(cols,x0+this.block), z1 = Math.min(rows,z0+this.block);
    const prints = this.prints.filter(p => p.x+radius >= (x0/cols-.5)*w && p.x-radius <= (x1/cols-.5)*w
      && p.z+radius >= (z0/rows-.5)*d && p.z-radius <= (z1/rows-.5)*d);
    const index = geometry.index!.array;
    const base = geometry.attributes.position, normal = geometry.attributes.normal;
    const width = w/cols, depth = d/rows;
    const steps = Math.max(1, Math.min(112, Math.ceil(Math.max(width,depth)/STEP)));
    // Reuse the mesh and its GPU buffers whenever the shared boundary
    // topology is unchanged, including repeat visits to the same patch.
    let edges="";
    if (prints.length) for (let r=z0;r<z1;r++) for (let c=x0;c<x1;c++) {
      // Keep shared edges coarse unless a print actually crosses the edge.
      // This avoids T-junction pinholes between the replacement and original grid.
      const left=(c/cols-.5)*w, top=(r/rows-.5)*d;
      const crossX = (x: number) => prints.some(p => Math.abs(p.x-x)<=radius && p.z>=top-radius && p.z<=top+depth+radius);
      const crossZ = (z: number) => prints.some(p => Math.abs(p.z-z)<=radius && p.x>=left-radius && p.x<=left+width+radius);
      const west=crossX(left), east=crossX(left+width), north=crossZ(top), south=crossZ(top+depth);
      edges+=String.fromCharCode(+west+2*(+east)+4*(+north)+8*(+south));
    }
    // The compute kernel specialises in shoe soles. Bake rare, custom
    // impressions with the CPU sampler, including any overlapping shoes.
    const gpu=prints.length<=512 && !prints.some(p=>p.impact) ? this.gpu : undefined;
    const cached=this.updates.get(key);
    if(cached && cached.gpu===!!gpu && cached.edges===edges && prints.length<=cached.capacity) {
      cached.update(prints);
      return;
    }
    if (!previous || !prints.length) geometry.index!.needsUpdate=true;
    if (previous) {
      this.group.remove(previous);
      previous.geometry.dispose();
      this.patches.delete(key);
      this.updates.delete(key);
    }
    if (!prints.length) {
      for (let r=z0;r<z1;r++) {
        const start=(r*cols+x0)*6, end=(r*cols+x1)*6;
        index.set(this.original.subarray(start,end),start);
      }
      return;
    }

    // Write directly into final buffers. No temporary JS arrays or copies.
    const cells=(z1-z0)*(x1-x0);
    const count=cells*(steps+1)**2;
    // Grow the uniform block only when the local overlap outgrows it.
    // Extremely dense patches retain the CPU path instead of truncating history.
    const capacity=gpu ? Math.max(16,2**Math.ceil(Math.log2(prints.length))) : Infinity;
    const samples=gpu ? undefined : new Float32Array(count*6);
    const pos=new Float32Array(count*3), normals=new Float32Array(count*3);

    const Index=count>65535 ? Uint32Array : Uint16Array;
    const indices=new Index(cells*steps*steps*6);
    let vertex=0, cursor=0;
    for (let r=z0; r<z1; r++) for (let c=x0; c<x1; c++) {
      const cell = (r*cols+c)*6;
      index.fill(0,cell,cell+6);
      const a = r*(cols+1)+c, b = a+cols+1;
      const mask=edges.charCodeAt((r-z0)*(x1-x0)+c-x0);
      const west=mask&1, east=mask&2, north=mask&4, south=mask&8;
      const start = vertex;
      for (let j=0;j<=steps;j++) for (let i=0;i<=steps;i++) {
        let u=i/steps, v=j/steps;
        if ((i===0 && !west) || (i===steps && !east)) v=Math.round(v);
        if ((j===0 && !north) || (j===steps && !south)) u=Math.round(u);
        const lower = u+v<=1;
        const corner = lower ? a : b+1;
        const wx=lower ? u : 1-v, wz=lower ? v : 1-u, wc=Math.abs(1-u-v);
        const x=(c+u)/cols-.5, z=(r+v)/rows-.5;
        const y=base.getY(corner)*wc+base.getY(a+1)*wx+base.getY(b)*wz;
        const q=vertex*3;
        pos[q]=x; pos[q+1]=y; pos[q+2]=z;
        const nx=normal.getX(corner)*wc+normal.getX(a+1)*wx+normal.getX(b)*wz;
        const ny=normal.getY(corner)*wc+normal.getY(a+1)*wx+normal.getY(b)*wz;
        const nz=normal.getZ(corner)*wc+normal.getZ(a+1)*wx+normal.getZ(b)*wz;
        normals[q]=nx; normals[q+1]=ny; normals[q+2]=nz;
        const s=vertex++*6;
        if (samples) {
          samples[s]=x*w; samples[s+1]=z*d; samples[s+2]=y;
          samples[s+3]=nx; samples[s+4]=ny; samples[s+5]=nz;
        }
        if (i<steps && j<steps) {
          const k=start+j*(steps+1)+i;
          indices[cursor++]=k; indices[cursor++]=k+steps+1; indices[cursor++]=k+1;
          indices[cursor++]=k+steps+1; indices[cursor++]=k+steps+2; indices[cursor++]=k+1;
        }
      }
    }
    const patch = new BufferGeometry();
    patch.setAttribute("position",new BufferAttribute(pos,3));
    patch.setAttribute("normal",new BufferAttribute(normals,3));
    if (samples) patch.setAttribute("color",new BufferAttribute(new Float32Array(count*3).fill(1),3));
    patch.setIndex(new BufferAttribute(indices,1));
    const update=gpu ? gpu.create(patch,capacity) : this.surfaceUpdate(patch,samples!);
    // Reserve the maximum vertical displacement once instead of scanning
    // every vertex to recompute the bounding sphere on each wind update.
    patch.computeBoundingSphere();
    patch.boundingSphere!.radius+=.06/this.object.scale[1];
    this.updates.set(key,{edges,capacity,update,gpu:!!gpu});
    update(prints);
    const mesh = new Mesh(patch,gpu?.material ?? this.material);
    mesh.receiveShadow = true;
    mesh.userData.snowSurface = true;
    // Rays use the terrain grid below. Prints only move it by millimetres, and
    // brute force over a dense patch cost the follow camera 0.5 ms per patch.
    mesh.raycast = () => {};
    this.group.add(mesh);
    this.patches.set(key,mesh);
  }

  private surfaceUpdate(patch: BufferGeometry, grid: Float32Array) {
    const [w,h,d] = this.object.scale;
    const {trackSize,trackDepth,trackRim} = this.field.settings;
    const {position,normal,color} = patch.attributes;
    const scale=trackSize/100, span=STEP*scale;
    const cache = new Map<Print,{load:number; data:Float32Array}>();
    const vertices = new Set<number>();
    const capacity=position.count*11;
    if(this.scratch.length<capacity) {
      this.scratch=new Float32Array(capacity);
      this.profileScratch=new Float32Array(position.count*PROFILE_STRIDE);
    }
    const height=(data:Float32Array,k:number)=>{
      const rim=Math.min(trackRim*data[k+1],Math.max(14,trackRim));
      return (rim*Math.max(0,1-data[k])-Math.min(60,trackDepth*data[k]))/1000;
    };
    return (next?:Print[]) => {
      if(next) {
        for(const p of cache.keys()) if(!next.includes(p)) cache.delete(p);
        for(const p of next) if(!cache.has(p)) cache.set(p,{load:-1,data:new Float32Array(0)});
      }
      const data=this.scratch;
      data.fill(0,0,capacity);
      for(const [p,entry] of cache) {
        if(entry.load!==p.load) {
          entry.data=bakePrint(p,grid,scale,this.profileScratch);
          entry.load=p.load;
          for(let i=0;i<entry.data.length;i+=PROFILE_STRIDE) vertices.add(entry.data[i]);
        }
        composite(data,entry.data,p);
      }
      for(const k of vertices) {
        const i=k*6, j=k*11, ny=grid[i+4];
        const delta=height(data,j);
        const sx=height(data,j+2)-height(data,j+4);
        const sz=height(data,j+6)-height(data,j+8);
        position.setY(k,grid[i+2]+delta/h);
        normal.setXYZ(k,grid[i+3]-sx*ny*w/(2*span*h),ny,grid[i+5]-sz*ny*d/(2*span*h));
        const tone=1+Math.max(-.09,delta*3)-data[j+10];
        color.setXYZ(k,tone,tone,tone);
      }
      position.needsUpdate=normal.needsUpdate=color.needsUpdate=true;

    };
  }

  clear() {
    for (const mesh of this.patches.values()) mesh.geometry.dispose();
    this.group.clear();
    this.patches.clear();
    this.updates.clear();
    this.prints.length = 0;
    this.scratch = new Float32Array(0);
    this.profileScratch = new Float32Array(0);
    this.field.geometry.index!.array.set(this.original);
    this.field.geometry.index!.needsUpdate = true;
  }
}

// One history per landscape. A step straddling a seam is validated on
// the owning tile once, then clipped into every overlapping neighbour.
export class DesertTrail {
  private tiles = new Set<DesertTracks>();
  private elapsed = 0;
  private history: { visible: boolean; born: number; heel: Vector3; toe: Vector3; side: number; id: number }[] = [];
  private serial = 0;
  private standing = new Map<number,typeof this.history[number]>();
  constructor(readonly settings: DesertSettings) {}

  get sink() { return Math.min(.025,this.settings.trackDepth*.0014); }

  setContact(side: number, loaded: boolean) {
    const p=this.standing.get(side);
    if (!p) return;
    for (const tile of this.tiles) tile.setContact(p.id,loaded);
    return p;
  }

  confirm(side: number) {
    const p=this.standing.get(side);
    if (!p) return;
    this.standing.delete(side);
    const id=++this.serial;
    for (const tile of this.tiles) tile.setContact(p.id,false,id);
    this.history.push({...p,id,born:this.elapsed});
  }

  release(side: number) {
    const p = this.standing.get(side);
    if (!p) return;
    this.standing.delete(side);
    for (const tile of this.tiles) tile.removePrint(p.id);
    return p;
  }

  // One clock for the entire landscape, even when no feet are moving.
  advance(delta: number, viewer?: Vector3) {
    if (delta<=0) return;
    this.elapsed+=delta;
    const cutoff=this.elapsed-this.settings.trackDelay-this.settings.trackFade;
    while (this.history.length && this.history[0].born<=cutoff) this.history.shift();
    for (const tile of this.tiles) tile.advance(delta,this.elapsed);
    if (viewer) this.updateVisibility(viewer);
    // Dispatch after both animation and replay, before the next draw.
    for (const tile of this.tiles) tile.gpu?.flush();
  }

  private updateVisibility(viewer: Vector3) {
    // Keep lightweight world contacts until expiry. Only nearby footprints
    // need dense geometry. Hysteresis prevents churn near the boundary.
    const changes: typeof this.history = [];
    const returning: typeof this.history = [];
    for (const p of this.history) {
      const distanceSq=p.heel.distanceToSquared(viewer);
      if (p.visible && distanceSq>24*24) {
        p.visible=false;
        changes.push(p);
      } else if (!p.visible && distanceSq<20*20) {
        returning.push(p);
      }
    }
    // After a teleport, prioritise nearby prints and spread reconstruction
    // over frames. Fresh contacts bypass this queue; all timers keep running.
    const batchSize=8;
    if (returning.length>batchSize) {
      returning.sort((a,b)=>a.heel.distanceToSquared(viewer)-b.heel.distanceToSquared(viewer));
      returning.length=batchSize;
    }
    for (const p of returning) {
      p.visible=true;
      changes.push(p);
    }
    if (changes.length) for (const tile of this.tiles) this.sync(tile,changes);
  }

  // Replaying many footsteps can touch the same patch hundreds of times.
  // Update membership first, then build each affected patch exactly once.
  private sync(tile: DesertTracks, changes: typeof this.history) {
    const batch=new Set<number>();
    for (const p of changes) {
      if (p.visible) tile.stamp(p.heel,p.toe,p.side,p.id,true,this.elapsed-p.born,batch);
      else tile.removePrint(p.id,batch);
    }
    if (batch.size) tile.flush(batch);
  }

  register(tile: DesertTracks) {
    this.tiles.add(tile);
    this.sync(tile,[...this.history.filter(p=>p.visible),...this.standing.values()]);
    return () => { this.tiles.delete(tile); };
  }

  project(point: Vector3, tolerance = .025) {
    for (const tile of this.tiles) {
      const object=tile.project(point,tolerance);
      if (object) return object;
    }
  }

  // The caller owns these short-lived contacts and their shared limit.
  // Keep them out of the player's history and standing-foot IDs.
  indent(point: Vector3, toe: Vector3, side: number, impact: SandImpact) {
    const id=++this.serial;
    for (const tile of this.tiles) tile.stamp(point,toe,side,id,true,0,undefined,impact);
    return id;
  }

  removeIndent(id: number) {
    for (const tile of this.tiles) tile.removePrint(id);
  }

  stamp(heel: Vector3, toe: Vector3, side: number, standing=false) {
    if (!this.settings.trackDelay) return false;
    const id = standing ? (side===1 ? -1 : -2) : this.serial+1;
    for (const owner of this.tiles) {
      if (!owner.stamp(heel,toe,side,id)) continue;

      for (const tile of this.tiles) if (tile!==owner) tile.stamp(heel,toe,side,id,true);
      const contact = {visible:true,born:this.elapsed,heel:heel.clone(),toe:toe.clone(),side,id};
      if (standing) {
        this.standing.set(side,contact);
        return true;
      }
      this.serial = id;
      this.history.push(contact);
      return true;
    }
    return false;
  }
}

// A swinging foot can graze the ground and retract on braking. At walking
// pace, verify that the sole stays put as the body moves over it. A run
// has a much shorter contact window, so wait until the body passes it.
type Surface = Pick<DesertTrail,"stamp"> & Partial<Pick<DesertTrail,"release"|"sink"|"confirm"|"setContact">>;
export function trackFootfalls(tracks: Surface[]) {
  const lastRoot = new Vector3();
  const direction = new Vector3();
  let initialized = false;
  let lastYaw = 0;
  const feet = [1,-1].map(side => ({
    side, settled:0, stanceYaw:0, stanceRoot:new Vector3(), surface:undefined as Surface | undefined, pending:false, planted:false, heel:new Vector3(), toe:new Vector3(),
    start:new Vector3(), heading:new Vector3(), contactAge:0,
    departure:undefined as {surface:Surface; heel:Vector3; toe:Vector3; origin:Vector3; settled:number; pivot:boolean} | undefined,
  }));
  const ankle = new Vector3(), tip = new Vector3();
  return (
    solver: FootIKSolver, grounded: boolean, query: GroundQuery, root: Vector3,
    moving: boolean, delta=1/60, yaw=0, turnActive=false, walking=false,
  ) => {
    // Animated turns and direct controller yaw both move the feet without
    // translating the capsule. Avoid stamping intermediate rotated poses.
    const rotating = !moving && (turnActive || (initialized && Math.cos(yaw-lastYaw)<.99999));
    lastYaw=yaw;
    direction.subVectors(root,lastRoot).setY(0);
    lastRoot.copy(root);
    const reset = !initialized || !grounded || !solver.rig || solver.ankleRest === null;
    const rest = solver.ankleRest;
    for (const [i,foot] of feet.entries()) {
      const leg = solver.rig?.legs[i];
      let stable = false;
      if (grounded && !moving && leg?.toe && rest!==null && leg.plant>(foot.surface ? .48 : .75)) {
        leg.foot.getWorldPosition(ankle);
        leg.toe.getWorldPosition(tip);
        const hit = query(ankle.x,ankle.z,ankle.y+.12,rest+.21);
        if (hit && Math.abs(ankle.y-rest-hit.y)<(foot.surface ? .075 : .055)) {
          ankle.y=hit.y;
          stable = !foot.surface || (ankle.distanceToSquared(foot.heel)<.0025
            && tip.distanceToSquared(foot.toe)<.0049);
        }
      }
      // Physics can move the capsule before React publishes isMoving.
      const departed = foot.surface && Math.hypot(root.x-foot.stanceRoot.x,root.z-foot.stanceRoot.z)>.04;
      const pivot = !moving && (rotating || Math.cos(yaw-foot.stanceYaw)<.995);
      if (foot.departure && pivot) foot.departure.pivot=true;
      if (!stable || departed) {
        // The first frame of a turn can already have rotated both feet.
        // Preserve the actual pressure point, not the animation's next pose.
        const surface=foot.surface;
        if (surface && !reset && foot.settled>=.12) {
          const contact=surface.setContact?.(foot.side,false);
          if (contact) foot.departure = {
            surface, heel:contact.heel, toe:contact.toe,
            origin:foot.stanceRoot.clone(), settled:foot.settled, pivot,
          };
        } else surface?.release?.(foot.side);
        foot.surface=undefined;
        foot.settled=0;
      } else if (!foot.surface && !rotating) {
        const previous=foot.departure;
        if (previous && previous.heel.distanceToSquared(ankle)<.0025 && previous.toe.distanceToSquared(tip)<.0049) {
          // A cancelled tap returned to the same place. Reuse its pressure.
          previous.surface.setContact?.(foot.side,true);
          foot.surface=previous.surface;
          foot.settled=previous.settled;
          foot.heel.copy(previous.heel);
          foot.toe.copy(previous.toe);
        } else {
          // A pivot can finish with zero root travel. Preserve the original
          // heel/toe in world space and start its normal wind timer.
          if (previous?.pivot) previous.surface.confirm?.(foot.side);
          else previous?.surface.release?.(foot.side);
          foot.heel.copy(ankle);
          foot.toe.copy(tip);
          foot.surface=tracks.find(sand=>sand.release && sand.stamp(foot.heel,foot.toe,foot.side,true));
        }
        foot.departure=undefined;
        if (foot.surface) {
          foot.stanceRoot.copy(root);
          foot.stanceYaw=yaw;
        }
      }
      if (foot.surface) {
        foot.settled+=stanceDelta(delta);
        solver.surfaceSink[i]=(foot.surface.sink ?? 0)*compression(foot.settled,true);
      } else {
        solver.surfaceSink[i]*=Math.exp(-18*delta);
      }
      if (reset && foot.departure) {
        foot.departure.surface.release?.(foot.side);
        foot.departure=undefined;
      }
    }
    initialized = true;
    if (reset || !moving || !solver.rig || rest === null) {
      for (const foot of feet) foot.pending = foot.planted = false;
      return;
    }
    if (direction.lengthSq()<1e-8) return;
    direction.normalize();
    const minPlant = walking ? .6 : .36;
    solver.rig.legs.forEach((leg,i) => {
      if (!leg.toe) return;
      const foot = feet[i];
      foot.contactAge+=delta;
      if (foot.departure) {
        const {surface,heel,origin} = foot.departure;
        const x=root.x-origin.x, z=root.z-origin.z;
        const distance=Math.hypot(x,z);
        // Use net travel, so turning in place or reversing a short tap
        // cannot create a pair of prints ahead of the player.
        if (distance<.12 || (root.x-heel.x)*x+(root.z-heel.z)*z<.12*distance) return;
        surface.confirm?.(foot.side);
        foot.departure=undefined;
        foot.heel.copy(heel);
        foot.contactAge=0;
        foot.planted=true;
        foot.pending=false;
      }
      leg.foot.getWorldPosition(ankle);
      if (foot.pending) {
        const {heading,heel,start} = foot;
        const travel = (root.x-start.x)*heading.x+(root.z-start.z)*heading.z;
        const passed = (root.x-heel.x)*heading.x+(root.z-heel.z)*heading.z;
        // The low swing in a walk already has a high IK plant weight.
        // Discard that sample if the heel is still travelling with the leg.
        const sliding = walking && (leg.plant < minPlant || Math.abs(ankle.y-rest-heel.y) > .05
          || Math.hypot(ankle.x-heel.x,ankle.z-heel.z) > .035);
        if (sliding || heading.dot(direction)<.4) {
          foot.pending = foot.planted = false;
        } else if (travel>=.09 && passed>=(walking ? -.16 : .12)) {
          // At a walk the heel is still loaded. Use the flattened sole
          // for the direction instead of the raised toe at heel strike.
          if (walking) {
            leg.toe.getWorldPosition(foot.toe);
            foot.toe.x += heel.x-ankle.x;
            foot.toe.z += heel.z-ankle.z;
          }
          for (const sand of tracks) if (sand.stamp(heel,foot.toe,foot.side)) break;
          foot.pending = false;
        } else return;
      }
      const gap = ankle.y-rest-(leg.ground ?? -Infinity);
      const loaded = leg.plant>=.5;
      const longFrame = delta>=.08;
      if (leg.plant<.36 || (gap>.085 && !loaded)) foot.planted=false;
      if (leg.plant<minPlant) return;
      // Don't re-stamp the same loaded foot as it rolls off the ground.
      // The age limit also lets a low-lift walk re-arm without a full swing.
      if (foot.planted && (foot.contactAge<.3 || foot.heel.distanceTo(ankle)<.55)) return;
      // The smoothed IK ground can lag behind the actual sand on a dune.
      // For a loaded foot trust the fresh ray, including a heel strike sampled
      // just before the sole flattens. A swing still needs close contact.
      if (!loaded && gap>.048) return;
      const hit = query(ankle.x,ankle.z,ankle.y+.12,rest+.21);
      const tolerance = walking ? .04 : loaded ? (longFrame ? .085 : .075) : .065;
      if (!hit || Math.abs(ankle.y-rest-hit.y)>tolerance) return;
      foot.heel.copy(ankle).setY(hit.y);
      leg.toe.getWorldPosition(foot.toe);
      // The hub run clip plants one ankle almost on the centre line.
      // Bias the pressure towards the outside of the sole by at most 5 cm.
      // Keep the measured yaw and never move a contact across a ledge.
      const lateral=((ankle.x-root.x)*direction.z-(ankle.z-root.z)*direction.x)*foot.side;
      const forward=(foot.toe.x-ankle.x)*direction.x+(foot.toe.z-ankle.z)*direction.z;
      if (!walking && lateral>0 && lateral<.11 && forward>.08) {
        const offset=foot.side*Math.min(.05,.11-lateral);
        const x=ankle.x+direction.z*offset, z=ankle.z-direction.x*offset;
        const ground=query(x,z,hit.y+.1,.2);
        if (ground && Math.abs(ground.y-hit.y)<.025) {
          foot.heel.set(x,ground.y,z);
          foot.toe.x+=direction.z*offset;
          foot.toe.z-=direction.x*offset;
        }
      }
      foot.start.copy(root);
      foot.heading.copy(direction);
      foot.contactAge=0;
      foot.pending = foot.planted = true;
    });
  };
}
