import { BufferGeometry, Float32BufferAttribute, ShaderMaterial, DoubleSide, type Texture } from "three";

// Work in faceplate pixels. Each cap samples its own printed key from the
// same atlas as the enamel, display, fasteners and ventilation slots.
export type Point = [x: number, y: number, depth: number];
export type Tile = [x: number, y: number, w: number, h: number];
const dark: Tile = [76,166,42,42], metal: Tile = [161,166,42,42], enamel: Tile = [246,166,42,42];
const side: Tile = [2,653,392,105];

export function rim(x: number, y: number, w: number, h: number, r: number, z: number): Point[] {
  return [
    [x+r,y,z],[x+w-r,y,z],[x+w,y+r,z],[x+w,y+h-r,z],
    [x+w-r,y+h,z],[x+r,y+h,z],[x,y+h-r,z],[x,y+r,z],
  ];
}

/**
 * The enamel housing both wall panels share: a back, a stepped shoulder with
 * side vents, the faceplate and a glass screen recessed in a rubber gasket.
 * Callers add their own controls before building.
 */
export function panelBuilder() {
  const positions: number[] = [], uv: number[] = [], tint: number[] = [], indices: number[] = [];
  // A flat face sampled straight from the faceplate (atlas pixels = plate pixels).
  function face(points: Point[], tile: Tile | "plate", light: number, cap = false) {
    const start = positions.length / 3;
    const [u,v,w,h] = tile === "plate" ? [0,0,0,0] : tile;
    for (const [i,[x,y,z]] of points.entries()) {
      positions.push((x-200)*.00104, (320-y)*.00104, z*.001);
      const s = cap ? (x-points[7][0])/(points[2][0]-points[7][0]) : Number(i===1 || i===2);
      const t = cap ? (y-points[0][1])/(points[4][1]-points[0][1]) : Number(i>=2);
      if (tile === "plate") uv.push(x/768, y/768);
      else uv.push((u+s*w)/768, (v+t*h)/768);
      tint.push(light);
      if(i>1) indices.push(start, start+i, start+i-1);
    }
  }
  function cap(points: Point[], tile: Tile, display = false) {
    face(points, tile, display ? -1 : 1, true);
  }
  function join(a: Point[], b: Point[], tile: Tile, brightness = 1, vents = false) {
    const light = [1.21,1,.73,.57,.42,.46,.69,1.03];
    for(let i=0;i<8;i++){
      const j=(i+1)%8;
      face([a[i],a[j],b[j],b[i]], vents && (i===2 || i===6) ? side : tile, brightness*light[i]);
    }
  }
  // The flat band between two rims in one plane, printed with the plate.
  function ring(outer: Point[], inner: Point[]) {
    for(let i=0;i<8;i++){
      const j=(i+1)%8;
      face([outer[i],outer[j],inner[j],inner[i]], "plate", 1);
    }
  }
  const back = rim(14,0,372,640,32,-64), mount = rim(9,-3,382,646,34,1);
  const joint = rim(-16,-16,432,672,38,12);
  const shoulder = rim(-16,-16,432,672,38,83);
  const plate = rim(0,0,400,640,28,99);
  cap(back,dark); join(back,mount,dark); join(mount,joint,metal,.52);
  join(joint,shoulder,enamel,.84,true); join(shoulder,plate,enamel); cap(plate,[0,0,400,640]);

  // Recess the glass inside a raised, stepped rubber gasket.
  const base = rim(17,76,366,280,17,98);
  const shell = rim(21,80,358,272,14,124);
  const lip = rim(26,85,348,262,10,129);
  const inner = rim(32,92,336,248,8,113);
  join(base,shell,dark); join(shell,lip,metal,.84); join(lip,inner,dark,.55);
  cap(inner,[416,4,336,248],true);

  function build() {
    const geometry = new BufferGeometry();
    geometry.setIndex(indices);
    geometry.setAttribute("position",new Float32BufferAttribute(positions,3));
    geometry.setAttribute("uv",new Float32BufferAttribute(uv,2));
    geometry.setAttribute("shade",new Float32BufferAttribute(tint,1));
    return geometry;
  }
  return { cap, join, ring, build, tiles: { dark, metal, enamel } };
}

export function terminalGeometry() {
  const { cap, join, build } = panelBuilder();
  for(let i=0;i<12;i++) {
    const x=34+i%3*58, y=389+Math.floor(i/3)*42;
    const key=rim(x+1,y+1,51,35,4,111);
    join(rim(x-1,y-1,55,39,5,98),key,dark,1.15);
    cap(key,[x+1,y+1,51,35]);
  }
  const reader=rim(228,383,144,177,9,116);
  join(rim(225,380,150,183,11,98),reader,metal);
  cap(reader,[228,383,144,177]);
  return build();
}

export function terminalMaterial(atlas: Texture) {
  return new ShaderMaterial({
    side: DoubleSide,
    uniforms: { atlas: { value: atlas }, stage: { value: 0 }, scan: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float shade;
      uniform float stage;
      varying vec2 coord;
      varying float light;
      void main() {
        coord = vec2(uv.x, 1. - uv.y - (shade < 0. ? stage / 3. : 0.));
        light = abs(shade);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D atlas;
      uniform float scan, stage;
      varying vec2 coord;
      varying float light;
      void main(){
        vec3 color = texture2D(atlas,coord).rgb * light;
        vec2 pad = (vec2(coord.x,1.-coord.y)*768. - vec2(244.,399.))/vec2(112.,119.);
        if (all(greaterThan(pad,vec2(0.))) && all(lessThan(pad,vec2(1.)))) {
          vec3 beam = stage > 1.5 ? vec3(.18,.84,.54) : vec3(.12,.37,.9);
          color += beam * (1. - smoothstep(.005,.067,abs(pad.y-scan)));
        }
        gl_FragColor = vec4(color,1.);
        #include <colorspace_fragment>
      }
    `,
  });
}
