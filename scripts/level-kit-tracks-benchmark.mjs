// node --experimental-transform-types scripts/level-kit-tracks-benchmark.mjs
import { MeshStandardMaterial, Vector3 } from "three";
import { buildDesert } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/desert.ts";
import { DesertTracks, DesertTrail } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/desert-tracks.ts";

const field = buildDesert(240,240,{trackDelay:60,trackFade:60});
const sand = new DesertTracks(field,{position:[0,0,0],rotation:[0,0,0],scale:[240,8,240]});
sand.material=new MeshStandardMaterial();
const times=[];
const trail=new DesertTrail(field.settings);
const stopSeeding=trail.register({stamp:()=>true,advance:()=>{}});
const report=(label,samples)=>{
  const sorted=[...samples].sort((a,b)=>a-b);
  console.log(label, "ms median",sorted[Math.floor(samples.length*.5)].toFixed(2),"p95",sorted[Math.floor(samples.length*.95)].toFixed(2));
};
// Replay 4 contacts/second on a 16 m route, alternating feet and direction.
// Seed different ages directly so even the slow version can be profiled.
for(let i=0;i<476;i++){
  const side=i%2 ? -1 : 1, dir=i%32<16 ? 1 : -1;
  const z=(dir===1 ? i%16 : 15-i%16)-8+.18*Math.sin(i*3.7);
  const heel=new Vector3(side*dir*.11+.07*Math.sin(i*5),0,z);
  const start=performance.now();
  sand.stamp(heel,heel.clone().setZ(z+.15*dir),side,i+1,true,(475-i)/4);
  times.push(performance.now()-start);
  trail.stamp(heel,heel.clone().setZ(z+.15*dir),side);
  trail.advance(.25);
}
report("First 60 stamps",times.slice(0,60));
report("Last 60 stamps",times.slice(-60));
console.log("Active patches",sand.group.children.length);
const frames=[];
for(let i=0;i<24;i++){
  const start=performance.now();
  sand.advance(1/30);
  frames.push(performance.now()-start);
}
report("Wind update",frames);
sand.clear();
sand.material.dispose();

// Revisit the entire route with a cold cache, as after a teleport.
stopSeeding();
const restored=new DesertTracks(field,{position:[0,0,0],rotation:[0,0,0],scale:[240,8,240]});
restored.material=new MeshStandardMaterial();
const returns=[],departures=[],totals=[];
const detach=trail.register(restored);
for(let i=0;i<4;i++) {
  const t=performance.now();
  trail.advance(1/60,new Vector3(50,0,0));
  departures.push(performance.now()-t);
  const back=performance.now();
  const viewer=new Vector3();
  for(let frame=0;frame<60;frame++){
    const start=performance.now();
    trail.advance(1/60,viewer);
    returns.push(performance.now()-start);
  }
  totals.push(performance.now()-back);
}
report("Unload route",departures);
report("Restore route per frame",returns);
report("Restore route across 60 frames",totals);
detach();
restored.clear();
restored.material.dispose();
field.geometry.dispose();
