import type { CompanionTrail } from "./companion-trail";
import type { PikLearning } from "./pik-learning";

type Point = { x: number; z: number };

// Standing positions are on pik.navbin. Look targets are the actual props.
export const outings = [
  { room: "каюті", goal: { x: -5, z: 1.85 }, look: { x: -6.34, z: 2.41 }, cue: "album", task: "розглядаю фото" },
  { room: "оранжереї", goal: { x: 4.45, z: 2.25 }, look: { x: 4.8, z: .92 }, cue: "leaf", task: "оглядаю листя" },
  { room: "оранжереї", goal: { x: 4.45, z: 2.95 }, look: { x: 4.8, z: 4.28 }, cue: "sprout", task: "рахую паростки" },
  { room: "радіорубці", goal: { x: -4.6, z: 7.8 }, look: { x: -5.59, z: 7.8 }, cue: "monitor", task: "звіряю показники" },
  { room: "радіорубці", goal: { x: -4.1, z: 9.42 }, look: { x: -5.84, z: 8.92 }, cue: "tune", task: "слухаю радіо" },
  { room: "кафе", goal: { x: 4.6, z: 8.4 }, look: { x: 4, z: 6.69 }, cue: "cups", task: "розглядаю чашки" },
  { room: "містку", goal: { x: 4.9, z: -46.5 }, look: { x: 5.4, z: -47.64 }, cue: "panel", task: "оглядаю пульт" },
  { room: "містку", goal: { x: -4.9, z: -46.5 }, look: { x: -5.4, z: -47.64 }, cue: "panel", task: "оглядаю пульт" },
] as const;
export type Outing = typeof outings[number];

export function roomAt({ x, z }: Point) {
  if (z < -41) return "містку";
  if (Math.abs(x) < 2.35 || z < 0 || z > 10.4) return;
  return z < 5.2 ? x < 0 ? "каюті" : "оранжереї" : x < 0 ? "радіорубці" : "кафе";
}

// A stationary pilot isn't part of the baked mesh. Reject a route that
// would pass through them, including on the first leg out of follow mode.
function clearsPilot(from: Point, route: Point[], pilot: Point) {
  if (!route.length) return false;
  for (const to of route) {
    const dx = to.x - from.x, dz = to.z - from.z;
    const t = Math.max(0, Math.min(1, ((pilot.x-from.x)*dx + (pilot.z-from.z)*dz) / (dx*dx+dz*dz || 1)));
    if (Math.hypot(from.x + t*dx - pilot.x, from.z + t*dz - pilot.z) < .83) return false;
    from = to;
  }
  return true;
}

export class PikLife {
  outing?: Outing;
  private last?: Outing;
  private until = 0;
  private next = 0;
  private observing = false;

  update(now: number, pilot: Point, path: CompanionTrail, closed: boolean, available: boolean,
    idle: number, profile?: PikLearning) {
    if (this.outing) {
      if (!available || !path.plan || path.blocked || now >= this.until) {
        this.outing = undefined;
        this.next = now + 30;
      } else if (path.arrived && !this.observing) {
        this.observing = true;
        this.until = now + 6;
      }
      return;
    }
    if (!available || !path.plan || now < this.next || idle < (profile?.habits.pause ?? 12)) return;
    this.next = now + 5;
    const room = roomAt(pilot);
    if (!room) return;
    const candidates = outings.filter(o => o.room === room && Math.hypot(o.goal.x-pilot.x, o.goal.z-pilot.z) < 3.3);
    if (profile?.habits.social) candidates.reverse();
    candidates.sort((a,b) => Number(a === this.last) - Number(b === this.last));
    for (const outing of candidates) {
      if (!clearsPilot(path, path.plan(path, outing.goal, closed, true), pilot)) continue;
      this.outing = this.last = outing;
      this.observing = false;
      this.until = now + 9;
      break;
    }
  }
}
