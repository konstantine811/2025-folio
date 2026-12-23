import { Color, Float32BufferAttribute, PlaneGeometry } from "three";
import { GROUND, SHORE, YARD } from "./landmarks";
import { GATE_AT, railway } from "./layout";

export const route = railway();
const gate = route.at(GATE_AT);
const west = route.at(SHORE).x, east = gate.x + 245;
const north = route.at(GATE_AT + 205).z, south = gate.z + 150;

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
