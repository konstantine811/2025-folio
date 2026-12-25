import type { Camera } from "three";
import { Billboards } from "../../vfx-engine/vfxs/billboards";
import { WARNING } from "./mission";
import type { ArahRun } from "./survival";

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
