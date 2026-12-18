import { Vector3 } from "three";
import { condition, selector, sequence, type Behavior } from "../../../game-ai/behavior-tree";
import { ActionMemory, chooseAction } from "../../../game-ai/utility";
import type { EnemyBrain } from "./enemy-brain";
import { RADIUS, type Terrain } from "./enemy-navigation";

type Combat = "advance" | "engage" | "retreat" | "cover" | "flank";
export type EnemyMode = Combat | "guard" | "patrol" | "investigate" | "search" | "return";

// Stable initiative, response time and preferred side across replays of a level.
export function enemyPhase(id: string) {
  let hash = 2166136261;
  for (const ch of id) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  // Mix adjacent ids (enemy1, enemy2…) across the whole interval.
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

// A fading distribution of observed half-second movements. Compare both
// samples against the SAME observer position so our own run cannot count
// as the player charging us. Occlusion breaks the sample, not the history.
class PlayerHabits {
  private readonly sample = new Vector3();
  private at = -1;
  private weight = 0;
  private rushes = 0;
  private stops = 0;

  get rush() { return this.rushes / (2 + this.weight); }
  get stationary() { return this.stops / (2 + this.weight); }

  observe(now: number, agent: EnemyBrain) {
    if (!agent.visible) { this.at = -1; return; }
    if (this.at >= 0 && now - this.at < 0.5) return;
    const p = agent.lastKnown, here = agent.position;
    const moved = distance(p, this.sample);
    if (this.at >= 0 && moved <= 5) {
      this.weight = 0.85 * this.weight + 1;
      this.rushes = 0.85 * this.rushes + Number(distance(here, this.sample) - distance(here, p) > 1);
      this.stops = 0.85 * this.stops + Number(moved < 0.35);
    }
    this.sample.copy(p);
    this.at = now;
  }
}

type Tick = { agent: EnemyBrain; allies: Iterable<EnemyBrain>; terrain: Terrain; mind: EnemyTactics };
const distance = (a: Vector3, b: Vector3) => Math.hypot(a.x - b.x, a.z - b.z);
const hold = (action: Combat | "investigate"): Behavior<Tick> => ({ mind }) => {
  mind.action = action;
  return "running";
};

// Keep the cover commitment through loss of sight. A flank, in contrast,
// must break off on lost contact, a wound or a reload.
const tickCombat = selector<Tick>(
  sequence(
    condition(({ agent, mind }) => agent.mode === "cover" && mind.holdingCover(agent)),
    hold("cover"),
  ),
  sequence(condition(({ agent }) => !agent.visible), hold("investigate")),
  sequence(
    condition(({ agent, mind }) => agent.mode === "flank" && mind.continueFlank(agent)),
    hold("flank"),
  ),
  ctx => { ctx.mind.choose(ctx); return "running"; },
);

export class EnemyTactics {
  readonly habits = new PlayerHabits();
  readonly destination = new Vector3();
  readonly scores: Record<Combat, number> = { advance: 0, engage: 0, retreat: 0, cover: 0, flank: 0 };
  private readonly memory = new ActionMemory<Combat | "hit" | "blocked">();
  private readonly probe = new Vector3();
  private readonly eye = new Vector3();
  private now = 0;
  private nextThink = 0;
  private sheltered = -1;
  private engagedAt = 0;
  private lastSeen = false;
  private reloading = false;
  action: Combat | "investigate" = "investigate";
  flankSide = 0;

  constructor(readonly initiative: number) {}

  interrupt(event: "hit" | "blocked") {
    this.memory.start(event, this.now);
    this.nextThink = 0;
  }

  update(dt: number, agent: EnemyBrain, terrain: Terrain, allies: Iterable<EnemyBrain>) {
    this.now += dt;
    const contactChanged = this.lastSeen !== agent.visible;
    const reloadChanged = this.reloading !== (agent.reload >= 0);
    if (contactChanged && agent.visible) this.engagedAt = this.now;
    this.lastSeen = agent.visible;
    this.reloading = agent.reload >= 0;
    if (!agent.visible && agent.mode !== "cover") {
      this.habits.observe(this.now, agent);
      return;
    }
    if (contactChanged || reloadChanged || this.now >= this.nextThink) {
      this.nextThink = this.now + 0.10 + this.initiative * 0.04;
      this.habits.observe(this.now, agent);
      tickCombat({ mind: this, agent, terrain, allies });
    }
    return this.action;
  }

  holdingCover(agent: EnemyBrain) {
    if (this.memory.elapsed("cover", this.now) > 3.6) return false;
    if (distance(agent.position, this.destination) > 0.3) return true;
    if (agent.visible) return false; // the player moved around the obstruction
    if (this.sheltered < 0) this.sheltered = this.now;
    return this.reloading || this.now - this.sheltered < 1.25 - this.initiative * 0.55;
  }

  continueFlank(agent: EnemyBrain) {
    return !this.reloading && this.memory.elapsed("hit", this.now) > 0.8 &&
      this.memory.elapsed("flank", this.now) < 2.1 && distance(agent.position, this.destination) > 0.35 &&
      distance(agent.position, agent.lastKnown) > 4.5;
  }

  choose({ agent, allies, terrain }: Tick) {
    const d = distance(agent.position, agent.lastKnown);
    const hurt = this.memory.elapsed("hit", this.now) < 1.45;
    const blocked = this.memory.elapsed("blocked", this.now) < 0.75;
    const retreatAt = 5.4 - this.initiative + 3 * this.habits.rush + (agent.mode === "retreat" ? 1.2 : 0);
    const advanceAt = (agent.mode === "advance" ? 13 : 17) - 1.8 * this.habits.rush;
    const scores = this.scores;
    scores.engage = 6;
    scores.advance = d > advanceAt && !this.reloading ? 9 : 0;
    scores.retreat = d < retreatAt || ((hurt || this.reloading) && d < 11) ? 12 : 0;
    scores.cover = (hurt || this.reloading) && this.memory.elapsed("cover", this.now) > 4 ? 16 : 0;

    // One guard holds the line. Others may take free sides. No group has
    // a global player coordinate or a way to grant a teammate a clear shot.
    let support = false, left = false, right = false;
    for (const ally of allies) {
      if (ally === agent || ally.position.distanceToSquared(agent.position) > 144) continue;
      if (ally.mode === "engage" && ally.visible && ally.reload < 0) support = true;
      if (ally.mode === "flank") {
        if (ally.tactics.flankSide < 0) left = true;
        else right = true;
      }
    }
    const canMove = !this.reloading && !hurt && d > 5 && (!left || !right) &&
      (support || blocked || (!left && !right)) &&
      this.now - this.engagedAt > 0.8 && this.memory.elapsed("flank", this.now) > 5.5;
    scores.flank = canMove ? (blocked ? 13 : support ? 8 : 2 + 7 * this.habits.stationary + this.initiative) : 0;

    // Discard unreachable choices and try the next highest utility.
    let choice = chooseAction<Combat>(scores, this.action === "investigate" ? "engage" : this.action);
    while (choice === "cover" || choice === "flank") {
      this.memory.start(choice, this.now);
      if (this.findPosition(choice, agent, terrain, allies, left, right)) break;
      scores[choice] = 0;
      choice = chooseAction<Combat>(scores, "engage");
    }
    this.action = choice;
  }

  private findPosition(action: "flank" | "cover", agent: EnemyBrain, terrain: Terrain,
    allies: Iterable<EnemyBrain>, left: boolean, right: boolean) {
    const p = agent.position, target = agent.lastKnown;
    const length = Math.max(0.01, distance(p, target));
    const x = (target.x - p.x) / length, z = (target.z - p.z) / length;
    const cover = action === "cover";
    // Move outwards from the other guards instead of crossing their aim.
    let spread = 0;
    if (!cover) for (const ally of allies) {
      const other = ally.position;
      if (ally !== agent && p.distanceToSquared(other) <= 144) {
        spread += z * (p.x - other.x) - x * (p.z - other.z);
      }
    }
    const preferred = Math.abs(spread) > 0.5 ? Math.sign(spread) : this.initiative < 0.5 ? -1 : 1;
    // A small, bounded fan of capsule sweeps, only at the start of a
    // manoeuvre. The ordinary locomotion solver still checks every step.
    for (const side of [preferred, -preferred]) {
      if (!cover && (side < 0 ? left : right)) continue;
      for (const [across, along] of cover ? SHELTER : FLANK) {
        const dx = z * side * across + x * along, dz = -x * side * across + z * along;
        if (!terrain.step(p, dx, dz, this.probe)) continue;
        this.eye.copy(this.probe).y += 1.91;
        if (terrain.clear(this.eye, target) === cover) continue;
        if (cover) {
          this.eye.y -= 0.8;
          if (terrain.clear(this.eye, target)) continue;
          // The walker stops within 25 cm of its goal. Allow for that
          // tolerance plus the body width on either side of the sightline.
          const margin = RADIUS + 0.25;
          this.eye.set(this.probe.x + z * margin, this.probe.y + 1.7, this.probe.z - x * margin);
          if (terrain.clear(this.eye, target)) continue;
          this.eye.set(this.probe.x - z * margin, this.probe.y + 1.7, this.probe.z + x * margin);
          if (terrain.clear(this.eye, target)) continue;
        }
        let occupied = false;
        for (const ally of allies) {
          if (ally === agent) continue;
          const goal = ally.mode === "cover" || ally.mode === "flank" ? ally.tactics.destination : ally.position;
          if (goal.distanceToSquared(this.probe) < 1.6) { occupied = true; break; }
        }
        if (occupied) continue;
        this.flankSide = cover ? 0 : side;
        this.sheltered = -1;
        this.destination.copy(this.probe);
        return true;
      }
    }
    return false;
  }
}

const SHELTER = [[1.6, 0], [2.5, -1.3], [3.6, 0], [1.5, -3.1]];
const FLANK = [[3.8, 1.5], [3.2, 0], [2.4, -1.3]];
