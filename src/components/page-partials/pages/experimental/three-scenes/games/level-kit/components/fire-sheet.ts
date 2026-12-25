import { DataTexture, LinearFilter, MathUtils } from "three";

// A looping field of rising hot gas. Warp the sampling domain first,
// then erode the cooling edge into thin curling tongues and detached wisps.
export function fireSheet() {
  const columns=8,rows=4,w=72,h=96;
  const data=new Uint8Array(columns*rows*w*h*4);
  let seed=4321;
  const lattice=Float32Array.from({length:4096},()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296);
  const cell=(x:number,y:number)=>lattice[(x&63)+64*(y&7)];
  const {lerp,smoothstep,clamp}=MathUtils;
  const fade=(f:number)=>f*f*(3-2*f);
  function noise(x:number,y:number) {
    const i=Math.floor(x),j=Math.floor(y),u=fade(x-i);
    return lerp(lerp(cell(i,j),cell(i+1,j),u),lerp(cell(i,j+1),cell(i+1,j+1),u),fade(y-j))-.5;
  }
  for(let f=0;f<columns*rows;f++) for(let j=1;j<h-1;j++) for(let i=1;i<w-1;i++) {
    const k=4*((Math.floor(f/columns)*h+j)*w*columns+f%columns*w+i);
    const x=2*i/w-1,y=j/h,t=f*8/(columns*rows);
    const a=noise(x*2+3,3*y-t);
    const u=x+(.25+.87*y)*a+.14*noise(x*5+7,6*y-t);
    const v=y*3.7-t+.48*noise(x*4,5*y-t);
    const eddy=noise(u*4+13,v)+.52*noise(u*9+8,v*2)+.25*noise(u*19,v*4)+.11*noise(u*38,v*8);
    const heat=.88-y-Math.abs(u)*.95+eddy*(.38+.62*y);
    const edge=smoothstep(y,.02,.2)*(1-smoothstep(y,.78,.98))*(1-smoothstep(Math.abs(x),.7,1));
    data[k]=255;
    data[k+1]=255*clamp(.016+heat*heat*1.48,0,1);
    data[k+2]=255*clamp((heat-.43)*.57,0,1);
    data[k+3]=255*edge*smoothstep(heat,-.025,.17);
  }
  const map=new DataTexture(data,w*columns,h*rows);
  map.magFilter=map.minFilter=LinearFilter;
  map.needsUpdate=true;
  return {map,columns,rows};
}
