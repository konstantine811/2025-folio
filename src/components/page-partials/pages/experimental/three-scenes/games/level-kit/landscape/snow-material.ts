import type { Texture } from "three";
import type { Node } from "three/webgpu";
import type { ShaderNodeObject } from "three/tsl";
import { cameraPosition, cameraViewMatrix, float, floor, fract, hash, int, ivec2, materialColor, mix, normalWorld, positionWorld, sin, smoothstep, texture, textureLoad, vec2, vec3, vec4 } from "three/tsl";
import { roadMap } from "./road-map";
import { SPURS, TRACK } from "./redwall-height";
import { gale, valleyTile } from "./storm-nodes";

type Flow = ShaderNodeObject<Node>;
let roads: Texture | undefined;
/** Half of the track of the truck, and the width of its tyre, metres. */
const AXLE = 1.05, TYRE = .48;

/** Deep snow of the valley: wind-packed crust, drifts, glints, bare rock where it is too
 * steep, and the wheels of everything that has driven here. `x`, `z` in metres of the land. */
export function snowSurface(x: Flow, z: Flow, size: [number, number, number]) {
  const p = vec2(x, z), snow = valleyTile("snow"), tread = valleyTile("tread");
  const eye = positionWorld.sub(cameraPosition), far = eye.length();
  const wind = gale.wind, along = p.dot(wind), across = p.dot(vec2(wind.y.negate(), wind.x));

  // Calm swells with fields of wind-cut ridges. Their map looks downwind, see scripts/redwall-bake.py.
  const perp = vec2(wind.y.negate(), wind.x), drifts = valleyTile("drifts");
  const blown = (metres: number, offset: number) => {
    const s = texture(drifts, vec2(along, across).div(metres).add(offset)), v = s.xy.sub(.5).mul(2);
    return vec3(wind.mul(v.x).add(perp.mul(v.y)), s.z);
  };
  // Two places of the map trade off over the land, so the eye finds no repeat.
  const swap = smoothstep(.35, .65, texture(snow, p.div(310)).level(4).b);
  const ridges = mix(blown(64, 0), blown(53, .37), swap), swell = blown(233, .61);
  // Soft lumps and grain exist only underfoot.
  const close = smoothstep(17, 2, far), lumps = texture(snow, p.div(3.3)), crumbs = texture(snow, p.yx.div(.83));
  const soft = (s: Flow) => vec2(s.x.sub(.5), s.y.sub(.5).negate()).mul(2);
  let slope: Flow = ridges.xy.mul(1.5).add(swell.xy.mul(1.1)).add(soft(lumps.xy).mul(close.mul(.13).add(.02))).add(soft(crumbs.xy).mul(close).mul(.1));
  // Clean snow is white. Only the hollows keep a little of the sky.
  let white: Flow = mix(vec3(.8, .87, .95), vec3(1, .995, .985), smoothstep(.3, .56, ridges.z)).mul(crumbs.z.mul(close).mul(.06).add(.97));

  // The roads. The map is read by hand: 32-bit floats cannot be filtered everywhere.
  roads ??= roadMap(size[0], size[2], TRACK, SPURS);
  const g = p.add(vec2(size[0] / 2, size[2] / 2)).sub(.5), cell = floor(g), t = g.sub(cell);
  const read = (i: number, j: number) => textureLoad(roads!, ivec2(int(cell.x.add(i)).clamp(0, size[0] - 1), int(cell.y.add(j)).clamp(0, size[2] - 1)));
  const a = read(0, 0), b = read(1, 0), c = read(0, 1), d = read(1, 1);
  const road = mix(mix(a, b, t.x), mix(c, d, t.x), t.y);
  const dx = mix(b.sub(a), d.sub(c), t.y), dz = mix(c.sub(a), d.sub(b), t.x);
  let marks: Flow = float(0), pressed: Flow = float(0), dark: Flow = float(0), tilt: Flow = vec2(0);
  const drive = (side: Flow, way: Flow, right: Flow, ahead: Flow, offset: Flow, sure: Flow, age: number) => {
    const from = side.sub(offset), e = from.abs().sub(AXLE), inside = smoothstep(TYRE * .58, TYRE * .46, e.abs());
    const at = vec2(e.div(TYRE).add(.5), way.div(1.9).add(age * .37));
    const rubber = texture(tread, at).grad(vec2(side.dFdx().div(TYRE), way.dFdx().div(1.9)), vec2(side.dFdy().div(TYRE), way.dFdy().div(1.9)));
    // Blown snow has half filled the older ones.
    const drift = texture(snow, vec2(way.div(17).add(age), side.div(9).add(age * .7))).z;
    const clear = smoothstep(.78, .4, drift.add(age * .16)).mul(.7).add(.3).mul(sure);
    const wall = smoothstep(TYRE * .36, TYRE * .52, e.abs()).mul(smoothstep(TYRE * .8, TYRE * .56, e.abs()));
    const rim = smoothstep(TYRE * .5, TYRE * .72, e.abs()).mul(smoothstep(TYRE * 1.25, TYRE * .8, e.abs()));
    const out = right.mul(from.sign()), depth = inside.mul(clear);
    tilt = tilt.add(out.mul(rubber.x.sub(.5).mul(2)).add(ahead.mul(rubber.y.sub(.5).mul(2))).mul(depth).mul(1.25))
      .add(out.mul(e.sign()).mul(rim.mul(.5).sub(wall.mul(1.1))).mul(clear));
    marks = marks.max(depth);
    dark = dark.max(depth.mul(rubber.z.oneMinus().mul(.5).add(.16)).add(wall.mul(clear).mul(.3)));
    pressed = pressed.max(smoothstep(AXLE + 1.5, AXLE + .5, from.abs()).mul(sure));
  };
  const axes = (i: "x" | "z") => {
    const k = i === "x" ? "y" : "w", norm = (v: Flow) => v.div(v.length().max(.001));
    // A distance grows a metre a metre. Where it jumps, the map changes from one track to another.
    return [norm(vec2(dx[i], dz[i])), norm(vec2(dx[k], dz[k])), smoothstep(1.5, 1.2, vec2(dx[i], dz[i]).length())] as const;
  };
  {
    const [right, ahead, sure] = axes("x"), way = road.y;
    drive(road.x, way, right, ahead, sin(way.mul(.041)).mul(.42).add(.35), sure, 0);
    drive(road.x, way, right, ahead, sin(way.mul(.057).add(2)).mul(.5).sub(.5), sure, 1);
  }
  {
    const [right, ahead, sure] = axes("z");
    drive(road.z, road.w, right, ahead, sin(road.w.mul(.09)).mul(.12), sure, 0);
  }
  // Packed snow between the wheels is flatter and greyer, with crumbs of the crust.
  slope = slope.mul(mix(float(1), float(.62), pressed)).mul(marks.mul(.75).oneMinus()).add(tilt);
  white = mix(white, vec3(.74, .79, .85).mul(lumps.z.mul(.3).add(.8)), pressed.mul(.55)).mul(dark.oneMinus());

  // Snakes of loose snow run over everything.
  const snake = texture(snow, vec2(along.sub(gale.path.mul(.62)).div(32), across.add(sin(along.mul(.11)).mul(1.4)).div(16))).level(2).z
    .mul(texture(snow, vec2(along.sub(gale.path.mul(.8)).div(64), across.div(37)).add(.4)).level(2).z);
  const loose = smoothstep(.2, .62, snake).mul(gale.power).mul(gale.gust.mul(.75).add(.15));
  white = mix(white, vec3(1.06, 1.07, 1.08), loose);
  slope = slope.mul(loose.mul(.7).oneMinus());

  // Single crystals flash as the eye moves.
  const grid = p.mul(150), grain = floor(grid), spot = smoothstep(.42, .1, fract(grid).sub(.5).length());
  const turn = hash(grain.x.add(4000).mul(7919).add(grain.y.add(4000)));
  const flash = smoothstep(.985, 1, sin(turn.mul(6283).add(eye.x.add(eye.z).add(eye.y).mul(9))));
  const glint = flash.mul(spot).mul(smoothstep(9, 2.5, far)).mul(smoothstep(.55, .7, turn));
  white = white.mul(glint.mul(2.6).add(1));

  const n = normalWorld, y = positionWorld.y, share = smoothstep(.35, .65, n.x.abs().div(n.x.abs().add(n.z.abs()).max(.001)));
  // The rock of the cliffs around, see scripts/redwall-crags.py. Both sizes lean like their ribs.
  const rock = valleyTile("rock"), side = vec3(n.z, 0, n.x.negate());
  const face = (metres: number) => mix(texture(rock, vec2(x.mul(n.z.sign()).add(y.mul(.3)), y).div(metres)), texture(rock, vec2(z.mul(n.x.sign().negate()).add(y.mul(.3)), y).div(metres)), share);
  const big = face(31), small = face(7.3);
  const stone = mix(vec3(.016, .019, .024), vec3(.2, .212, .228), big.b.mul(.62).add(small.b.mul(.38)).pow(1.35)).mul(small.b.mul(.8).add(.45));
  const carved = big.xy.sub(.5).mul(2.1).add(small.xy.sub(.5).mul(1.3));
  const cover = smoothstep(.5, .7, n.y.add(carved.y.mul(.34)).add(lumps.z.sub(.5).mul(.1))).max(smoothstep(.76, .86, n.y));

  const bent = n.add(vec3(slope.x, 0, slope.y).mul(cover)).add(side.mul(carved.x).add(vec3(0, carved.y, 0)).mul(cover.oneMinus())).normalize();
  return {
    color: mix(stone, materialColor.rgb.mul(white), cover),
    roughness: mix(float(.9), float(.86), cover).sub(marks.mul(.16)),
    normal: cameraViewMatrix.mul(vec4(bent, 0)).xyz.normalize(),
  };
}
