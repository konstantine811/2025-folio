import { DataTexture, FloatType, NearestFilter, RGBAFormat, Vector3 } from "three";

/** How the lower boughs of a spruce give way to a body. Each is one springy rod held by the trunk:
 * the body bends all of it, it slips off, swings through and comes to rest. */
export type BoughMap = Record<string, { boughs: number[][]; of: string }>;
export const BOUGHS_URL = "/3d-models/redwall/boughs.json";
/** Trees that can move at the same time. */
export const SLOTS = 4;
/** Furthest a bough bends, as an angle at its end, before it slips off the body. */
const MOST = 1.05;
const COLUMNS = 512;

/** For every slot and bough: where it grows and how long it is, then the axis it is bent about times the angle. */
export const boughData = new DataTexture(new Float32Array(COLUMNS * SLOTS * 4), COLUMNS, SLOTS, RGBAFormat, FloatType);
boughData.minFilter = boughData.magFilter = NearestFilter;

type Rod = { base: Vector3; way: Vector3; long: number; bend: Vector3; speed: Vector3; side: number; slipped: boolean };
export type Body = { x: number; y: number; z: number; radius: number; height: number };
const aim = new Vector3(), axis = new Vector3(), side = new Vector3(), pull = new Vector3();

export class Boughs {
  rods: Rod[];
  /** Seconds since anything moved. */
  rest = Infinity;
  constructor(list: number[][]) {
    this.rods = list.map(([x, y, z, tx, ty, tz]) => {
      const base = new Vector3(x, y, z), way = new Vector3(tx, ty, tz).sub(base), long = way.length();
      return { base, way: way.divideScalar(long), long, bend: new Vector3(), speed: new Vector3(), side: 0, slipped: false };
    });
  }
  /** `body` in the metres of the tree: feet, radius, height. */
  step(dt: number, body?: Body) {
    let busy = false;
    for (const rod of this.rods) {
      const { base, way, long, bend, speed } = rod;
      if (base.y > 3.2) break;
      // Where the body presses hardest, and how far the end has to go for the bough to lie beside it.
      let need = 0, touch = false;
      if (body && base.y < body.y + body.height + .6) {
        side.set(-way.z, 0, way.x).normalize();
        for (let s = .25; s <= 1.001; s += .125) {
          // The bough at rest decides the side, the bent one decides the contact.
          const x = base.x + way.x * long * s - body.x, z = base.z + way.z * long * s - body.z, y = base.y + way.y * long * s - body.y;
          if (y < -.1 || y > body.height) continue;
          const off = x * side.x + z * side.z, along = Math.hypot(x - off * side.x, z - off * side.z);
          if (along >= body.radius || Math.abs(off) > body.radius + .05) { if (along < body.radius && rod.side && off * rod.side < 0) touch = true; if (!touch) continue; }
          touch = true;
          if (!rod.side) rod.side = Math.sign(off) || 1;
          const clear = Math.sqrt(Math.max(0, body.radius ** 2 - along ** 2)) - off * rod.side;
          need = Math.max(need, clear / (long * s ** 1.6));
        }
      }
      if (!touch) { rod.side = 0; rod.slipped = false; }
      if (need > MOST) rod.slipped = true;
      // A short bough is a stiff one.
      const pace = 11 / Math.sqrt(Math.max(.5, long)), drag = pace * .2;
      if (touch && !rod.slipped && need > 0) {
        // Pushed aside, and a little down.
        aim.copy(side).multiplyScalar(rod.side).setY(-.22).normalize().multiplyScalar(need);
        const held = bend.dot(aim) / need;
        if (held < need) {
          pull.copy(aim).sub(bend).multiplyScalar(Math.min(1, dt * 26));
          bend.add(pull);
          speed.copy(pull).divideScalar(Math.max(dt, .004)).clampLength(0, 5);
        }
        busy = true;
      } else if (bend.lengthSq() + speed.lengthSq() > 1e-6) {
        // Small steps: a stiff spring blows up on a slow frame.
        for (let left = Math.min(dt, .1); left > 0; left -= .008) {
          const h = Math.min(left, .008);
          speed.addScaledVector(bend, -pace * pace * h).multiplyScalar(Math.exp(-drag * h));
          bend.addScaledVector(speed, h);
        }
        busy = true;
      }
    }
    this.rest = busy ? 0 : this.rest + dt;
    return busy;
  }
  write(slot: number) {
    const out = boughData.image.data as Float32Array;
    this.rods.forEach(({ base, way, long, bend }, i) => {
      axis.crossVectors(way, bend);
      out.set([base.x, base.y, base.z, long, axis.x, axis.y, axis.z, 0], (slot * COLUMNS + (i + 1) * 2) * 4);
    });
    boughData.needsUpdate = true;
  }
}
/** Bytes of `of`: a bough of each point, counted from 1. */
export const boughOf = (packed: string) => Float32Array.from(atob(packed), c => c.charCodeAt(0));
