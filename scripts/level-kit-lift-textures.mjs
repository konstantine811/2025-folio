// Run with node scripts/level-kit-lift-textures.mjs after changing the source iron or concrete.
// Keep the bunker normal and roughness maps. Bake only the two weathered base colours.
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { writeFile } from "node:fs/promises";

function randomSequence(seed) {
  return () => ((seed = Math.imul(seed,1664525) + 1013904223 >>> 0) / 4294967296);
}

function weathered(image,metal) {
  const rand=randomSequence(971);
  const n=metal ? 512 : 1024;
  const canvas=createCanvas(n,n);
  const ctx=canvas.getContext("2d");
  ctx.drawImage(image,0,0,n,n);
  const pixels=ctx.getImageData(0,0,n,n), noise=new Float32Array(n*n);
  for(let size=4;size<=256;size*=2) {
    const grid=Float32Array.from({length:size*size},rand);
    const sample=(x,y)=>grid[(x%size)+(y%size)*size];
    for(let i=0;i<n*n;i++) {
      const u=(i%n)*size/n,v=Math.floor(i/n)*size/n,x=Math.floor(u),y=Math.floor(v);
      noise[i]+=((1-u+x)*((1-v+y)*sample(x,y)+(v-y)*sample(x,y+1))
        +(u-x)*((1-v+y)*sample(x+1,y)+(v-y)*sample(x+1,y+1))-.5)*Math.pow(4/size,.29);
    }
  }
  for(let i=0;i<n*n;i++) {
    const p=pixels.data,j=i*4,wear=noise[i]+rand()*.18;
    if(!metal) {
      // Vertical mineral deposits run further than the underlying pores.
      const x=i%n,y=Math.floor(i/n);
      const run=noise[Math.floor(y/6)*n+x]+.32*noise[(y>>3)*n+Math.floor(x*.35)];
      const shade=Math.max(.22,Math.min(1.14,.84+run*.63+noise[i]*.52+rand()*.16));
      p[j]*=shade*.85; p[j+1]*=shade; p[j+2]*=shade*1.05;
      continue;
    }
    const grain=p[j+1]*(1.38+noise[i]*.45+rand()*.25);
    const rust=wear>.37, v=wear>.5 ? .52+rand()*.49 : 1;
    p[j]=rust ? grain*1.36*v : grain;
    p[j+1]=rust ? grain*.58*v : grain*.94;
    p[j+2]=rust ? grain*.34*v : grain*.82;
  }
  ctx.putImageData(pixels,0,0);
  for(let i=0;i<220;i++) {
    const x=rand()*n,y=rand()*n;
    ctx.fillStyle=i%4 ? "#22140751" : "#ebdab469";
    ctx.fillRect(x,y,.4+rand()*2,rand()**4*56+2);
  }
  return canvas;
}

const dir="public/textures/greenhouse-9/";
for (const id of ["iron","wall"]) {
  const source=await loadImage(dir+id+".webp");
  await writeFile(dir+"lift-"+id+".webp",await weathered(source,id==="iron").encode("webp",86));
}
