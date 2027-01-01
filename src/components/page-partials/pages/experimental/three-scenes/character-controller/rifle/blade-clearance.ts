import { MathUtils, type Vector3Like } from "three";
import { livingTargets } from "./rifle-targets";
import type { Blade } from "./weapons";

/** Metres from the middle of the body at which a lowered blade would touch somebody, and at which it starts to rise. */
const REACH: Record<Blade, { full: number; from: number }> = { sword: { full: 1.6, from: 2.2 }, dual: { full: 1.25, from: 1.75 } };
/** A wall has no thickness of its own. */
const WALL = .3;
/** Radians off the way the body faces. */
const SECTOR = { full: 1.05, to: 1.5 };
/** After a strike the blade stays down among enemies for this many seconds. */
const FIGHT = 3;
const { smoothstep, damp } = MathUtils;

/** A drawn blade is no part of the capsule: walking with it lowered would put it through people and
 * walls. Close to them the hands take it up to the shoulder. */
export class BladeClearance {
  /** Share of the raised hold. */
  tuck = 0;
  private quiet = FIGHT;

  update(dt: number, blade: Blade, at: Vector3Like, facing: Vector3Like, busy: boolean, wall: (metres: number) => number | undefined) {
    this.quiet = busy ? 0 : this.quiet + dt;
    let want = 0;
    if (!busy) {
      const { full, from } = REACH[blade], heading = Math.atan2(facing.x, facing.z);
      for (const [, { aim }] of livingTargets()) {
        if (!aim?.alive() || (!aim.bystander && this.quiet < FIGHT)) continue;
        const { feet } = aim, x = feet.x - at.x, z = feet.z - at.z, away = Math.hypot(x, z);
        if (away > from || Math.abs(feet.y - at.y) > 1.2 || aim.proneTorso?.()) continue;
        const turn = Math.atan2(x, z) - heading, off = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
        want = Math.max(want, (1 - smoothstep(away, full, from)) * (1 - smoothstep(off, SECTOR.full, SECTOR.to)));
      }
      const gap = want < 1 ? wall(from - WALL) : undefined;
      if (gap !== undefined) want = Math.max(want, 1 - smoothstep(gap + WALL, full, from));
    }
    this.tuck = damp(this.tuck, want, busy ? 24 : want > this.tuck ? 11 : 4, dt);
    if (this.tuck < .002) this.tuck = 0;
    return this.tuck;
  }
}
