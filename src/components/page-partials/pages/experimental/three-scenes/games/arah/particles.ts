import {
  AdditiveBlending, BufferAttribute, BufferGeometry, type Camera, DataTexture, DynamicDrawUsage,
  LinearFilter, Mesh, MeshBasicMaterial, NormalBlending,
} from "three";
import { WARNING } from "./mission";
import type { ArahRun } from "./survival";

// One shared, soft-edged sprite per batch. The darker smoke has a turbulent
// edge, the additive cores of the sparks taper off sharply.
function texture(smoke: boolean) {
  const size = 64, data = new Uint8Array(size*size*4);
  for (let y=0; y<size; y++) for (let x=0; x<size; x++) {
    const offset = (y*size + x)*4;
    const u = (x+.5)/size*2-1, v = (y+.5)/size*2-1;
    const noise = Math.sin(u*11+Math.sin(v*9)*2.2)*Math.sin(v*16+Math.cos(u*5)*3);
    const d = Math.max(0,1-u*u-v*v);
    const shade = smoke ? 182 + v*42 + noise*27 : 255;
    data.set([shade,shade,shade,255*(smoke ? d**1.45*(.8+noise*.13) : d**5)], offset);
  }
  const map = new DataTexture(data,size,size);
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

class Billboards {
  private count = 0;
  private readonly positions: BufferAttribute;
  private readonly colors: BufferAttribute;
  private readonly geometry = new BufferGeometry();
  readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial>;

  constructor(private readonly capacity: number, smoke: boolean) {
    const uv = new Float32Array(capacity*8);
    const indices = [];
    for (let i=0; i<capacity; i++) {
      uv.set([0,0,1,0,1,1,0,1],8*i);
      const k = 4*i;
      indices.push(k,k+1,k+2,k,k+2,k+3);
    }
    this.positions = new BufferAttribute(new Float32Array(capacity*12),3).setUsage(DynamicDrawUsage);
    this.colors = new BufferAttribute(new Float32Array(capacity*16),4).setUsage(DynamicDrawUsage);
    this.geometry.setAttribute("position",this.positions);
    this.geometry.setAttribute("color",this.colors);
    this.geometry.setAttribute("uv",new BufferAttribute(uv,2));
    this.geometry.setIndex(indices);
    this.mesh = new Mesh(this.geometry,new MeshBasicMaterial({
      vertexColors:true, transparent:true, map:texture(smoke), depthWrite:false,
      blending: smoke ? NormalBlending : AdditiveBlending,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.userData.camExcludeCollision = true;
    this.mesh.renderOrder = smoke ? 2 : 3;
  }

  add(camera: Camera, x: number, y: number, z: number, w: number, h: number,
    r: number, g: number, b: number, alpha: number) {
    if (this.count === this.capacity || alpha <= 0) return;
    const e = camera.matrixWorld.elements;
    const offset = 4*this.count++;
    for (let j=0; j<4; ++j) {
      const u = j===0 || j===3 ? -w : w, v = j<2 ? -h : h;
      this.positions.setXYZ(offset+j, x+u*e[0]+v*e[4], y+u*e[1]+v*e[5], z+u*e[2]+v*e[6]);
      this.colors.setXYZW(offset+j,r,g,b,alpha);
    }
  }

  commit() {
    this.geometry.setDrawRange(0,this.count*6);
    this.positions.needsUpdate = this.colors.needsUpdate = true;
    this.count = 0;
  }

  dispose() {
    this.geometry.dispose();
    this.mesh.material.map?.dispose();
    this.mesh.material.dispose();
  }
}

export function createEffects() {
  const smoke = new Billboards(150,true);
  const fire = new Billboards(420,false);
  function plume(camera: Camera, t: number, x: number, y: number, z: number, scale: number) {
    for (let i=0; i<28; ++i) {
      const f = (t*.21+i*.38197)%1, angle = i*8.4+2*f;
      const width = (.48+f*1.55)*scale;
      const shift = (.4+f)*Math.cos(angle) + Math.sin(6*f+t)*.18;
      smoke.add(camera, x+(-f*f*4+shift)*scale, y+7*f*scale, z+Math.sin(angle)*scale*.6,
        width,width*1.28,.074+f*.17,.052+f*.10,.09+f*.09,.97*(1-f*f));
    }
    for (let i=0; i<27; ++i) {
      const f = (t*(1.17+.13*Math.sin(i))+i*.38197)%1;
      const width = (.17+.68*(1-f))*scale;
      const spark = i%3===0;
      fire.add(camera,x+(Math.sin(i*34)*.39-f*f*.44)*scale,y+f*scale*(spark ? 3.8 : 1.6),
        z+Math.cos(i*32)*scale*.48, spark ? .034*scale : width, spark ? .14*scale : width*1.65,
        3.5,.17+.75*(1-f)**4,.018,1-f);
    }
  }

  function update(camera: Camera, run: ArahRun) {
    const t = run.elapsed;
    const { phase } = run.progress.getState();
    plume(camera,t,-4.84,2.48,-22.52,1.2);
    fire.add(camera,-4.42,2.13,-23.47,1.47,1.47,2.3,.18,.006,.7);
    if (phase === "escape" || run.finished) {
      plume(camera,t,0,7.8,16,3.8);
      plume(camera,t,6,4,1.1,1.9);
      plume(camera,t,-6,4,1.1,1.9);
    } else {
      fire.add(camera,0,10,21,1.55,42,2.8,.24,.01,.7);
      fire.add(camera,0,10,21,5,6,3,.38,.02,.81);
    }
    const strike = run.barrage.pending;
    if (strike) {
      const { x,y,z } = strike.point;
      const f = strike.left/WARNING;
      for (let i=0; i<14; i++) {
        const k = f+i*.006;
        fire.add(camera,x-k*8,y+k*48,z+k*20,.55,.94,6,1,.08,1-i/14);
      }
      fire.add(camera,x,y+.14,z,4,2,3,.035,.003,.38+.16*Math.sin(t*19));
    }
    for (const burst of run.bursts) {
      const { x,y,z } = burst.point;
      const age = t-burst.start;
      const pulse = burst.kind==="pulse";
      const size = burst.kind==="scrap" ? .58 : pulse ? 2.8 : 1.45;
      const flash = Math.max(0,1-age*2);
      fire.add(camera,x,y+size*.74,z,6*size,5*size,pulse ? .08 : 4,pulse ? 4 : .84,pulse ? 6 : .05,flash);
      for (let i=0; i<30; i++) {
        const angle = i*2.4;
        const d = size*(1.6+Math.sin(i*13))*age*2;
        const px = x+Math.cos(angle)*d, pz = z+Math.sin(angle)*d;
        const h = .66+(4+Math.cos(i*7)*3)*age*size - 5.4*age*age;
        if (h>0) fire.add(camera,px,y+h,pz,.065*size,.23*size,pulse ? .1 : 6,1.55,pulse ? 6 : .09,1-age*.82);
        if (i%3===0) {
          const radius = (.65+age)*size;
          smoke.add(camera,x+(px-x)*.35,y+radius*.64,z+(pz-z)*.35,radius,radius,.34,.16,.1,.7-age*.29);
        }
      }
    }
    smoke.commit();
    fire.commit();
  }
  return { smoke:smoke.mesh, fire:fire.mesh, update, dispose() { smoke.dispose(); fire.dispose(); } };
}
