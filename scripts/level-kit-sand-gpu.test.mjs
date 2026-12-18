// Run from the browser console on the local Vite origin with WebGPU enabled:
// await (await import("/scripts/level-kit-sand-gpu.test.mjs")).checkSand()
import { Vector3 } from "three";
import { MeshStandardNodeMaterial, WebGPURenderer } from "three/webgpu";
import { materialColor } from "three/tsl";
import { buildDesert, sandColor } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/desert.ts";
import { DesertTracks } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/desert-tracks.ts";
import { createSandCompute } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/desert-compute.ts";

export async function checkSand() {
  const renderer=new WebGPURenderer();
  await renderer.init();
  if (!renderer.backend.isWebGPUBackend) {
    renderer.dispose();
    throw Error("WebGPU required for this test");
  }
  const errors=[];
  renderer.backend.device.addEventListener("uncapturederror",e=>errors.push(e.error.message));
  const object={scale:[120,8,120],position:[0,0,0],rotation:[0,0,0]};
  const create=()=>buildDesert(120,120,{infinite:1,trackDelay:60,trackFade:60});
  const fields=[create(),create()];
  const sand=new MeshStandardNodeMaterial({color:sandColor,roughness:.96});
  sand.colorNode=materialColor.rgb;
  const gpu=createSandCompute(renderer,sand,object.scale,fields[0].settings);
  const tracks=fields.map((f,i)=>new DesertTracks(f,object,i===0 ? gpu : undefined));
  const worst={height:0,normal:0,tone:0};
  try {
    if (!gpu.material.color.equals(sand.color) || gpu.material.roughness!==sand.roughness) {
      throw Error("Patch material differs from terrain");
    }
    for (const t of tracks) {
      t.material=sand;
      for(let i=0;i<4;i++) {
        const x=.32+i*.025;
        t.stamp(new Vector3(x,0,.36),new Vector3(x,0,.49),i%2?1:-1,i+1,true,12*i+.21);
      }
      t.stamp(new Vector3(.45,0,.38),new Vector3(.46,0,.51),1,-1,true);
    }
    for (const dt of [.04,.05,.05,54,21,24]) {
      if (dt===54) for (const t of tracks) t.setContact(-1,false,5);
      for (const t of tracks) t.advance(dt);
      gpu.flush();
      const [g,h]=tracks.map(t=>t.group.children[0].geometry.attributes);
      // Read back only for the test. Play consumes this buffer directly.
      const data=new Float32Array(await renderer.getArrayBufferAsync(g.sandRelief));
      if (!data.some(v=>v!==0)) throw Error("Empty compute result");
      for (let i=0;i<g.position.count;i++) {
        const k=i*4;
        worst.height=Math.max(worst.height,Math.abs((g.position.getY(i)+data[k]-h.position.getY(i))*8));
        worst.normal=Math.max(worst.normal,
          Math.abs(g.normal.getX(i)-data[k+1]*g.normal.getY(i)-h.normal.getX(i)),
          Math.abs(g.normal.getZ(i)-data[k+2]*g.normal.getY(i)-h.normal.getZ(i)));
        worst.tone=Math.max(worst.tone,Math.abs(1+data[k+3]-h.color.getX(i)));
      }
    }
    for (const t of tracks) {
      t.advance(60);
      if (t.group.children.length) throw Error("Expired patches remain");
    }
    // The same 16 m repeated route as the CPU benchmark, including
    // growth beyond the small starting uniform block.
    const active=tracks[0];
    const keys=new Set();
    for(let i=0;i<476;i++){
      const side=i%2 ? -1 : 1, dir=i%32<16 ? 1 : -1;
      const z=(dir===1 ? i%16 : 15-i%16)-8+.18*Math.sin(i*3.7);
      const heel=new Vector3(side*dir*.11+.07*Math.sin(i*5),0,z);
      active.stamp(heel,heel.clone().setZ(z+.15*dir),side,i+1,true,(475-i)/4,keys);
    }
    active.flush(keys);
    gpu.flush();
    const patches=active.group.children.length;
    if (!patches || active.group.children.some(m=>!m.geometry.attributes.sandRelief)) throw Error("GPU route missing");
    active.advance(.5);
    gpu.flush();
    await renderer.backend.device.queue.onSubmittedWorkDone();
    active.advance(121);
    if (active.group.children.length) throw Error("Route cleanup failed");
    if (errors.length || !(worst.height<1e-5 && worst.normal<.002 && worst.tone<1e-4)) {
      throw Error(JSON.stringify({errors,worst}));
    }
    return {worst,patches};
  } finally {
    for (const t of tracks) t.clear();
    for (const f of fields) f.geometry.dispose();
    gpu.material.dispose();
    sand.dispose();
    renderer.dispose();
  }
}
