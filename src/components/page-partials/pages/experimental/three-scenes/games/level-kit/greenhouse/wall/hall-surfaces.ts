import { DoubleSide } from "three";
import { MeshStandardNodeMaterial } from "three/webgpu";
import {
  abs, float, fract, max, mix, normalMap, normalWorld, positionWorld, smoothstep, step, texture, uv, vec2, vec3,
  vertexColor,
} from "three/tsl";
import { agedConcrete } from "./concrete";
import type { HallRoom } from "./hall";
import { floorMask, paperAtlas, stains } from "./hall-canvases";
import type { Tiles } from "./tiles";

/** The start room's paint, damp and dirt for the hall. Projected from world
 * space, so walls, pillars, pipes and litter of any size share one set of maps. */
export function hallSurfaces(tiles:Tiles, hall:HallRoom) {
  const mask=floorMask(hall), paper=paperAtlas(), blood=stains();
  const { concrete,relief,grain,slab,pits,grit,iron,ironRough,noise }=tiles;
  const { x0,x1,z0,z1 }=hall.area, y0=hall.floor;
  const n=abs(normalWorld), sideways=step(n.z,n.x);
  const plan=positionWorld.xz, height=positionWorld.y.sub(y0);

  function concreteWall(pillar:boolean) {
    const along=mix(positionWorld.x,positionWorld.z,sideways).add(pillar ? 3.7 : 0), y=height;
    const p=vec2(along,y);
    const { base,dirt,flecks,mottling,wear,stain,bare,paint,chip }=agedConcrete(tiles,p);
    const leak=smoothstep(.5,.72,texture(noise,p.mul(vec2(.093,.0035))).r.mul(.62).add(flecks.mul(.12)).add(mottling.mul(.26)))
      .mul(smoothstep(.1,2.6,y));
    const mould=smoothstep(.34,.72,stain.add(smoothstep(4.2,8,y).mul(.36)).add(float(1).sub(smoothstep(0,.9,y)).mul(.33)));
    const damp=max(leak,float(1).sub(smoothstep(.02,.6,y)).mul(dirt)).saturate();
    let color=paint(bare);
    const band=smoothstep(1.955,1.965,y).mul(float(1).sub(smoothstep(2.055,2.065,y))).mul(wear);
    color=mix(color,base.mul(vec3(.62,.17,.08)),band.mul(.85));
    if (pillar) {
      const slant=step(.5,fract(along.add(y).mul(1.45)));
      const warning=mix(base.mul(vec3(1.7,1.06,.16)),base.mul(.12),slant);
      color=mix(color,warning,float(1).sub(smoothstep(.96,.97,y)).mul(wear).mul(.9));
    }
    const dirty=mix(chip(color),vec3(.021,.026,.016),mould.mul(.72)).mul(leak.mul(-.45).add(1));
    const contact=smoothstep(-.05,.5,y).mul(.7).add(.3).mul(float(1).sub(smoothstep(7.1,8.05,y).mul(.75)));
    const m=new MeshStandardNodeMaterial();
    m.colorNode=dirty.mul(contact).mul(mottling.mul(.7).add(2.35));
    m.roughnessNode=mix(texture(grain,p.div(5)).g.mul(.95),.2,damp);
    m.normalNode=normalMap(texture(relief,p.div(5)),vec2(1.4,1.4));
    return m;
  }

  const floor=new MeshStandardNodeMaterial();
  {
    const f=plan;
    const data=texture(mask,plan.sub(vec2(x0,z0)).div(vec2(x1-x0,z1-z0)));
    const g=texture(grit,f.div(3)).r, fine=texture(noise,f.mul(.21)).r, tiny=texture(noise,f.mul(.83)).b;
    const cloud=texture(noise,f.mul(.007)).g.mul(.41).add(texture(noise,f.mul(.019)).b.mul(.2)).add(texture(noise,f.mul(.073)).r.mul(.12));
    const ragged=texture(noise,f.mul(.034)).g.sub(.5).mul(.5).add(fine.sub(.5).mul(.24));
    const wet=smoothstep(.46,.66,data.g.mul(.8).add(ragged.mul(.8)).add(cloud.mul(.36)));
    const flow=data.r.add(ragged.mul(.82).mul(smoothstep(.02,.24,data.r)));
    const pool=smoothstep(.33,.37,flow), rim=pool.mul(float(1).sub(smoothstep(.37,.52,flow)));
    // Loose drops fly further than the pool itself.
    const drops=smoothstep(.75,.8,tiny.mul(.62).add(fine.mul(.2)).add(smoothstep(.01,.3,data.r).mul(.27)));
    const red=max(pool,drops.mul(smoothstep(.01,.06,data.r)));
    const score=abs(fract(f).sub(.5)), edges=smoothstep(.491,.5,max(score.x,score.y));
    const tile=texture(slab,f.div(3)).rgb;
    const worn=smoothstep(.2,.42,cloud);
    const lane=abs(plan.y.sub(hall.door));
    const centre=float(1).sub(step(.13,lane)).mul(step(.42,fract(plan.x.div(3.4))));
    const sides=float(1).sub(step(.07,abs(lane.sub(5)))).mul(.9);
    const paint=max(centre,sides).mul(worn).mul(smoothstep(.3,.5,fine.add(.12)));
    const grime=smoothstep(.36,.62,texture(noise,f.mul(.011)).r.mul(.6).add(texture(noise,f.mul(.057)).g.mul(.4)));
    const slabs=mix(tile.mul(1.25),tile.mul(vec3(5.2,2.7,.5)),paint.mul(.8));
    const soiled=mix(slabs,vec3(.03,.026,.017),grime.mul(.62)).mul(edges.mul(-.6).add(1)).mul(wet.mul(-.5).add(1)).mul(cloud.add(.62));
    const color=mix(soiled,mix(vec3(.105,.0028,.004),vec3(.23,.014,.011),rim),red.mul(.96));
    floor.colorNode=color.mul(mix(float(2.7),1.5,red)).mul(data.b.mul(-.8).add(1));
    const gloss=max(wet,pool);
    floor.roughnessNode=mix(g.mul(.48).add(.2),g.mul(.06).add(.1),gloss);
    floor.normalNode=normalMap(texture(pits,f.div(3)),vec2(mix(.95,.13,gloss)));
  }

  // Rust, grease and runs for every pipe, guard, drum rack and hanger.
  function rusty() {
    const q=mix(vec2(mix(positionWorld.x,positionWorld.z,sideways),positionWorld.y),plan,step(.7,n.y));
    const chip=texture(noise,q.mul(.53)).r, broad=texture(noise,q.mul(.08)).g, fall=texture(noise,q.mul(vec2(.6,.05))).b;
    const corrosion=smoothstep(.42,.72,chip.mul(.34).add(broad.mul(.42)).add(fall.mul(.22)));
    const pigment=texture(iron,q.mul(1.1)).g.mul(8.4).add(.08);
    const m=new MeshStandardNodeMaterial({ metalness:.22 });
    const grease=smoothstep(.55,.75,fall.mul(.7).add(broad.mul(.3)));
    m.colorNode=mix(mix(vertexColor().rgb.mul(1.25),vec3(.27,.105,.045),corrosion.mul(.9)),vec3(.012,.011,.008),grease.mul(.56))
      .mul(pigment).mul(chip.mul(.4).add(.78));
    m.roughnessNode=mix(texture(ironRough,q).g.mul(.8).add(.12),.3,grease);
    return m;
  }
  const metal=rusty();

  const junk=new MeshStandardNodeMaterial({ metalness:0 });
  {
    const q=plan.add(positionWorld.y);
    const spots=texture(noise,q.mul(.19)).r.mul(.5).add(texture(noise,q.mul(.71)).g.mul(.5));
    junk.colorNode=mix(vertexColor().rgb,vec3(.028,.022,.013),smoothstep(.36,.66,spots).mul(.78)).mul(smoothstep(-.02,.16,height).mul(.5).add(.5));
    junk.roughnessNode=spots.mul(.9).add(.16).clamp(.24,.95);
  }

  const ceiling=new MeshStandardNodeMaterial({ roughness:.94 });
  {
    const base=texture(concrete,plan.div(5)).rgb;
    const black=smoothstep(.3,.74,texture(noise,plan.mul(.009)).g.mul(.5).add(texture(noise,plan.mul(.047)).r.mul(.27)).add(texture(noise,plan.mul(.23)).b.mul(.23)));
    ceiling.colorNode=vertexColor().rgb.mul(base.mul(3.6)).mul(black.mul(-.8).add(1));
    ceiling.normalNode=normalMap(texture(relief,plan.div(5)),vec2(1.2,1.2));
  }

  const papers=new MeshStandardNodeMaterial({ side:DoubleSide, roughness:.86 });
  papers.colorNode=texture(paper,uv()).rgb.mul(vertexColor().rgb).mul(texture(noise,plan.mul(.31)).r.mul(.7).add(.42));

  const smear=new MeshStandardNodeMaterial({ map:blood, transparent:true, depthWrite:false, roughness:.32, polygonOffset:true, polygonOffsetFactor:-1 });

  const wall=concreteWall(false), pillar=concreteWall(true);
  const all=[wall,pillar,floor,metal,junk,ceiling,papers,smear];
  return { wall,pillar,floor,metal,junk,ceiling,papers,smear, dispose() {
    for (const m of all) m.dispose();
    for (const m of [mask,paper,blood]) m.dispose();
  }};
}
export type HallFinish = ReturnType<typeof hallSurfaces>;
