import { DataTexture, LinearFilter, LinearMipmapLinearFilter, MathUtils } from "three";
import { PRINT_RADIUS } from "./desert-tracks";

const SIZE = 128;
const STEP = 2 * PRINT_RADIUS / SIZE;

// Coordinates on the left sole, in metres. Mirror across the direction
// of travel for the other foot. The inner digit carries the most weight.
const digits = [
  [-.087, .052, .030, .043, -.20],
  [-.031, .082, .032, .049, -.06],
  [ .028, .077, .029, .045,  .09],
  [ .080, .047, .024, .039,  .24],
];
function sole(x: number, z: number) {
  x += .0027 * Math.sin(117*x + 42*z) + .0016 * Math.cos(74*x - 171*z);
  z += .0018 * Math.sin(218*x + 178*z) + .0026 * Math.sin(82*x - 56*z);
  const arch = .017 * Math.sin(26*z);
  let distance = Math.min(
    Math.hypot((x-arch)/.055, (z+.103)/.095),
    Math.hypot((x+.004)/.094, (z+.029+.012*Math.cos(46*x))/.057),
  );
  for (const [u, v, width, length, angle] of digits) {
    const along = (z-v)/length;
    const across = (x-u-angle*(z-v))/width;
    const claw = Math.hypot(across * (2.3 + Math.max(0,along-1)), (along-1.62)/.86);
    distance = Math.min(distance, Math.hypot(across, along), claw);
  }
  const hollow = 1 - MathUtils.smoothstep(distance, .28, 1);
  const rim = Math.max(0, 1 - ((distance-1.06)/.28)**2);
  return hollow - .30 * rim * rim;
}

function texture(bytes: Uint8Array) {
  const map = new DataTexture(bytes, SIZE, SIZE);
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

/** Bake once per pack. The same pressure map drives the normal map on a
 * passing step and the deeper geometry when both feet hit the ground. */
export function stalkerPaw() {
  const surface = new Float32Array(SIZE*SIZE);
  const ink = new Uint8Array(SIZE*SIZE*4), normal = new Uint8Array(ink.length);
  let seed=37;
  const grain=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296-.5);
  for (let j=0; j<SIZE; j++) for (let i=0; i<SIZE; i++) {
    surface[j*SIZE+i] = sole((i+.5)*STEP-PRINT_RADIUS, (j+.5)*STEP-PRINT_RADIUS)*(1+.1*grain());
  }
  for (let i=0; i<surface.length; i++) {
    const k=i*4, h=surface[i];
    const dx = ((surface[i+1] ?? 0)-(surface[i-1] ?? 0))*.013/(2*STEP);
    const dz = ((surface[i+SIZE] ?? 0)-(surface[i-SIZE] ?? 0))*.013/(2*STEP);
    const s = 127/Math.hypot(1,dx,dz);
    normal[k]=128+dx*s;
    normal[k+1]=128+dz*s;
    normal[k+2]=128+s;
    normal[k+3]=255;
    const tone = Math.min(1,.86-.44*h+.14*grain());
    ink[k]=255*tone;
    ink[k+1]=255*tone*(1-.09*Math.max(0,h));
    ink[k+2]=255*tone*(1-.18*Math.max(0,h));
    ink[k+3]=255*Math.min(1,Math.abs(h)*4+Math.hypot(dx,dz)*1.7);
  }

  function pressure(x: number, z: number) {
    const u = (x+PRINT_RADIUS)/STEP-.5, v = (z+PRINT_RADIUS)/STEP-.5;
    const i = Math.floor(u), j = Math.floor(v);
    if (i<0 || j<0 || i>=SIZE-1 || j>=SIZE-1) return 0;
    const k=j*SIZE+i;
    const a=MathUtils.lerp(surface[k],surface[k+1],u-i);
    const b=MathUtils.lerp(surface[k+SIZE],surface[k+SIZE+1],u-i);
    const h=MathUtils.lerp(a,b,v-j);
    return h>0 ? 2.8*h : 5*h;
  }
  return { map: texture(ink), normalMap: texture(normal), pressure };
}
