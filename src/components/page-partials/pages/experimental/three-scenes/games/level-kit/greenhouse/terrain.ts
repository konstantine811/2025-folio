import { BufferGeometry, Color, Float32BufferAttribute, PlaneGeometry } from "three";
import { GROUND, SHORE, YARD } from "./landmarks";
import { GATE_AT, railway } from "./layout";

export const route = railway();
const gate = route.at(GATE_AT);
const west = route.at(SHORE).x, east = gate.x + 245;
const north = route.at(GATE_AT + 205).z, south = gate.z + 150;

// A continuous ballast shoulder on both sides. Its triangles serve as the
// walkable slope, without a step between the grass and the rail bed.
export const VERGE = 9;
export const railFloor = (side: number) => GROUND * Math.max(0,Math.min(1,(Math.abs(side)-2.3)/2.5));

export function shoulders() {
  const vertices: number[] = [], indices: number[] = [], colors: number[] = [];
  const rim = new Color("#766f60"), base = new Color("#686043");
  for (const sign of [-1,1]) {
    for (let s=SHORE; ; s+=3) {
      const end = Math.min(s, GATE_AT-YARD);
      for (const side of [2.28,4.85,VERGE+.2]) {
        const [x,z] = route.beside(end, sign*side);
        vertices.push(x, railFloor(side) + (side > 4 ? -.01 : 0), z);
        const color = side > 4 ? base : rim;
        colors.push(color.r,color.g,color.b);
      }
      const n = vertices.length/3-3;
      if (s>SHORE) for (const i of [n,n+1]) {
        if (sign>0) indices.push(i-3,i,i-2, i-2,i,i+1);
        else indices.push(i-3,i-2,i, i-2,i+1,i);
      }
      if (end===GATE_AT-YARD) break;
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(vertices,3));
  g.setAttribute("color", new Float32BufferAttribute(colors,3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

export function inYard(x: number, z: number) {
  return x > gate.x - YARD - 4 && x < gate.x + 4 && z < gate.z + 50 && z > gate.z - 14;
}

function fade(value: number) {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}

/** Rolling banks with a flat bed for the track, old road and station. */
export function elevation(x: number, z: number) {
  const p = route.at(route.nearest(x, z));
  const distance = Math.hypot(x - p.x, z - p.z);
  const yard = Math.hypot(Math.max(0, gate.x - YARD - x, x - gate.x),
    Math.max(0, gate.z - 10 - z, z - gate.z - 46));
  const shore = Math.min(x - west, east - x, z - north, south - z)
    + (6 * Math.sin(x * .094 + z * .17) + 9 * Math.sin(x * .031 - z * .074)) * fade((distance - 5) / 25);
  const waves = 12 + 5 * Math.cos(.066*x + .105*z) + 4 * Math.sin(x*.092 - z*.038) + 3 * Math.sin(z*.148);
  const rise = fade((distance - 18) / 31) * fade((yard - 4) / 20);
  return GROUND - 3 * fade(-shore / 7) + waves * rise * fade(shore / 23);
}

export function banks() {
  const width = east - west + 44, depth = south - north + 44;
  const g = new PlaneGeometry(width, depth, Math.ceil(width/5), Math.ceil(depth/5));
  g.rotateX(-Math.PI/2).translate((west+east)/2, 0, (north+south)/2);
  const points = g.attributes.position;
  const low = new Color("#455c41"), grass = new Color("#778748"), rock = new Color("#627169");
  const tint = new Color(), colors = [];
  for (let i = 0; i < points.count; ++i) {
    const x = points.getX(i), z = points.getZ(i), y = elevation(x,z);
    points.setY(i,y);
    tint.copy(low).lerp(grass, .45 + .26*Math.sin(.21*x + .06*z) + .22*Math.cos(.17*z))
      .lerp(rock,fade((y-5)/8));
    colors.push(tint.r,tint.g,tint.b);
  }
  g.setAttribute("color", new Float32BufferAttribute(colors,3));
  g.computeVertexNormals();
  return g;
}
