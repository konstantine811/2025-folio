import { deckHeight, SEAT } from "./journey";
import type { Keepsake } from "./keepsakes";
import type { PikCue } from "./pik-dialogue";

// All interaction distances use the pilot's feet in deck space, never the camera.
export const dock = { x: 2.54, z: -48.39 };
export const pilotRadius = .29;
// The visor's outer corners reach 42 cm from the axis as PIK turns.
export const companionBody = { radius: .43, halfHeight: .62 };
export const hatch = { x: 0, z: .054, half: [1.86, 1.37, .085] as [number, number, number] };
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
    load: () => import("../../cubic-worlds-game/init"),
    entryModel: "/3d-models/characters/constantine_character.glb",
    importOnArrival: true,
  },
  {
    title: "Світ магії", path: "/three-wizard-game", cue: "magic",
    image: previews + "obrii-arches.jpg",
    load: () => import("../../wizard-game/init"),
    entryModel: "/3d-models/wizard-model/Animated Wizard.glb",
  },
  {
    title: "Codeworlds", path: "/three-codeworlds", cue: "code",
    image: previews + "obrii-origin.jpg",
    load: () => import("../../games/codeworlds/init"),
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
export type Nearby = { area: Area; pikInFocus: boolean; note?: Keepsake };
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

export function areaAt(x: number, z: number): Area {
  if (z < -41) return "bridge";
  if (Math.hypot(x, z + SEAT) < 1.65) return "chair";
  if (z < -6) return "hall";
  if (z < .25) return Math.hypot(x - reader.x, z - reader.z) < 1.55 ? "reader" : "door";
  if (z < 12.7) return "cabins";
  if (Math.abs(x) < 1.53 && z >= 18.45 && z < 20.3) return "gate";
  if (Math.hypot(x - 2.66, z - 17.36) < 1.94) return "console";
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

// Follow the path actually cleared by the pilot. A direct pursuit vector cuts
// across the jambs, table corners and the observation chair. Keep short chords
// and a metre of trail between the pilot and the robot.
export class CompanionTrail {
  x = dock.x;
  z = dock.z;
  y = 0;
  yaw = -1.1;
  speed = 0;
  phase = 0;
  private readonly path: { x: number; z: number }[] = [];
  private length = 0;

  park() {
    this.path.length = 0;
    this.length = this.speed = this.phase = 0;
    this.y = deckHeight(this.z, this.x);
  }

  follow(x: number, z: number, delta: number, awake: number, hatchClosed = false) {
    const dt = Math.min(.08, delta);
    // A U-turn can leave metres of old trail between two nearby bodies.
    // Drop that loop instead of driving a kinematic body into the pilot.
    const clearance = Math.hypot(x - this.x, z - this.z) - companionBody.radius - pilotRadius - .12;
    if (clearance <= 0) {
      this.path.length = 0;
      this.length = this.speed = 0;
    }
    // Leave the last two metres clear for the pilot to back off the jamb.
    // Clamp only trail points, never the actual separation or the robot's pose.
    const trailZ = hatchClosed ? Math.min(z, -2) : z;
    const last = this.path[this.path.length - 1] ?? this;
    const gap = Math.hypot(x - last.x, trailZ - last.z);
    if (clearance > 0 && gap > .09) {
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
    const floor = deckHeight(this.z, this.x);
    this.y += (floor - this.y) * (1 - Math.exp(-29 * dt));
    const moving = Math.hypot(this.x - startX, this.z - startZ) > .0005;
    const angle = moving ? Math.atan2(this.x - startX, this.z - startZ) : Math.atan2(x - this.x, z - this.z);
    const diff = angle - this.yaw;
    this.yaw += Math.atan2(Math.sin(diff), Math.cos(diff)) * (1 - Math.exp(-(moving ? 14 : 4) * dt));
  }
}
