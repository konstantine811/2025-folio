import { create } from "zustand";
import type { PikCue } from "./pik-dialogue";
import { paLines, routine, type PaLine } from "./ship-announcements";

// Extra things the pilot can use besides the route (expedition.ts).
export type Extra = "terminal" | "breaker" | "radio" | "window";
export type Lights = "on" | "off" | "flicker";

type ShipLife = {
  alarm: boolean;
  lights: Lights;
  caught: number;
  /** Looking out of the bow window: the camera belongs to the window shot. */
  viewing: boolean;
  /** The bridge terminal's command line is open. */
  console: boolean;
  /** The pilot typed a component at the portal desk; the visitor runs its last call. */
  launch?: { command: string; file: string; held: boolean; typed: () => string; run: () => void; cancel: () => void };
  station: number;
  extra?: Extra;
  remark?: { cue: PikCue; at: number };
  toast?: { text: string; at: number };
  announcement?: { line: PaLine; text: string; at: number };
};

export const useShipLife = create<ShipLife>(() => ({
  alarm: false, lights: "on", caught: 0, viewing: false, console: false, station: 0,
}));

// Per-frame values shared by the deck shaders, lamps and sounds. Not React state.
export const shipPulse = {
  /** 0 – 1, multiplies the baked deck light. */
  power: 1,
  /** 0 – 1, how red the alarm beacons paint the deck this frame. */
  red: 0,
  /** Set while the pilot is in the play mode, in deck space. */
  pilot: undefined as { x: number; y: number; z: number } | undefined,
  /** The breaker panel, measured from the hall wall when the deck loads. */
  breaker: undefined as { x: number; y: number; z: number; nx: number } | undefined,
  /** PIK dances until this clock time (seconds, performance.now based). */
  danceUntil: 0,
  nextAnnouncement: 0,
  routine: 0,
};

const now = () => performance.now() / 1000;

export function remark(cue: PikCue) {
  useShipLife.setState({ remark: { cue, at: now() } });
}

export function toast(text: string) {
  useShipLife.setState({ toast: { text, at: now() } });
}

export function announce(line?: PaLine) {
  const next = line ?? routine[shipPulse.routine++ % routine.length];
  useShipLife.setState({ announcement: { line: next, text: paLines[next], at: now() } });
}

export function raiseAlarm() {
  if (useShipLife.getState().alarm) return false;
  useShipLife.setState({ alarm: true, lights: "flicker" });
  announce("alarm");
  remark("alarm");
  return true;
}

export function resetPower() {
  const { alarm, lights } = useShipLife.getState();
  if (!alarm && lights === "on") return false;
  useShipLife.setState({ alarm: false, lights: "on" });
  if (alarm) {
    announce("restored");
    remark("restored");
  }
  return true;
}

export function resetShipLife() {
  shipPulse.power = 1;
  shipPulse.red = 0;
  shipPulse.danceUntil = 0;
  useShipLife.setState({
    alarm: false, lights: "on", viewing: false, console: false, extra: undefined, launch: undefined,
    remark: undefined, toast: undefined, announcement: undefined,
  });
}
