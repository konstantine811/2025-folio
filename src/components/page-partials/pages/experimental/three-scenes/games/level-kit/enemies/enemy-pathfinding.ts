import { Vector3 } from "three";
import { WALKABLE_NORMAL_Y } from "../../../character-controller/physics/ray-cast";
import type { GroundQuery } from "../../../character-controller/character-animation/foot-ik-core";

export const CELL = 0.72;
const DIAGONAL = CELL * Math.SQRT2;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;
// Props can be moved between Play sessions, rarely during one. Probe a
// column again after this long, or at once when a planned leap fails.
const FRESH_MS = 15000;
const MAX_NODES = 40000;
// Leaps are probed only where walking stops: at a rim or the foot of a wall.
const LEAP_CELLS = 4;
const PROBE_UP = 3.6, PROBE_DOWN = 8;
const LEAP_COST = 1.6;
const CROWD_COST = 2.5, CROWD_RADIUS = 1.25;
const SMOOTH_STEPS = 220;
// New physics probes a search may make, in swept steps (~3 µs each), and
// how many all searches together may make in one frame. Cached columns are
// free, so a search cut short finishes quickly when run again.
// A search always gets a few, so it keeps making progress in a busy frame.
const SEARCH_PROBES = 1500, FRAME_PROBES = 2500, MIN_PROBES = 300;
const LANDING_PROBES = 15, LEAP_PROBES = 40;

/** A route point. `leap` marks a landing reached by a jump from the point
 * before it, never by walking. */
export class Waypoint extends Vector3 {
  constructor(p: Vector3, public leap = false) {
    super(p.x, p.y, p.z);
  }
}

export type PathOptions = {
  /** The actor itself, excluded from the crowd. */
  self?: object;
  /** Highest rise and deepest drop a leap may cover. Zero walks only. */
  climb?: number;
  drop?: number;
  /** Exact flight test of a leap, cached per link. */
  canLeap?: (from: Vector3, to: Vector3) => boolean;
  /** Most nodes expanded by one search. */
  budget?: number;
};

type Step = (p: Vector3, dx: number, dz: number, out: Vector3, margin?: boolean) => boolean;
type Landing = { to: Node; ok?: boolean };
type Node = {
  x: number; z: number; p: Vector3; stamp: number;
  walk: (Node | null | undefined)[];
  landings: (Landing[] | undefined)[];
};
type Entry = { node: Node | null; p: Vector3; g: number; h: number; f: number; prev?: Entry; leap: boolean };

class Heap {
  private readonly items: Entry[] = [];
  get size() { return this.items.length; }
  push(entry: Entry) {
    const a = this.items;
    let i = a.push(entry) - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (a[parent].f <= entry.f) break;
      a[i] = a[parent];
      i = parent;
    }
    a[i] = entry;
  }
  pop() {
    const a = this.items, top = a[0], last = a.pop()!;
    if (a.length) {
      let i = 0;
      for (;;) {
        let child = 2 * i + 1;
        if (child >= a.length) break;
        if (child + 1 < a.length && a[child + 1].f < a[child].f) child++;
        if (a[child].f >= last.f) break;
        a[i] = a[child];
        i = child;
      }
      a[i] = last;
    }
    return top;
  }
}

const flat = (a: Vector3, b: Vector3) => Math.hypot(a.x - b.x, a.z - b.z);

/** A world-aligned walking grid with several floors per column, built
 * lazily from the same swept steps the actors move with, and shared by all
 * of them for the session. Hunters may also leap between floors. */
export class NavGraph {
  private columns = new Map<number, Node[]>();
  private count = 0;
  private frame = -Infinity;
  private spent = 0;
  private readonly tmp = new Vector3();
  private readonly at = new Vector3();

  constructor(
    private readonly step: Step,
    private readonly ground: GroundQuery,
    private readonly radius: number,
    private readonly crowd: () => Iterable<Iterable<{ position: Vector3 }>>,
  ) {}

  private node(x: number, z: number, y: number, now: number) {
    const key = (x + 32768) * 65536 + (z + 32768);
    let column = this.columns.get(key);
    if (column) for (const n of column) if (Math.abs(n.p.y - y) < 0.15) return n;
    if (!column) this.columns.set(key, column = []);
    const n: Node = { x, z, p: new Vector3(x * CELL, y, z * CELL), stamp: now, walk: [], landings: [] };
    column.push(n);
    this.count++;
    return n;
  }

  private refresh(n: Node, now: number) {
    if (now - n.stamp < FRESH_MS) return;
    n.stamp = now;
    n.walk = [];
    n.landings = [];
  }

  private walkEdge(n: Node, i: number, now: number) {
    const [dx, dz] = DIRS[i];
    return this.step(n.p, dx * CELL, dz * CELL, this.tmp, true) ? this.node(n.x + dx, n.z + dz, this.tmp.y, now) : null;
  }

  private standing(x: number, z: number, y: number) {
    const r = this.radius;
    for (const [ox, oz] of [[r, 0], [-r, 0], [0, r], [0, -r]]) {
      const hit = this.ground(x + ox, z + oz, y + 0.25, 0.5);
      if (!hit || hit.ny < WALKABLE_NORMAL_Y) return false;
    }
    return true;
  }

  /** Floors a body can stand on beyond a rim or on top of a wall, nearest
   * first. One probe from above the climb limit, one from the rim down. */
  private probeLandings(n: Node, i: number, now: number) {
    const [dx, dz] = DIRS[i];
    const found: Landing[] = [];
    // Keep a spare a cell further out in case the nearest arc is blocked.
    let up = 0, down = 0;
    for (let k = 1; k <= LEAP_CELLS && (up < 2 || down < 2); k++) {
      const x = (n.x + dx * k) * CELL, z = (n.z + dz * k) * CELL;
      for (const [fromY, length] of [[n.p.y + PROBE_UP, PROBE_UP - 0.5], [n.p.y + 0.4, PROBE_DOWN + 0.4]]) {
        const hit = this.ground(x, z, fromY, length);
        if (!hit || hit.ny < WALKABLE_NORMAL_Y) continue;
        const rise = hit.y - n.p.y;
        if (Math.abs(rise) < 0.5 || (rise > 0 ? up : down) >= 2 || !this.standing(x, z, hit.y)) continue;
        if (rise > 0) up++;
        else down++;
        found.push({ to: this.node(n.x + dx * k, n.z + dz * k, hit.y, now) });
      }
    }
    return n.landings[i] = found;
  }

  /** Forget a link that failed in use, so the next search avoids it. */
  forgetLeap(from: Vector3, to: Vector3) {
    for (const column of this.columns.values()) for (const n of column) {
      if (n.p.distanceToSquared(from) > CELL * CELL) continue;
      for (const list of n.landings) for (const l of list ?? []) {
        if (l.to.p.distanceToSquared(to) < 0.05) l.ok = false;
      }
    }
  }

  /** Walk a straight line in short swept steps, as an actor would. */
  private walkable(a: Vector3, b: Vector3, budget: { steps: number }, margin: boolean) {
    const n = Math.ceil(flat(a, b) / 0.5);
    const at = this.at.copy(a);
    for (let k = 1; k <= n; k++) {
      if (--budget.steps < 0) return false;
      const t = k / n;
      if (!this.step(at, a.x + (b.x - a.x) * t - at.x, a.z + (b.z - a.z) * t - at.z, this.tmp, margin)) return false;
      at.copy(this.tmp);
    }
    return Math.abs(at.y - b.y) < 0.3;
  }

  /** Weighted A* from the actor's position. Without a full path, return
   * one to the explored point closest to the goal. The route is reversed,
   * so waypoints can be popped in place. */
  plan(start: Vector3, goal: Vector3, options: PathOptions = {}) {
    const now = performance.now();
    if (this.count > MAX_NODES) {
      this.columns = new Map();
      this.count = 0;
    }
    const { climb = 0, drop = 0, canLeap, budget = 600 } = options;
    if (now - this.frame > 12) {
      this.frame = now;
      this.spent = 0;
    }
    const allowed = Math.max(MIN_PROBES, Math.min(SEARCH_PROBES, FRAME_PROBES - this.spent));
    let probes = allowed;
    let incomplete = false;
    const leaps = !!canLeap && (climb > 0 || drop > 0);
    // A goal can be the player's capsule centre or a point on the floor.
    const floor = this.ground(goal.x, goal.z, goal.y + 0.3, 3.5);
    const goalY = floor && floor.ny >= WALKABLE_NORMAL_Y ? floor.y : goal.y;
    const h = (p: Vector3) => flat(p, goal) + 0.6 * Math.abs(p.y - goalY);
    const near = (p: Vector3) => flat(p, goal) < CELL && Math.abs(p.y - goalY) < 0.7;
    if (near(start)) return { route: [] as Waypoint[], reached: true, incomplete };

    // Space around other actors costs extra, so a pack spreads out and
    // walks around one standing in a doorway when there is another way.
    const others: Vector3[] = [];
    for (const group of this.crowd()) for (const other of group) {
      if (other !== options.self && other.position.distanceToSquared(start) < 900) others.push(other.position);
    }
    const crowded = (p: Vector3) => {
      for (const q of others) {
        if (Math.abs(q.y - p.y) < 1.5 && (q.x - p.x) ** 2 + (q.z - p.z) ** 2 < CROWD_RADIUS ** 2) return CROWD_COST;
      }
      return 0;
    };
    // A shortcut must not cut back through someone the search walked around.
    const passes = (a: Vector3, b: Vector3) => {
      const dx = b.x - a.x, dz = b.z - a.z, lengthSq = dx * dx + dz * dz || 1;
      for (const q of others) {
        if (Math.abs(q.y - a.y) > 1.5) continue;
        const t = Math.min(1, Math.max(0, ((q.x - a.x) * dx + (q.z - a.z) * dz) / lengthSq));
        if ((a.x + t * dx - q.x) ** 2 + (a.z + t * dz - q.z) ** 2 < 1) return false;
      }
      return true;
    };

    const open = new Heap();
    const costs = new Map<Node, number>();
    const first: Entry = { node: null, p: start, g: 0, h: h(start), f: 0, leap: false };
    // Without a full path, end at the closest point nobody else stands on.
    let best = first, bestRank = first.h, reached = false;
    const relax = (from: Entry, to: Node, cost: number, leap: boolean) => {
      const g = from.g + cost + crowded(to.p);
      if (g >= (costs.get(to) ?? Infinity) - 1e-9) return;
      costs.set(to, g);
      const rest = h(to.p);
      open.push({ node: to, p: to.p, g, h: rest, f: g + 1.15 * rest, prev: from, leap });
    };
    // Join the grid at the corners of the start cell, or one ring out
    // when the actor stands right against a wall.
    const cx = Math.floor(start.x / CELL), cz = Math.floor(start.z / CELL);
    for (let ring = 0; ring <= 1 && !open.size; ring++) {
      for (let x = cx - ring; x <= cx + 1 + ring; x++) for (let z = cz - ring; z <= cz + 1 + ring; z++) {
        if (ring && x > cx - ring && x < cx + 1 + ring && z > cz - ring && z < cz + 1 + ring) continue;
        if (!this.step(start, x * CELL - start.x, z * CELL - start.z, this.tmp)) continue;
        relax(first, this.node(x, z, this.tmp.y, now), Math.hypot(x * CELL - start.x, z * CELL - start.z), false);
      }
    }

    for (let expanded = 0; open.size && expanded < budget;) {
      if (probes <= 0) {
        incomplete = true;
        break;
      }
      const entry = open.pop();
      const n = entry.node!;
      if (entry.g > costs.get(n)! + 1e-9) continue;
      expanded++;
      const rank = entry.h + 2 * crowded(n.p);
      if (rank < bestRank) {
        best = entry;
        bestRank = rank;
      }
      if (near(n.p)) {
        best = entry;
        reached = true;
        break;
      }
      this.refresh(n, now);
      for (let i = 0; i < 8; i++) {
        let to = n.walk[i];
        if (to === undefined) {
          to = n.walk[i] = this.walkEdge(n, i, now);
          probes--;
        }
        if (to) relax(entry, to, i < 4 ? CELL : DIAGONAL, false);
      }
      if (!leaps) continue;
      for (let i = 0; i < 8; i++) {
        if (n.walk[i]) continue;
        let landings = n.landings[i];
        if (!landings) {
          landings = this.probeLandings(n, i, now);
          probes -= LANDING_PROBES;
        }
        for (const landing of landings) {
          const rise = landing.to.p.y - n.p.y;
          if (rise > climb || -rise > drop) continue;
          if (landing.ok === undefined) {
            landing.ok = canLeap!(n.p, landing.to.p);
            probes -= LEAP_PROBES;
          }
          if (!landing.ok) continue;
          relax(entry, landing.to, flat(n.p, landing.to.p) + LEAP_COST + (rise > 0 ? 0.8 * rise : -0.25 * rise), true);
          break;
        }
      }
    }

    this.spent += allowed - probes;
    const forward: Entry[] = [];
    for (let e: Entry | undefined = best; e?.node; e = e.prev) forward.unshift(e);
    // Pull the string on each walking stretch. Keep every take-off point,
    // the leap starts from exactly there.
    const route: Waypoint[] = [];
    const steps = { steps: SMOOTH_STEPS };
    let from = start;
    for (let i = 0; i < forward.length;) {
      if (forward[i].leap) {
        route.push(new Waypoint(forward[i].p, true));
        from = forward[i++].p;
        continue;
      }
      let end = i;
      while (end + 1 < forward.length && !forward[end + 1].leap) end++;
      let j = end;
      while (j > i && !(steps.steps > 0 && passes(from, forward[j].p) &&
        this.walkable(from, forward[j].p, steps, from !== start))) j--;
      route.push(new Waypoint(forward[j].p));
      from = forward[j].p;
      i = j + 1;
    }
    return { route: route.reverse(), reached, incomplete };
  }

  /** A reachable point for a patrol leg, 2.5–7 m around the centre on the
   * same floor. Return the walking route to it, or null. */
  wander(from: Vector3, center: Vector3, seed: number, out: Vector3, options: PathOptions = {}) {
    for (let i = 0; i < 5; i++) {
      const angle = 2 * Math.PI * (seed + i * 0.382);
      const r = 2.5 + 4.5 * ((seed * 13.7 + i * 0.61) % 1);
      const x = center.x + r * Math.sin(angle), z = center.z + r * Math.cos(angle);
      const hit = this.ground(x, z, center.y + 1.2, 2.4);
      if (!hit || hit.ny < WALKABLE_NORMAL_Y || Math.abs(hit.y - center.y) > 0.9) continue;
      out.set(x, hit.y, z);
      const { route, reached, incomplete } = this.plan(from, out, { self: options.self, budget: 160 });
      if (reached) return route;
      if (incomplete) return null;
    }
    return null;
  }
}
