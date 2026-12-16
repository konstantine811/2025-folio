import { deckHeight, SEAT } from "../tour/journey";
import type { Keepsake } from "../tour/keepsakes";
import type { PikCue } from "../pik/pik-dialogue";

// All interaction distances use the pilot's feet in deck space, never the camera.
export const dock = { x: 2.54, z: -48.39 };
export const pilotRadius = .29;
// The visor's outer corners reach 42 cm from the axis as PIK turns.
export const companionBody = { radius: .43, halfHeight: .62 };
export const hatch = { x: 0, z: .054, half: [1.86, 1.37, .085] as [number, number, number] };
export const portalDesk = { x: 2.66, z: 17.36 };
export const reader = { x: -1.99, y: 1.39, z: -.45, half: [.226, .35, .13] as [number, number, number] };
const previews = "/images/sci-fi-portals/";
export type Destination = {
  title: string;
  path: string;
  image: string;
  cue?: PikCue;
  load: () => Promise<unknown>;
  entryModel?: string;
  /** For modules that start decoding many assets as soon as they execute. */
  importOnArrival?: boolean;
};

// Temporary stops. Import the same modules as the router and use the same
// useGLTF cache keys as the arriving scene. Browsing never calls load().
export const destinations: readonly Destination[] = [
  {
    title: "Кубічний світ", path: "/three-cubic-worlds-game", cue: "cubes",
    image: previews + "obrii-robot.jpg",
    load: () => import("../../../cubic-worlds-game/init"),
    entryModel: "/3d-models/characters/constantine_character.glb",
    importOnArrival: true,
  },
  {
    title: "Світ магії", path: "/three-wizard-game", cue: "magic",
    image: previews + "obrii-arches.jpg",
    load: () => import("../../../wizard-game/init"),
    entryModel: "/3d-models/wizard-model/Animated Wizard.glb",
  },
  {
    title: "Codeworlds", path: "/three-codeworlds", cue: "code",
    image: previews + "obrii-origin.jpg",
    load: () => import("../../../games/codeworlds/init"),
    entryModel: "/3d-models/codeworlds/walk_man.glb",
  },
];

export type Expedition = {
  online: boolean;
  door: "locked" | "approaching" | "opening" | "open";
  portal: "off" | number;
  terminal?: "approach" | "choose" | "leave";
  preview?: number;
};
export const initialExpedition: Expedition = { online: false, door: "locked", portal: "off" };
export type Area = "bridge" | "chair" | "hall" | "door" | "reader" | "cabins" | "bay" | "console" | "gate";
/** pikNear: PIK is close enough to talk the pilot through an alarm. */
export type Nearby = { area: Area; pikInFocus: boolean; pikNear?: boolean; note?: Keepsake };
export type Target = Area | "pik";

// The pilot faces local +Z. A small angular margin keeps the prompts steady
// while PIK settles at the edge of the pilot's view.
const focusEnter = Math.cos(35 * Math.PI / 180);
const focusExit = Math.cos(42 * Math.PI / 180);
type DeckPoint = { x: number; z: number };

export function canTargetPik(player: DeckPoint, yaw: number, pik: DeckPoint, focused = false) {
  const dx = pik.x - player.x, dz = pik.z - player.z;
  const distanceSq = dx * dx + dz * dz;
  if (distanceSq >= 1.78 * 1.78) return false;
  const forward = dx * Math.sin(yaw) + dz * Math.cos(yaw);
  return forward > Math.sqrt(distanceSq) * (focused ? focusExit : focusEnter);
}

// Within this reach (m) PIK talks; it stops past PIK_FAR so the bubble does not flicker.
const PIK_NEAR = 4.5, PIK_FAR = 5.5;
export function isPikNear(player: DeckPoint, pik: DeckPoint, near = false) {
  return Math.hypot(pik.x - player.x, pik.z - player.z) < (near ? PIK_FAR : PIK_NEAR);
}

export function areaAt(x: number, z: number): Area {
  if (z < -41) return "bridge";
  if (Math.hypot(x, z + SEAT) < 1.65) return "chair";
  if (z < -6) return "hall";
  if (z < .25) return Math.hypot(x - reader.x, z - reader.z) < 1.55 ? "reader" : "door";
  if (z < 12.7) return "cabins";
  if (Math.abs(x) < 1.53 && z >= 18.45 && z < 20.3) return "gate";
  if (Math.hypot(x - portalDesk.x, z - portalDesk.z) < 1.94) return "console";
  return "bay";
}

export function actionAt(state: Expedition, area: Target) {
  if (state.terminal) return state.terminal === "choose" && area === "console" ? "choose" : undefined;
  if (state.door === "approaching") return;
  if (area === "pik") return state.online ? "sleep" : "wake";
  if (area === "chair") return "portfolio";
  if (area === "reader" && state.door === "locked") return "unlock";
  if (area === "console" && state.door === "open") {
    if (state.portal === "off") return "power";
    return "retune";
  }
  if (area === "gate" && state.door === "open" && typeof state.portal === "number" && destinations[state.portal]) return "enter";
}

// The lower treads offer E. The last tread, inside the mouth of the
// ring, commits automatically. Passing the console or skirting the ring does not.
export function atPortal(state: Expedition, x: number, z: number) {
  return Math.abs(x) < 1.32 && z >= 19.15 && z < 20.22 && actionAt(state, "gate") === "enter";
}

// The chair, reader and portal keep E even when PIK follows into their reach.
export function targetsAt(state: Expedition, { area, pikInFocus }: Nearby) {
  const targets: Target[] = [];
  if (actionAt(state, area)) targets.push(area);
  if (pikInFocus && actionAt(state, "pik")) targets.push("pik");
  return targets;
}

export function interact(state: Expedition, area: Target, choice?: number): Expedition {
  const action = actionAt(state, area);
  if (choice !== undefined) {
    if (action !== "choose" || !Number.isInteger(choice) || !destinations[choice]) return state;
    return { ...state, portal: choice, terminal: "leave", preview: undefined };
  }
  switch (action) {
    case "wake": return { ...state, online: true };
    case "sleep": return { ...state, online: false };
    case "unlock": return { ...state, door: "approaching" };
    case "power":
    case "retune": return { ...state, terminal: "approach" };
    default: return state;
  }
}

// The committed route survives preview, cancellation and a blocked walk.
export function consoleEvent(state: Expedition, event: "ready" | "cancel" | "done"): Expedition {
  if (event === "ready" && state.terminal === "approach") {
    return { ...state, terminal: "choose", preview: state.portal === "off" ? 0 : state.portal };
  }
  if (event === "cancel" && state.terminal === "choose") {
    return { ...state, terminal: "leave", preview: undefined };
  }
  // Closing the terminal while the pilot types: step back, the portal stays as it was.
  if (event === "cancel" && state.terminal === "approach") {
    return { ...state, terminal: "leave" };
  }
  if (event === "done" && (state.terminal === "approach" || state.terminal === "leave")) {
    return { ...state, terminal: undefined };
  }
  return state;
}

// Only the pilot's finger can start the motor. A blocked approach is retryable.
export function finishReader(state: Expedition, touched: boolean): Expedition {
  return state.door === "approaching" ? { ...state, door: touched ? "opening" : "locked" } : state;
}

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
