import { SEAT } from "../tour/journey";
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

// Only released worlds belong here. The console, route picker and gate
// all use this list, including the numeric channel in the ship terminal.
export const destinations: readonly Destination[] = [
  {
    title: "Арах", path: "/game", cue: "arah",
    image: previews + "obrii-arah.jpg",
    load: () => import("../../../games/arah/init"),
    entryModel: "/3d-models/foundry/foundry.glb",
    importOnArrival: true,
  },
];

export type Expedition = {
  /** Snapshot for this ship. Channel 1 is always the original Arah. */
  routes?: readonly Destination[];
  online: boolean;
  door: "locked" | "approaching" | "opening" | "open";
  portal: "off" | number;
  terminal?: "approach" | "choose" | "leave";
  preview?: number;
};
// Preserve a tuned world by URL when another tab updates the catalogue.
// Removing its channel must not silently redirect the player to a neighbour.
export function tuneRoutes(state: Expedition, extra: Destination[]): Expedition {
  const routes = [...destinations, ...extra];
  const match = (index: number) => routes.findIndex(d => d.path === (state.routes ?? destinations)[index]?.path);
  const current = state.portal === "off" ? -1 : match(state.portal);
  const preview = state.preview === undefined ? undefined : Math.max(0, match(state.preview));
  return { ...state, routes, portal: current < 0 ? "off" : current, preview };
}

export const initialExpedition: Expedition = { online: false, door: "locked", portal: "off" };
export type Area = "bridge" | "chair" | "hall" | "door" | "reader" | "cabins" | "bay" | "console" | "gate";
/** pikNear: PIK is close enough to talk the pilot through an alarm. */
export type Nearby = { area: Area; pikInFocus: boolean; pikNear?: boolean; note?: Keepsake };
export type Target = Area | "pik";

// The pilot faces local +Z. A small angular margin keeps the prompts steady
// while PIK settles at the edge of the pilot's view.
const focusEnter = Math.cos(35 * Math.PI / 180);
const focusExit = Math.cos(42 * Math.PI / 180);
export type DeckPoint = { x: number; z: number };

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
  if (area === "gate" && state.door === "open" && typeof state.portal === "number" && (state.routes ?? destinations)[state.portal]) return "enter";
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
    if (action !== "choose" || !Number.isInteger(choice) || !(state.routes ?? destinations)[choice]) return state;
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
  // Escape during startup keeps the previously selected route.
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
