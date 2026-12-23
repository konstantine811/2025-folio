export type RailPose = { x: number; z: number; dx: number; dz: number };
/** A straight in metres, or [radius, degrees]: positive turns left (north). */
export type RailSection = number | [radius: number, degrees: number];

type Piece = { from: number; length: number; x: number; z: number; angle: number; curve: number };

/** The railcar's line beyond the lift: straights and arcs from a point heading +X. */
export class Route {
  readonly length: number;
  private readonly pieces: Piece[] = [];

  constructor(x: number, z: number, sections: RailSection[]) {
    let from = 0, angle = 0;
    for (const section of sections) {
      const arc = typeof section !== "number";
      const turn = arc ? section[1] * Math.PI / 180 : 0;
      const length = arc ? section[0] * Math.abs(turn) : section;
      const piece = { from, length, x, z, angle, curve: arc ? Math.sign(turn) / section[0] : 0 };
      this.pieces.push(piece);
      ({ x, z } = this.along(piece, length));
      angle += turn;
      from += length;
    }
    this.length = from;
  }

  private along(p: Piece, s: number): RailPose {
    const angle = p.angle + s * p.curve, dx = Math.cos(angle), dz = -Math.sin(angle);
    if (!p.curve) return { x: p.x + dx * s, z: p.z + dz * s, dx, dz };
    return { x: p.x + (Math.sin(angle) - Math.sin(p.angle)) / p.curve,
      z: p.z + (Math.cos(angle) - Math.cos(p.angle)) / p.curve, dx, dz };
  }

  /** Position and unit heading at a distance. Beyond either end the line continues straight. */
  at(s: number): RailPose {
    let piece = this.pieces[0];
    for (const p of this.pieces) if (s >= p.from) piece = p;
    return this.along(piece, s - piece.from);
  }

  /** A point beside the line: `side` metres to the left of travel. */
  beside(s: number, side: number): [x: number, z: number] {
    const { x, z, dx, dz } = this.at(s);
    return [x + dz * side, z - dx * side];
  }

  /** Distance along the line of the point nearest to (x, z). */
  nearest(x: number, z: number) {
    let best = 0, range = Infinity;
    // Project once per straight / circular arc. The terrain and groves query
    // this for every sample, independently of the length of the line.
    for (const p of this.pieces) {
      const dx = x - p.x, dz = z - p.z, cos = Math.cos(p.angle), sin = Math.sin(p.angle);
      const along = dx * cos - dz * sin, across = dx * sin + dz * cos;
      let s = along;
      if (p.curve) {
        const angle = Math.atan2(along * p.curve, 1 + across * p.curve);
        s = angle / p.curve;
        if (s < 0) s += 2 * Math.PI / Math.abs(p.curve);
        if (s > p.length) {
          const end = this.along(p, p.length);
          s = (end.x-x)**2 + (end.z-z)**2 < dx*dx + dz*dz ? p.length : 0;
        }
      } else s = Math.max(0, Math.min(p.length, along));
      const point = this.along(p, s), d = (point.x-x)**2 + (point.z-z)**2;
      if (d < range) { range = d; best = p.from + s; }
    }
    return best;
  }
}
