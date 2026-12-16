import { PikLife } from "./pik-life";
import type { PikLearning } from "./pik-learning";
import { ActionMemory, chooseAction } from "../../../game-ai/utility";
import { gestureSeconds, tickPik, type PikAction as Action, type PikStep } from "./pik-behavior";
import { areaAt, reader, portalDesk, type Expedition } from "../ship/expedition";
import type { CompanionTrail } from "./companion-trail";

type Point = { x: number; z: number };
const targets = { reader, portal: portalDesk };


/** Decide what to do. CompanionTrail remains responsible for every physical step. */
export class PikBrain {
  readonly life = new PikLife();
  private readonly memory = new ActionMemory<Action>();
  private readonly anchor = { x: 0, z: 0 };
  private since = 0;
  private place?: ReturnType<typeof areaAt>;
  private nextThink = 0;
  readonly scores = { explore: 0, follow: 1, alarm: 0, reader: 0, portal: 0 };
  action: Action = "follow";
  step: PikStep = "follow";
  delay = 4;
  idle = 0;
  cooldown = 0;

  get target() {
    if (this.step === "inspect") return this.life.outing?.look;
    if (this.step !== "turn" && this.step !== "point" && this.step !== "lower") return;
    return this.action === "reader" || this.action === "portal" ? targets[this.action] : undefined;
  }

  update(now: number, pilot: Point, path: CompanionTrail, state: Expedition, alarm: boolean, busy: boolean,
    dt: number, intent: Point, learning?: PikLearning) {
    learning?.observe(state);
    this.decide(now, pilot, path, state, alarm, busy, learning);
    tickPik({
      brain: this, destination: this.life.outing?.goal, path, pilot, intent, now, dt, hatchClosed: state.door !== "open",
      elapsed: this.memory.elapsed(this.action, now),
    });
    if (this.step === "point" && (this.action === "reader" || this.action === "portal")) {
      learning?.pointed(this.action);
    }
  }

  private decide(now: number, pilot: Point, path: CompanionTrail, state: Expedition, alarm: boolean, busy: boolean, learning?: PikLearning) {
    // Alarm changes and interrupted gestures must take effect immediately.
    if (now < this.nextThink && alarm === (this.action === "alarm") && (this.action === "follow" || this.action === "alarm")) return;
    this.nextThink = now + .1;
    const area = areaAt(pilot.x, pilot.z);
    const near = Math.hypot(path.x - pilot.x, path.z - pilot.z) < 4;
    const free = !alarm && !busy && !state.terminal && near && path.yielding <= 0;
    const moved = Math.hypot(pilot.x - this.anchor.x, pilot.z - this.anchor.z) > .25;
    const available = free && (this.action === "explore" || path.speed < .25);
    if (!available || this.place !== area || moved) {
      this.anchor.x = pilot.x;
      this.anchor.z = pilot.z;
      this.since = now;
      this.place = area;
    }
    this.idle = now - this.since;
    const hint = area === "door" && state.door === "locked" ? "reader"
      : (area === "bay" || area === "gate") && state.door === "open" && state.portal === "off" ? "portal"
      : undefined;
    this.life.update(now, pilot, path, state.door !== "open", available && !hint && !moved
      && (area === "cabins" || area === "bridge"), this.idle, learning);
    this.scores.explore = this.life.outing ? 3 : 0;
    this.scores.alarm = alarm ? 100 : 0;
    this.scores.reader = this.scores.portal = this.cooldown = 0;
    this.delay = hint && learning ? learning.delayFor(hint) : 4;
    if (hint) {
      const elapsed = this.memory.elapsed(hint, now);
      this.cooldown = Math.max(0, (learning?.traits.repeat ?? 35) - elapsed);
      if (available && (this.action === hint || this.idle >= this.delay)) {
        if (this.action === hint && this.idle > 0 && elapsed < gestureSeconds) this.scores[hint] = 10;
        else if (!this.cooldown) this.scores[hint] = Math.min(8, this.idle);
      }
    }
    const chosen = chooseAction<Action>(this.scores, this.action);
    if (chosen !== this.action) {
      // The alarm's centre-line hysteresis must never retain a leisure goal.
      if (this.action === "explore") path.goal = undefined;
      this.action = chosen;
      this.memory.start(chosen, now);
    }
  }
}
