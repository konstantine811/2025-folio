import { Vector3 } from "three";
import type { EnemyBrain } from "./enemy-brain";

const distance = (a: Vector3, b: Vector3) => Math.hypot(a.x - b.x, a.z - b.z);
const key = (levelId: string) => `level-kit:enemy-learning:v1:${levelId}`;
const reactions = ["left", "right", "hide", "stay"] as const;
type Reaction = typeof reactions[number];
const REACTION_WINDOW = 0.8;

/** The only information shared across encounters is a small, decaying
 * distribution of observed actions. Locations and timings stay in Play. */
export class EnemyExperience {
  private readonly weights = { left: 0, right: 0, hide: 0, stay: 0, rapid: 0, single: 0 };
  private lastShot = -Infinity;
  private lastResponse = -Infinity;
  private changed = false;

  static load(levelId: string) {
    const model = new EnemyExperience();
    try {
      const data = JSON.parse(localStorage.getItem(key(levelId)) ?? "null");
      if (data) {
        for (const name of Object.keys(model.weights) as (keyof typeof model.weights)[]) {
          const value = data[name];
          if (Number.isFinite(value) && value >= 0 && value <= 10) model.weights[name] = value;
        }
      }
    } catch { /* Storage is optional. Keep learning in memory. */ }
    return model;
  }

  save(levelId: string) {
    if (!this.changed) return;
    try {
      localStorage.setItem(key(levelId), JSON.stringify(this.weights));
      this.changed = false;
    } catch { /* The browser can deny storage or run out of space. */ }
  }

  static forget(levelId: string) {
    try { localStorage.removeItem(key(levelId)); return true; }
    catch { return false; }
  }

  // Each incoming round counts once, regardless of how many guards see it.
  shot(now: number) {
    const w = this.weights;
    w.rapid *= 0.85;
    w.single *= 0.85;
    w[now - this.lastShot < 0.32 ? "rapid" : "single"]++;
    this.lastShot = now;
    this.changed = true;
  }

  response(now: number, reaction: Reaction) {
    // A squad firing together can witness the same dodge several times.
    if (now - this.lastResponse < REACTION_WINDOW) return;
    this.lastResponse = now;
    for (const key of reactions) this.weights[key] *= 0.85;
    this.weights[reaction]++;
    this.changed = true;
  }

  private get responses() {
    const w = this.weights;
    return w.left + w.right + w.hide + w.stay;
  }
  get hasData() { return this.responses + this.weights.rapid + this.weights.single > 0; }
  get bursts() { return this.weights.rapid / (2 + this.weights.rapid + this.weights.single); }
  get hides() { return this.weights.hide / (2 + this.responses); }
  get dodges() { return (this.weights.left + this.weights.right) / (2 + this.responses); }
  get preferredSide() {
    const bias = (this.weights.left - this.weights.right) / (2 + this.responses);
    return Math.abs(bias) > 0.42 ? Math.sign(bias) : 0;
  }
}

/** Personal short-term observations. Only use sightings, never input state
 * or the player's actual position after losing contact. */
export class PlayerHabits {
  private readonly sample = new Vector3();
  private readonly velocity = new Vector3();
  private readonly beforeShot = new Vector3();
  private readonly observer = new Vector3();
  private firedAt = -1;
  private at = -1;
  private weight = 0;
  private rushes = 0;
  private stops = 0;
  private escapes = 0;
  pullingAway = false;

  constructor(readonly experience = new EnemyExperience()) {}

  get rush() { return this.rushes / (2 + this.weight); }
  get stationary() { return this.stops / (2 + this.weight); }
  get fleeing() { return this.escapes / (2 + this.weight); }

  fired(now: number, agent: EnemyBrain) {
    this.firedAt = now;
    this.beforeShot.copy(agent.lastKnown);
    this.observer.copy(agent.position);
  }

  lostSight(now: number, agent: EnemyBrain, obstructed: boolean) {
    // Don't count a guard moving behind a wall as the player taking cover.
    if (this.firedAt >= 0 && now - this.firedAt <= REACTION_WINDOW && obstructed && distance(this.observer, agent.position) < 1.5 &&
      distance(this.beforeShot, agent.lastKnown) > 0.25) {
      this.experience.response(now, "hide");
    }
    this.firedAt = this.at = -1;
    this.pullingAway = false;
  }

  observe(now: number, agent: EnemyBrain) {
    const p = agent.lastKnown, here = agent.position;
    if (this.firedAt >= 0 && now - this.firedAt >= REACTION_WINDOW) {
      this.firedAt = -1;
      const a = this.beforeShot, origin = this.observer;
      // Look at the player's step relative to the original line of fire.
      const side = ((p.x - a.x) * (a.z - origin.z) - (p.z - a.z) * (a.x - origin.x)) /
        Math.max(0.1, distance(a, origin));
      if (distance(p, a) < 8) this.experience.response(now, Math.abs(side) < 0.85 ? "stay" : side > 0 ? "right" : "left");
    }
    const dt = now - this.at;
    if (this.at >= 0 && dt < 0.25) return;
    const moved = distance(p, this.sample);
    if (this.at >= 0 && moved < 14 * dt) {
      // Compare both samples against the same observer so a pursuing guard
      // cannot mistake its own motion for a charge.
      const approach = (distance(here, this.sample) - distance(here, p)) / dt;
      this.weight = 0.9 * this.weight + 1;
      this.rushes = 0.9 * this.rushes + Number(approach > 2);
      this.stops = 0.9 * this.stops + Number(moved < 0.7 * dt);
      this.escapes = 0.9 * this.escapes + Number(approach < -1.6);
      this.pullingAway = approach < -4 && this.fleeing > 0.3;
      this.velocity.subVectors(p, this.sample).setY(0).divideScalar(dt).clampLength(0, 5);
    } else {
      this.pullingAway = false;
      this.velocity.setScalar(0);
    }
    this.sample.copy(p);
    this.at = now;
  }

  /** Bounded guess for navigation only. Never used to aim a shot. */
  predict(lastKnown: Vector3, seconds: number, out: Vector3) {
    if (this.velocity.lengthSq() < 1.44) return false;
    out.copy(lastKnown).addScaledVector(this.velocity, seconds);
    return true;
  }
}
