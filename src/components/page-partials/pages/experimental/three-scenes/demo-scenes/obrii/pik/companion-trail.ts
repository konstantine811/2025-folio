import { deckHeight, SEAT } from "../tour/journey";
import { companionBody, dock, hatch, pilotRadius, type DeckPoint } from "../ship/expedition";

// PIK's way about the deck: following the pilot's trail, and during an alarm
// leading across the hall into a bridge lane, round the captain's chair.

// Where PIK waits during an alarm: in a side lane past the bulkhead, a pace
// short of that side's bridge terminal, where pressure.reset() is typed.
// Port and starboard mirror each other; alarmPost is the starboard one.
export const alarmPosts = [{ x: -6.1, z: -44.9 }, { x: 6.1, z: -44.9 }] as const;
export const alarmPost = alarmPosts[1];

/** The post on the pilot's side of the ship (stays put near the centre line). */
export function alarmPostFor(pilot: DeckPoint, current?: DeckPoint) {
  if (current && Math.abs(pilot.x) < .8) return current;
  return alarmPosts[pilot.x < 0 ? 0 : 1];
}

const chair = { x: 0, z: -SEAT, clear: 1.25 };

// PIK leads only across the open hall and the two clear side lanes beside the
// bridge that end by the terminals. Elsewhere on the bridge, past the hatch or
// in the cabins it keeps following the pilot's cleared path instead.
const inHall = (p: DeckPoint) => p.z > -40.6 && p.z < -1.2 && Math.abs(p.x) < 5.75;
const inLane = (p: DeckPoint) => p.z <= -40.6 && p.z > -45.6 && Math.abs(p.x) > 4.6 && Math.abs(p.x) < 7;

// Each lane opens off the hall here, inside the bulkhead pillar.
const laneMouth = (side: number) => ({ x: 5.3 * side, z: -40.2 });
const sideOf = (p: DeckPoint) => p.x < 0 ? -1 : 1;
const atMouth = (p: DeckPoint, side: number) =>
  sideOf(p) === side && Math.abs(p.x) > 4.6 && Math.abs(p.x) < 5.75 && p.z < -40.15;
function leads(from: DeckPoint, goal: DeckPoint) {
  const open = (p: DeckPoint) => inHall(p) || inLane(p);
  return open(from) && open(goal);
}

function clearsChair(a: DeckPoint, b: DeckPoint) {
  const dx = b.x - a.x, dz = b.z - a.z, lengthSq = dx * dx + dz * dz;
  const t = lengthSq ? Math.max(0, Math.min(1, ((chair.x - a.x) * dx + (chair.z - a.z) * dz) / lengthSq)) : 0;
  return Math.hypot(a.x + dx * t - chair.x, a.z + dz * t - chair.z) >= chair.clear;
}

// The next point towards the goal: straight, or round the chair by its
// shortest clear side.
export function detour(from: DeckPoint, goal: DeckPoint): DeckPoint {
  // Into or out of a lane only through its mouth, never across the bulkhead.
  const fromLane = inLane(from), goalLane = inLane(goal);
  if (fromLane && (!goalLane || sideOf(from) !== sideOf(goal))) {
    if (!atMouth(from, sideOf(from))) goal = laneMouth(sideOf(from));
  } else if (!fromLane && goalLane && !atMouth(from, sideOf(goal))) goal = laneMouth(sideOf(goal));
  if (clearsChair(from, goal)) return goal;
  const around = [[1.8, 0], [-1.8, 0], [0, 1.8], [0, -1.8], [1.35, 1.35], [-1.35, 1.35], [1.35, -1.35], [-1.35, -1.35]]
    .map(([ox, oz]) => ({ x: chair.x + ox, z: chair.z + oz }))
    .filter(p => clearsChair(from, p) && clearsChair(p, goal))
    .sort((a, b) => Math.hypot(a.x - from.x, a.z - from.z) + Math.hypot(goal.x - a.x, goal.z - a.z)
      - Math.hypot(b.x - from.x, b.z - from.z) - Math.hypot(goal.x - b.x, goal.z - b.z));
  return around[0] ?? goal;
}

// Points of PIK's own trace (12 cm apart): enough to walk back from the far cabins.
const TRACE = 600;
// Leading, PIK stops for a pilot this far behind and goes on once they close in.
const WAIT = 3.6, RESUME = 2.6;

// When the mesh is loading or unavailable, follow the pilot's short trail
// segments and use the original hall detours for alarms.
export class CompanionTrail {
  x = dock.x;
  z = dock.z;
  y = 0;
  yaw = -1.1;
  speed = 0;
  phase = 0;
  /** Seconds left of stepping back out of the pilot's way. */
  yielding = 0;
  /** In an alarm PIK stops following and leads to this spot (an alarm post, by a terminal). */
  goal?: { x: number; z: number };
  /** PIK stands at its goal. */
  arrived = false;
  /** Leading, PIK stopped for a pilot who fell behind. */
  waiting = false;
  plan?: (from: DeckPoint, to: DeckPoint, closed: boolean, leading: boolean) => DeckPoint[];
  private destination?: DeckPoint;
  private nextPlan = 0;
  private leading = false;
  private closed = false;
  blocked = false;
  private path: DeckPoint[] = [];
  get route(): readonly DeckPoint[] { return this.path; }
  private length = 0;
  // Where PIK itself has walked lately: ground it knows is clear, to back out along.
  private readonly trace: { x: number; z: number }[] = [];

  park() {
    this.destination = undefined;
    this.blocked = false;
    this.goal = undefined;
    this.arrived = this.waiting = false;
    this.path.length = this.trace.length = 0;
    this.length = this.speed = this.phase = this.yielding = 0;
    this.y = deckHeight(this.z, this.x);
  }

  private refreshRoute(x: number, z: number, awake: number, hatchClosed: boolean) {
    const to = this.goal ?? { x, z: hatchClosed && this.z < hatch.z ? Math.min(z, -2) : z };
    const changed = !this.destination || this.closed !== hatchClosed || this.leading !== !!this.goal;
    const shift = this.destination ? Math.hypot(to.x - this.destination.x, to.z - this.destination.z) : 0;
    // A new task or door state invalidates the route immediately. For a
    // moving pilot, reuse the remaining corners between queries.
    if (changed || (this.goal && shift > .01) || (awake >= this.nextPlan && (shift > .2 || this.blocked))) {
      this.path = this.plan!(this, to, hatchClosed, !!this.goal);
      this.destination = { x: to.x, z: to.z };
      this.leading = !!this.goal;
      this.closed = hatchClosed;
      this.blocked = !this.path.length;
      this.nextPlan = awake + (this.blocked ? .5 : .15);
      this.length = 0;
      for (let i = 0; i < this.path.length; i++) {
        const point = this.path[i], prev = this.path[i - 1] ?? this;
        this.length += Math.hypot(point.x - prev.x, point.z - prev.z);
      }
    }
  }

  follow(x: number, z: number, delta: number, awake: number, hatchClosed = false, intentX = 0, intentZ = 0) {
    const dt = Math.min(.08, delta);
    const away = Math.hypot(x - this.x, z - this.z);
    // A U-turn can leave metres of old trail between two nearby bodies.
    // Drop that loop instead of driving a kinematic body into the pilot.
    const clearance = away - companionBody.radius - pilotRadius - .12;
    // In a dead end PIK stands in the only way out. A pilot walking into it
    // (pressing, so barely moving) asks it to back off along its own trace.
    const toward = away > 0 ? (intentX * (this.x - x) + intentZ * (this.z - z)) / away : 0;
    if (awake >= .89 && clearance < .32 && toward > .5) this.yielding = .6;
    if (this.yielding > 0) {
      this.yielding = Math.max(0, this.yielding - dt);
      this.path.length = 0;
      this.length = 0;
      this.destination = undefined;
      this.retreat(x, z, dt, away);
      return;
    }
    this.arrived = false;
    if (!this.goal || awake < .89) this.waiting = false;
    if (this.plan && awake >= .89) {
      this.refreshRoute(x, z, awake, hatchClosed);
      if (this.blocked) {
        this.waiting = true;
        return this.hold(x, z, dt);
      }
      if (this.goal) {
        while (this.path.length > 1 && Math.hypot(this.path[0].x - this.x, this.path[0].z - this.z) < .005) {
          this.path.shift();
        }
        return this.lead(x, z, dt, this.goal, this.path[0]);
      }
    } else if (this.goal && awake >= .89) {
      if (leads(this, this.goal)) {
        this.path.length = 0;
        this.length = 0;
        this.lead(x, z, dt, this.goal);
        return;
      }
      // Off the open hall (a cabin, the passage): back out the way PIK came in,
      // ground it knows is clear, until the hall where it can lead straight.
      if (this.trace.length > 1) {
        this.path.length = 0;
        this.length = 0;
        this.backtrack(x, z, dt, this.goal);
        return;
      }
    }
    this.waiting = false;
    if (!this.plan && clearance <= 0) {
      this.path.length = 0;
      this.length = this.speed = 0;
    }
    // Leave the last two metres clear for the pilot to back off the jamb.
    // Clamp only trail points, never the actual separation or the robot's pose.
    const trailZ = hatchClosed ? Math.min(z, -2) : z;
    const last = this.path[this.path.length - 1] ?? this;
    const gap = Math.hypot(x - last.x, trailZ - last.z);
    if (!this.plan && clearance > 0 && gap > .09) {
      this.path.push({ x, z: trailZ });
      this.length += gap;
    }
    const excess = Math.max(0, this.length - 1.16);
    const target = awake < .89 ? 0 : Math.min(5.6, 3.8 * excess);
    this.speed += (target - this.speed) * (1 - Math.exp(-12 * dt));
    let step = Math.min(excess, this.speed * dt, Math.max(0, clearance));
    const startX = this.x, startZ = this.z;
    while (step > 0 && this.path.length) {
      const next = this.path[0];
      const dx = next.x - this.x, dz = next.z - this.z;
      const distance = Math.hypot(dx, dz);
      const move = Math.min(step, distance);
      if (distance > 0) {
        this.x += dx * (move / distance);
        this.z += dz * (move / distance);
        this.phase += move * 2 * Math.PI / (.56 + .054 * Math.min(4.4, this.speed));
        this.length -= move;
        step -= move;
      }
      if (move >= distance) this.path.shift();
    }
    const end = this.trace[this.trace.length - 1];
    if (!end || Math.hypot(this.x - end.x, this.z - end.z) > .12) {
      this.trace.push({ x: this.x, z: this.z });
      if (this.trace.length > TRACE) this.trace.shift();
    }
    this.settle(x, z, dt, startX, startZ);
  }

  // Leading is pointless if the pilot is left behind: stop and face them until
  // they close in. A pilot already nearer the goal than PIK is not waited for.
  private waitFor(x: number, z: number, goal: { x: number; z: number }) {
    const away = Math.hypot(x - this.x, z - this.z);
    const behind = Math.hypot(goal.x - x, goal.z - z) > Math.hypot(goal.x - this.x, goal.z - this.z);
    this.waiting = behind && away > (this.waiting ? RESUME : WAIT);
    return this.waiting;
  }

  private hold(x: number, z: number, dt: number) {
    this.speed += -this.speed * (1 - Math.exp(-10 * dt));
    this.settle(x, z, dt, this.x, this.z, true);
  }

  private backtrack(x: number, z: number, dt: number, goal: { x: number; z: number }) {
    if (this.waitFor(x, z, goal)) return this.hold(x, z, dt);
    this.speed += (2.4 - this.speed) * (1 - Math.exp(-10 * dt));
    let step = this.speed * dt;
    const startX = this.x, startZ = this.z;
    while (step > 0 && this.trace.length) {
      const back = this.trace[this.trace.length - 1];
      const dx = back.x - this.x, dz = back.z - this.z;
      const distance = Math.hypot(dx, dz);
      const move = Math.min(step, distance);
      if (distance > 0) {
        this.x += dx * (move / distance);
        this.z += dz * (move / distance);
        this.phase += move * 2 * Math.PI / (.56 + .054 * Math.min(4.4, this.speed));
      }
      step -= move;
      if (move >= distance) this.trace.pop();
    }
    this.settle(x, z, dt, startX, startZ);
  }

  // Walk to the goal round the observation chair, then wait there facing the pilot.
  private lead(x: number, z: number, dt: number, goal: DeckPoint, next = detour(this, goal)) {
    if (Math.hypot(goal.x - this.x, goal.z - this.z) >= .06 && this.waitFor(x, z, goal)) return this.hold(x, z, dt);
    const dx = next.x - this.x, dz = next.z - this.z;
    const distance = Math.hypot(dx, dz), left = Math.hypot(goal.x - this.x, goal.z - this.z);
    this.speed += (Math.min(3.4, 2.6 * left) - this.speed) * (1 - Math.exp(-10 * dt));
    const move = Math.min(distance, this.speed * dt);
    const startX = this.x, startZ = this.z;
    if (distance > 0) {
      this.x += dx * (move / distance);
      this.z += dz * (move / distance);
      this.phase += move * 2 * Math.PI / (.56 + .054 * Math.min(4.4, this.speed));
    }
    this.arrived = left < .06;
    if (this.arrived) this.speed = 0;
    const end = this.trace[this.trace.length - 1];
    if (!end || Math.hypot(this.x - end.x, this.z - end.z) > .12) {
      this.trace.push({ x: this.x, z: this.z });
      if (this.trace.length > TRACE) this.trace.shift();
    }
    this.settle(x, z, dt, startX, startZ, this.arrived);
  }

  private retreat(x: number, z: number, dt: number, away: number) {
    this.speed += (2.6 - this.speed) * (1 - Math.exp(-12 * dt));
    let step = this.speed * dt;
    const startX = this.x, startZ = this.z;
    while (step > 0 && this.trace.length) {
      const back = this.trace[this.trace.length - 1];
      const dx = back.x - this.x, dz = back.z - this.z;
      const distance = Math.hypot(dx, dz);
      // Skip trace points that would lead back towards the pilot.
      if (distance < .02 || Math.hypot(x - back.x, z - back.z) < away - .05 && distance > .2) {
        this.trace.pop();
        continue;
      }
      const move = Math.min(step, distance);
      this.x += dx * (move / distance);
      this.z += dz * (move / distance);
      this.phase += move * 2 * Math.PI / (.56 + .054 * Math.min(4.4, this.speed));
      step -= move;
      away = Math.hypot(x - this.x, z - this.z);
      if (move >= distance) this.trace.pop();
    }
    if (step > 0) this.speed = 0;
    this.settle(x, z, dt, startX, startZ, true);
  }

  private settle(x: number, z: number, dt: number, startX: number, startZ: number, facePilot = false) {
    const floor = deckHeight(this.z, this.x);
    this.y += (floor - this.y) * (1 - Math.exp(-29 * dt));
    const moving = Math.hypot(this.x - startX, this.z - startZ) > .0005;
    const angle = moving && !facePilot ? Math.atan2(this.x - startX, this.z - startZ) : Math.atan2(x - this.x, z - this.z);
    const diff = angle - this.yaw;
    this.yaw += Math.atan2(Math.sin(diff), Math.cos(diff)) * (1 - Math.exp(-(moving ? 14 : 4) * dt));
  }
}
