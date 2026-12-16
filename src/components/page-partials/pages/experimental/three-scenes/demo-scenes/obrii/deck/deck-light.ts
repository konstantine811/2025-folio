import { Color, MathUtils, Vector3 } from "three";

import { deskLamp } from "./deck-layout.ts";

// The bake and the pilot use the same fixture positions. Only the offline
// baker traces visibility rays. In Play the key points to the lit side.
export const lightRange = 2.55;
const { abs, exp, cos, PI, max } = Math;
const { smoothstep } = MathUtils;
const bell = (v: number) => exp(-v * v);
const lamp = (x: number, y: number, z: number) => exp(-x*x - y*y - z*z);

type Triple = [number, number, number];
function spot(at: Triple, aim: Triple, cone: number, watts: Triple) {
  const source = new Vector3(...at);
  const axis = new Vector3(...aim).sub(source).normalize();
  return { source, axis, watts, outer: cos(cone * PI / 180), inner: cos(.54 * cone * PI / 180) };
}

// Sources sit just below the diffuser, outside its housing. Narrow beams
// leave a dark gap between the work surfaces and the surrounding walls.
const garden = [
  spot([4.8,2.18,.92], [4.7,.72,1.03], 53, [1.73,4.3,2.48]),
  spot([4.32,3.1,3.9], [4.85,.8,4.03], 36, [2.27,5.77,3.77]),
  spot([6.35,2.36,2.6], [5.98,.95,2.6], 39, [1.14,2.12,1.93]),
];
// Light escapes through the slots halfway up all four sides of the marble case.
const [lx, base, lz] = deskLamp.position;
const ly = base + deskLamp.half[1];
export const deskEmitter = spot([lx,ly,lz], [lx,base,lz], 137, [1.52,.77,.28]);
const berth = [
  spot([-4.32,3.1,3.9], [-4.92,.6,4.12], 30, [4.93,2.92,1.59]),
  deskEmitter,
  spot([-6.35,2.36,2.6], [-5.83,.88,2.59], 35, [1.94,1.26,.73]),
  spot([-6.35,2.36,.87], [-4.86,1.16,.4], 30, [1.49,1.05,.71]),
];
const cafe = [
  spot([3.982,2.119,6.689], [4.05,.85,6.72], 41, [3.22,2.02,1.05]),
  spot([6.35,2.36,9.53], [5.8,1.12,9.42], 37, [2.84,1.5,.61]),
  spot([6.35,2.36,7.8], [6.04,1,7.7], 39, [1.6,.96,.54]),
];
const radio = [
  spot([-4.32,3.1,9.1], [-5.42,.93,8.87], 29, [2.42,4.03,4.83]),
  spot([-6.34,2.36,7.8], [-5.4,.9,7.75], 45, [.96,1.61,2.37]),
  spot([-6.34,2.36,6.07], [-5.27,.1,6.33], 29, [.87,1.25,1.57]),
];
const gate = [
  spot([2.26,5,17.95], [2.66,1.31,17.12], 24, [16.7,14.2,10.3]),
  spot([-2.26,5,15.85], [-3.24,.48,15.7], 21, [4.29,6.1,6.45]),
];

/** Every room spot, for shaders that light particles like the bake (deck-atmosphere.tsx). */
export const roomSpots = [garden, berth, cafe, radio, gate].flat();

/** Room fixtures (just below each diffuser), for the insects around them. */
export const fixtures = [garden, berth, cafe, radio, gate].flat().map(({ source }) => source);

export function inPassage(x: number, z: number) {
  return z >= 0 && z < 12.57 && (abs(x) < 2.35 || z > 10.45);
}

type Visibility = (source: Vector3) => number;

export function deckLight(out: Color, x: number, y: number, z: number, key?: Vector3, visible?: Visibility) {
  const a = abs(x);
  key?.set(-3, 5, 2).normalize();
  if (z < 0) {
    // The pier shadows run diagonally across the deck from the side windows.
    const glass = smoothstep(-z, 15.4, 19);
    const bow = smoothstep(-z, 41, 50);
    const rib = cos((z + .39 * (7.5 - a) - .19 * y) * (2 * PI / 5.6));
    const sky = glass * (.12 + .64 * smoothstep(a, .5, 7.6)) * (1 - .87 * smoothstep(rib, .44, .94));
    const rim = bow * (.4 + .96 * bell(x / 3.7)) + sky * (1 - bow);
    const strips = bell((a - 4.3) / 1.55) * (.4 + .52 * cos((z + 1.4) * (2 * PI / 5.6)));
    const centre = bell(x / 2.7) * (.29 + .21 * cos((z + 2.8) * (2 * PI / 11.2)));
    const gate = .72 * bell((a - 2) / 2.8) * bell(z / 2.7);
    const wash = .36 + centre + gate + .26 * strips;
    return out.setRGB(wash + .62*rim + .69*strips, wash + .91*rim + .48*strips, wash + 1.08*rim + .26*strips);
  }

  if (inPassage(x,z)) {
    // No powered fixtures in the service passage. A trace of reflected
    // light at an open threshold lets the player find the side rooms.
    const door = bell((abs(z - 5.2) - 2.6) / .78);
    const spill = (.011 + .055 * smoothstep(a,.6,2.35)) * door * bell(y / 1.64);
    const end = .075 * bell(z/.55) + .036 * bell((z-12.56)/.86);
    const faint = .007 + end + spill;
    return out.setRGB(.8*faint, faint, 1.14*faint);
  }

  let sources;
  if (z >= 12.57) {
    const ring = lamp(x/2.25, (y-2.18)/2.8, (z-20.14)/1.96);
    const stairs = lamp(x/2.56, (y-.69)/.76, (z-18.23)/.92);
    const edge = bell((a-5.85)/.69) * bell((y-2.5)/1.6);
    out.setRGB(.048 + .33*ring + .4*stairs + .06*edge,
      .072 + .94*ring + .23*stairs + .19*edge, .094 + .91*ring + .14*stairs + .24*edge);
    sources = gate;
  } else if (x > 0 && z < 5.2) {
    const leaf = lamp(max(0,abs(x-4.8)-1.04)/.83, (y-1.36)/.82, (abs(z-2.6)-1.68)/.65);
    out.setRGB(.022 + .094*leaf, .056 + .26*leaf, .049 + .13*leaf);
    sources = garden;
  } else if (x > 0) {
    const counter = lamp((x-6)/.75, (y-1.33)/.92, (z-9.58)/.55);
    out.setRGB(.061 + .67*counter,.043 + .32*counter,.032 + .11*counter);
    sources = cafe;
  } else if (z < 5.2) {
    const desk = lamp((x-lx)/.95, (y-ly)/.87, (z-lz)/.97);
    out.setRGB(.046 + .43*desk,.039 + .22*desk,.035 + .09*desk);
    sources = berth;
  } else {
    const screens = lamp((x+5.64)/.85, (y-1.38)/.65, max(0,abs(z-7.8)-.91)/.57);
    out.setRGB(.019 + .11*screens,.036 + .38*screens,.052 + .52*screens);
    sources = radio;
  }

  key?.set(-.007, .035, .008);
  for (const { source, axis, inner, outer, watts } of sources) {
    const dx = source.x-x, dy = source.y-y, dz = source.z-z;
    const d = Math.sqrt(dx*dx + dy*dy + dz*dz);
    if (d < .001) continue;
    const beam = -(axis.x*dx + axis.y*dy + axis.z*dz) / d;
    if (beam <= outer) continue;
    const intensity = smoothstep(beam,outer,inner) * (visible ? visible(source) : 1) / (.48 + d*d);
    out.r += watts[0]*intensity;
    out.g += watts[1]*intensity;
    out.b += watts[2]*intensity;
    if (key) {
      const weight = intensity * max(...watts) / d;
      key.x += weight*dx;
      key.y += weight*dy;
      key.z += weight*dz;
    }
  }
  key?.normalize();
  return out;
}
