import { Vector2, type BufferGeometry } from "three";
import { StorageBufferAttribute, type ComputeNode, MeshStandardNodeMaterial, type Node, type WebGPURenderer } from "three/webgpu";
import { attribute, buffer, float, Fn, If, instanceIndex, int, Loop, max, min, normalLocal, positionLocal, storage, uniform, vec2, vec3, vec4, wgslFn } from "three/tsl";
import { PRINT_RADIUS, STEP, type Print, type SandCompute } from "./desert-tracks";
import type { DesertSettings } from "./desert";
import type { Vec3 } from "../level.types";

// Same continuous sole and wind front as the CPU fallback. Return the
// pressure, the displaced bank and the contact shadow independently.
const samplePrint = wgslFn<[Node,Node,Node,Node,Node]>(`
fn sandSample(q: vec2f, dir: vec2f, state: vec4f, wind: vec2f, fade: f32) -> vec3f {
  let lateral = q.x*dir.y-q.y*dir.x;
  let u = lateral*state.x;
  let v = dot(q,dir);
  let load = state.z;
  let end = max(0.0,abs(v)-0.085);
  if (lateral*lateral+end*end > 0.0225) { return vec3f(0.0); }
  let shadow = max(0.0,1.0-lateral*lateral/(0.115*0.115)-end*end/0.01);
  let drift = sin(21.0*v+8.0*u+state.y);
  let delay = clamp(0.225+dot(q,wind)*1.15+0.025*drift,0.0,0.45);
  let amount = 1.0-smoothstep(delay,delay+0.55,fade);
  let archCoord = (v+0.022)/0.081;
  let archBase = max(0.0,1.0-archCoord*archCoord);
  let arch = archBase*archBase;
  let dist = length(vec2f(u-0.011*arch+0.0015*drift,max(0.0,abs(v)-0.083)));
  let width = 0.071+0.044*v-0.012*arch;
  let sole = max(0.0,1.0-dist*dist/(width*width));
  let toeCoord = (v-0.137)/0.064;
  let toe = max(0.0,1.0-toeCoord*toeCoord);
  let depth = mix((0.96-0.4*v-0.33*arch)*(1.0-0.12*toe*toe),1.0,load*0.75);
  let rimCoord = (dist-width+0.004-0.008*load)/0.046;
  let bank = max(0.0,1.0-rimCoord*rimCoord);
  let height = (0.55+1.85*load)*(1.0+0.065*drift);
  return state.w*vec3f(amount*sole*sole*depth,amount*amount*bank*bank*height,0.36*load*shadow*shadow);
}`);

// One compute invocation per vertex of a changed patch. Output stays on
// the GPU and is shared by the shadow and lit passes as a vertex attribute.
export function createSandCompute(renderer: WebGPURenderer, sand: MeshStandardNodeMaterial,
  [w,h,d]: Vec3, settings: DesertSettings): SandCompute {
  // Three r177 NodeMaterial.clone omits the underlying standard material values.
  const material=new MeshStandardNodeMaterial({color:sand.color,roughness:sand.roughness,emissive:sand.emissive});
  const relief=attribute("sandRelief","vec4");
  material.vertexColors=false;
  material.positionNode=Fn(()=>{
    normalLocal.subAssign(vec3(relief.y,0,relief.z).mul(normalLocal.y));
    return positionLocal.add(vec3(0,relief.x,0));
  })();
  material.colorNode=vec3(sand.colorNode!).mul(relief.w.add(1));
  material.roughnessNode=sand.roughnessNode;
  material.normalNode=sand.normalNode;
  const pending=new Set<ComputeNode>();
  const scale=settings.trackSize/100, span=STEP*scale;
  const wind=settings.wind*Math.PI/180;
  const direction=uniform(new Vector2(Math.cos(wind),Math.sin(wind)));
  const extent=uniform(new Vector2(w,d));
  const depth=uniform(settings.trackDepth), rim=uniform(settings.trackRim);
  return {
    material,
    flush() {
      if (!pending.size) return;
      renderer.compute([...pending]);
      pending.clear();
    },
    create(patch: BufferGeometry, capacity: number) {
      const {array,count}=patch.attributes.position;
      const source=new StorageBufferAttribute(array,3);
      const target=new StorageBufferAttribute(count,4);
      patch.setAttribute("position",source);
      patch.setAttribute("sandRelief",target);
      const positions=storage(source,"vec3",count).toReadOnly();
      const result=storage(target,"vec4",count);
      const params=new Float32Array(capacity*12);
      const records=buffer(params,"vec4",capacity*3);
      const total=uniform(0,"int");
      const compute=Fn(()=>{
        If(instanceIndex.lessThan(count),()=>{
          const point=positions.element(instanceIndex).xz.mul(extent).toVar();
          const offsets=[[0,0],[STEP,0],[-STEP,0],[0,STEP],[0,-STEP]];
          const samples=offsets.map(()=>vec3(0).toVar());
          Loop({start:0,end:total,condition:"<"},({i})=>{
            const k=int(i).mul(3);
            const pose=records.element(k);
            const q=point.sub(pose.xy).div(scale).toVar();
            If(q.dot(q).lessThanEqual(PRINT_RADIUS**2),()=>{
              const state=records.element(k.add(1));
              const fade=records.element(k.add(2)).x;
              offsets.forEach(([x,z],j)=>{
                const value=samplePrint(q.add(vec2(x,z)),pose.zw,state,direction,fade);
                samples[j].assign(max(samples[j],value));
              });
            });
          });
          const [delta,xp,xm,zp,zm]=samples.map(s=>
            min(rim.mul(s.y),max(rim,14)).mul(s.x.oneMinus()).sub(depth.mul(s.x)).div(1000).toVar());
          const slope=vec2(xp.sub(xm),zp.sub(zm)).mul(extent).div(2*span*h);
          const tone=max(float(-.09),delta.mul(3)).sub(samples[0].z);
          result.element(instanceIndex).assign(vec4(delta.div(h),slope,tone));
        });
      })().compute(count);
      patch.addEventListener("dispose",()=>{
        pending.delete(compute);
        compute.dispose();
      });
      let prints: Print[]=[];
      return (next?: Print[])=>{
        if (next) prints=next;
        total.value=prints.length;
        for (let i=0;i<prints.length;i++) {
          const p=prints[i], k=i*12;
          params[k]=p.x; params[k+1]=p.z; params[k+2]=p.dx; params[k+3]=p.dz;
          params[k+4]=p.side; params[k+5]=p.seed; params[k+6]=p.load; params[k+7]=p.weight;
          params[k+8]=p.fade;
        }
        pending.add(compute);
      };
    },
  };
}
