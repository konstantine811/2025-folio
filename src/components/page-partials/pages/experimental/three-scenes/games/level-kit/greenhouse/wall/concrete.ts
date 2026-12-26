import { float, mix, smoothstep, texture, vec2, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import type { Tiles } from "./tiles";

/** Bunker concrete with green paint worn off below two metres. `p` is metres
 * along the wall and up. The room and the hall add their own damp and marks. */
export function agedConcrete({ concrete,grit,noise }:Tiles, p:ReturnType<typeof vec2>) {
  const y = p.y;
  const base = texture(concrete,p.div(5)).rgb;
  const dirt = texture(grit,p.div(2.4)).r;
  const flecks = texture(noise,p.mul(.27)).r, mottling = texture(noise,p.mul(.033)).r;
  const wear = smoothstep(.32,.53,flecks.mul(.46).add(mottling.mul(.36)).add(base.g.mul(.77)));
  // Noise stretched downwards reads as decades of leaks.
  const stain = texture(noise,p.mul(vec2(.044,.007))).g.mul(.45)
    .add(texture(noise,p.mul(vec2(.21,.019))).b.mul(.28)).add(mottling.mul(.27));
  const painted = float(1).sub(smoothstep(1.92,1.95,y)).mul(wear);
  const chips = smoothstep(.5,.81,stain.mul(.7).add(flecks.mul(.3)));
  return { base,dirt,flecks,mottling,wear,stain,
    bare: base.mul(vec3(1.09,1.12,1.11)),
    paint: (under:Node) => mix(under,base.mul(vec3(.18,.55,.53)),painted),
    chip: (over:Node) => mix(over,vec3(.096,.054,.028),chips.mul(.86)) };
}
