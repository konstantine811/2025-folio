import type { Texture } from "three";
import type { Node } from "three/webgpu";
import type { ShaderNodeObject } from "three/tsl";
import { cameraPosition, cameraViewMatrix, float, floor, Fn, fract, hash, If, int, ivec2, materialColor, mix, normalWorld, positionWorld, property, sin, smoothstep, texture, textureLoad, vec2, vec3, vec4 } from "three/tsl";
import { roadMap } from "./road-map";
import { SPURS, TRACK } from "./redwall-height";
import { gale, valleyTile } from "./storm-nodes";

type Flow = ShaderNodeObject<Node>;
let roads: Texture | undefined;
/** Half of the track of the trucks that drive here, and the width of their tyres, metres. */
const AXLE = 1.05, TYRE = .48;

/** A fresh rut of one wheel: metres from its middle to the right and along it, the direction of the right on the ground, and how deep, 0…1. */
export type Rut = { side: Flow; way: Flow; right: Flow; depth: Flow; tyre: number };
/** How far from the middle a rut of this tyre still shapes the snow. */
export const rutReach = (tyre: number) => tyre * 1.25;

/** Deep snow of the valley: wind-packed crust, drifts, glints, bare rock where it is too
 * steep, and the wheels of everything that has driven here. `x`, `z` in metres of the land.
 * With a `rut` it is the same snow where a wheel has just pressed it, for a strip laid over the land.
 * It covers most of the picture: what a pixel does not show, its branch does not read. */
export function snowSurface(x: Flow, z: Flow, size: [number, number, number], rut?: Rut) {
  // The colour is asked for first, and leaves the other two here.
  const rough = property("float", "snowRough"), facing = property("vec3", "snowFacing");
  const color = Fn(() => {
    const snow = valleyTile("snow"), tread = valleyTile("tread"), drifts = valleyTile("drifts"), rock = valleyTile("rock");
    const p = vec2(x, z).toVar(), px = p.dFdx().toVar(), py = p.dFdy().toVar();
    /** A tile read inside a branch is told how large the pixel is. */
    const read = (tile: Texture, at: Flow, dx: Flow, dy: Flow) => texture(tile, at).grad(dx, dy);
    const eye = positionWorld.sub(cameraPosition).toVar(), far = eye.length().toVar();
    const wind = gale.wind, perp = vec2(wind.y.negate(), wind.x), along = p.dot(wind).toVar(), across = p.dot(perp).toVar();

    // Calm swells with fields of wind-cut ridges. Their map looks downwind, see scripts/redwall-bake.py.
    const blown = (metres: number, offset: number) => {
      const s = texture(drifts, vec2(along, across).div(metres).add(offset)), v = s.xy.sub(.5).mul(2);
      return vec3(wind.mul(v.x).add(perp.mul(v.y)), s.z);
    };
    // Two places of the map trade off over the land, so the eye finds no repeat.
    const swap = smoothstep(.35, .65, texture(snow, p.div(310)).level(4).b);
    const ridges = mix(blown(64, 0), blown(53, .37), swap).toVar(), swell = blown(233, .61);
    // Soft lumps and grain exist only underfoot.
    const close = smoothstep(17, 2, far).toVar(), lumps = texture(snow, p.div(3.3)).toVar();
    const soft = (s: Flow) => vec2(s.x.sub(.5), s.y.sub(.5).negate()).mul(2);
    const slope = ridges.xy.mul(1.5).add(swell.xy.mul(1.1)).add(soft(lumps.xy).mul(close.mul(.13).add(.02))).toVar();
    // Clean snow is white. Only the hollows keep a little of the sky.
    const white = mix(vec3(.8, .87, .95), vec3(1, .995, .985), smoothstep(.3, .56, ridges.z)).toVar(), crumb = float(.97).toVar();
    If(close.greaterThan(0), () => {
      const crumbs = read(snow, p.yx.div(.83), px.yx.div(.83), py.yx.div(.83)).toVar();
      slope.addAssign(soft(crumbs.xy).mul(close).mul(.1));
      crumb.addAssign(crumbs.z.mul(close).mul(.06));
    });
    white.mulAssign(crumb);

    // The roads. The map is read by hand: 32-bit floats cannot be filtered everywhere.
    roads ??= roadMap(size[0], size[2], TRACK, SPURS);
    const g = p.add(vec2(size[0] / 2, size[2] / 2)).sub(.5).toVar(), cell = floor(g).toVar(), t = g.sub(cell).toVar();
    const near = (i: number, j: number) => textureLoad(roads!, ivec2(int(cell.x.add(i)).clamp(0, size[0] - 1), int(cell.y.add(j)).clamp(0, size[2] - 1))).toVar();
    const a = near(0, 0), b = near(1, 0), c = near(0, 1), d = near(1, 1);
    const road = mix(mix(a, b, t.x), mix(c, d, t.x), t.y).toVar(), rx = road.dFdx().toVar(), ry = road.dFdy().toVar();
    const marks = float(0).toVar(), pressed = float(0).toVar(), dark = float(0).toVar(), tilt = vec2(0).toVar();
    /** The tread, the walls and the thrown up rims of one wheel. `e`: metres from its middle, growing along `out`.
     * `sx`, `sy`: how the place across and along the rut changes over the screen. */
    const press = (e: Flow, way: Flow, sx: Flow, sy: Flow, out: Flow, ahead: Flow, clear: Flow, tyre: number, shift: number) => {
      const metres = vec2(tyre, tyre * 3.96), off = e.abs().toVar(), inside = smoothstep(tyre * .58, tyre * .46, off);
      const rubber = read(tread, vec2(e, way).div(metres).add(vec2(.5, shift)), sx.div(metres), sy.div(metres)).toVar();
      const wall = smoothstep(tyre * .36, tyre * .52, off).mul(smoothstep(tyre * .8, tyre * .56, off)).toVar();
      const rim = smoothstep(tyre * .5, tyre * .72, off).mul(smoothstep(rutReach(tyre), tyre * .8, off));
      const depth = inside.mul(clear).toVar();
      tilt.addAssign(out.mul(rubber.x.sub(.5).mul(2)).add(ahead.mul(rubber.y.sub(.5).mul(2))).mul(depth).mul(1.25)
        .add(out.mul(e.sign()).mul(rim.mul(.5).sub(wall.mul(1.1))).mul(clear)));
      marks.assign(marks.max(depth));
      dark.assign(dark.max(depth.mul(rubber.z.oneMinus().mul(.5).add(.16)).add(wall.mul(clear).mul(.3))));
    };
    const trail = (i: "xy" | "zw", tracks: { offset: (way: Flow) => Flow; age: number }[]) => {
      const [u, v] = i === "xy" ? ["x", "y"] as const : ["z", "w"] as const;
      const place = road[i].toVar(), widest = AXLE + 1.5;
      // Nothing of any wheel reaches further, whatever its way winds like.
      If(place.x.abs().lessThan(widest + 1), () => {
        const dx = mix(b.sub(a), d.sub(c), t.y).toVar(), dz = mix(c.sub(a), d.sub(b), t.x).toVar(), norm = (n: Flow) => n.div(n.length().max(.001)).toVar();
        // A distance grows a metre a metre. Where it jumps, the map changes from one track to another.
        const across = vec2(dx[u], dz[u]).toVar(), right = norm(across), ahead = norm(vec2(dx[v], dz[v])), sure = smoothstep(1.5, 1.2, across.length()).toVar();
        for (const { offset, age } of tracks) {
          const from = place.x.sub(offset(place.y)).toVar(), e = from.abs().sub(AXLE).toVar();
          pressed.assign(pressed.max(smoothstep(widest, AXLE + .5, from.abs()).mul(sure)));
          If(e.abs().lessThan(rutReach(TYRE)), () => {
            // Blown snow has half filled the older ones.
            const fill = vec2(17, 9), drift = read(snow, place.yx.div(fill).add(vec2(age, age * .7)), rx[i].yx.div(fill), ry[i].yx.div(fill)).z;
            const clear = smoothstep(.78, .4, drift.add(age * .16)).mul(.7).add(.3).mul(sure).toVar();
            press(e, place.y, rx[i], ry[i], right.mul(from.sign()), ahead, clear, TYRE, age * .37);
          });
        }
      });
    };
    trail("xy", [
      { offset: way => sin(way.mul(.041)).mul(.42).add(.35), age: 0 },
      { offset: way => sin(way.mul(.057).add(2)).mul(.5).sub(.5), age: 1 },
    ]);
    trail("zw", [{ offset: way => sin(way.mul(.09)).mul(.12), age: 0 }]);
    if (rut) {
      // A new wheel wipes out what the old ones left.
      const { side, way, right, depth, tyre } = rut, old = smoothstep(rutReach(tyre), tyre * .7, side.abs()).mul(depth).oneMinus().toVar(), on = vec2(side, way);
      for (const v of [tilt, marks, dark]) v.mulAssign(old);
      press(side, way, on.dFdx(), on.dFdy(), right, vec2(right.y, right.x.negate()), depth, tyre, 0);
    }
    // Packed snow between the wheels is flatter and greyer, with crumbs of the crust.
    slope.assign(slope.mul(mix(float(1), float(.62), pressed)).mul(marks.mul(.75).oneMinus()).add(tilt));
    white.assign(mix(white, vec3(.74, .79, .85).mul(lumps.z.mul(.3).add(.8)), pressed.mul(.55)).mul(dark.oneMinus()));

    // Snakes of loose snow run over everything.
    const snake = texture(snow, vec2(along.sub(gale.path.mul(.62)).div(32), across.add(sin(along.mul(.11)).mul(1.4)).div(16))).level(2).z
      .mul(texture(snow, vec2(along.sub(gale.path.mul(.8)).div(64), across.div(37)).add(.4)).level(2).z);
    const loose = smoothstep(.2, .62, snake).mul(gale.power).mul(gale.gust.mul(.75).add(.15)).toVar();
    white.assign(mix(white, vec3(1.06, 1.07, 1.08), loose));
    slope.mulAssign(loose.mul(.7).oneMinus());

    // Single crystals flash as the eye moves.
    If(far.lessThan(9), () => {
      const grid = p.mul(150), grain = floor(grid).toVar(), spot = smoothstep(.42, .1, fract(grid).sub(.5).length());
      const turn = hash(grain.x.add(4000).mul(7919).add(grain.y.add(4000))).toVar();
      const flash = smoothstep(.985, 1, sin(turn.mul(6283).add(eye.x.add(eye.z).add(eye.y).mul(9))));
      const glint = flash.mul(spot).mul(smoothstep(9, 2.5, far)).mul(smoothstep(.55, .7, turn));
      white.mulAssign(glint.mul(2.6).add(1));
    });

    const n = normalWorld.toVar(), shade = materialColor.rgb.mul(white).toVar(), lean = vec3(slope.x, 0, slope.y).toVar();
    rough.assign(.86);
    // The rock of the cliffs around, see scripts/redwall-crags.py. Both sizes lean like their ribs.
    const y = positionWorld.y.toVar(), yx = y.dFdx().toVar(), yy = y.dFdy().toVar();
    If(n.y.lessThan(.86), () => {
      const side = vec3(n.z, 0, n.x.negate()), share = smoothstep(.35, .65, n.x.abs().div(n.x.abs().add(n.z.abs()).max(.001))).toVar();
      const left = n.z.sign().toVar(), fore = n.x.sign().negate().toVar();
      const face = (metres: number) => {
        const on = (v: Flow, vx: Flow, vy: Flow, s: Flow) => read(rock, vec2(v.mul(s).add(y.mul(.3)), y).div(metres), vec2(vx.mul(s).add(yx.mul(.3)), yx).div(metres), vec2(vy.mul(s).add(yy.mul(.3)), yy).div(metres));
        return mix(on(p.x, px.x, py.x, left), on(p.y, px.y, py.y, fore), share).toVar();
      };
      const big = face(31), small = face(7.3);
      const stone = mix(vec3(.016, .019, .024), vec3(.2, .212, .228), big.b.mul(.62).add(small.b.mul(.38)).pow(1.35)).mul(small.b.mul(.8).add(.45));
      const carved = big.xy.sub(.5).mul(2.1).add(small.xy.sub(.5).mul(1.3)).toVar();
      const cover = smoothstep(.5, .7, n.y.add(carved.y.mul(.34)).add(lumps.z.sub(.5).mul(.1))).max(smoothstep(.76, .86, n.y)).toVar();
      shade.assign(mix(stone, shade, cover));
      lean.assign(lean.mul(cover).add(side.mul(carved.x).add(vec3(0, carved.y, 0)).mul(cover.oneMinus())));
      rough.assign(mix(float(.9), float(.86), cover));
    });
    rough.subAssign(marks.mul(.16));
    facing.assign(cameraViewMatrix.mul(vec4(n.add(lean).normalize(), 0)).xyz.normalize());
    return shade;
  })();
  return { color, roughness: rough as unknown as Flow, normal: facing as unknown as Flow };
}
