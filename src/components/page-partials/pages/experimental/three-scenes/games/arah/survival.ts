import { createStore } from "zustand/vanilla";
import { Vector3, type Camera, type Vector3Like } from "three";
import type { Terrain } from "../level-kit/enemies/enemy-navigation";
import {
  ACCESS_KEYS, Barrage, BLAST_RADIUS, consolePad, EVACUATION, extraction, inside, recorder, UPLOAD,
  type Burst, type Phase,
} from "./mission";

export const MEDKIT_EVERY = 3;
export const MEDKIT_HP = 30;
const MAX_KITS = 6;

type Kit = { id: number; position: Vector3 };
type Progress = {
  wave: number;
  kills: number;
  score: number;
  remaining: number;
  kits: Kit[];
  phase: Phase;
  charge: number;
  seconds: number;
  danger: "clear" | "inside" | "outside";
  salvaged: number;
  bonus?: { kills: number; points: number };
  notice?: { id: number; healed?: number };
};

function initialProgress(): Progress {
  return { wave: 1, kills: 0, score: 0, remaining: 2, kits: [],
    phase: "signal", charge: 0, seconds: EVACUATION, danger: "clear", salvaged: 0 };
}

// One run per arena, surviving a respawn but never saved into the level.
export class ArahRun {
  readonly progress = createStore<Progress>(initialProgress);
  private readonly player = new Vector3();
  private readonly centre = new Vector3();

  onView?: (camera: Camera, player: Vector3Like) => void;
  readonly barrage = new Barrage();
  readonly bursts: Burst[] = [];
  elapsed = 0;
  private hold = 0;
  private timeLeft = EVACUATION;

  reset() {
    this.progress.setState(initialProgress(), true);
    this.barrage.reset();
    this.bursts.length = 0;
    this.elapsed = this.hold = 0;
    this.timeLeft = EVACUATION;
  }

  get finished() {
    const { phase } = this.progress.getState();
    return phase === "saved" || phase === "lost";
  }

  private burst(point: Vector3, kind: Burst["kind"]) {
    if (this.bursts.length === 8) this.bursts.shift();
    const effect = { point: point.clone(), kind, start: this.elapsed };
    this.bursts.push(effect);
    return effect;
  }

  // Only advance on live simulation ticks. Publish the visible countdown and
  // charge in steps so that the HUD needn't render at the physics rate.
  advance(dt: number, player: Vector3Like, terrain: Pick<Terrain, "ground">, alive: boolean) {
    if (this.finished) return;
    this.elapsed += dt;
    while (this.bursts.length && this.elapsed - this.bursts[0].start > 2.6) this.bursts.shift();
    const state = this.progress.getState();
    const { phase } = state;
    if (phase === "signal" && alive && inside(player, recorder, 2.35)) {
      this.progress.setState({ phase: state.kills >= ACCESS_KEYS ? "upload" : "keys" });
    }
    if (phase === "upload") {
      const connected = alive && inside(player, consolePad, 2.3);
      this.hold = connected ? this.hold + dt : Math.max(0, this.hold - dt * 1.5);
      if (this.hold >= UPLOAD - 1e-6) {
        this.barrage.reset();
        this.progress.setState({ phase: "escape", charge: 100, danger: "clear", score: state.score + 500 });
        return this.burst(consolePad, "pulse");
      }
      const charge = Math.floor(20 * this.hold / UPLOAD) * 5;
      if (charge !== state.charge) this.progress.setState({ charge });
    } else if (phase === "escape") {
      this.timeLeft = Math.max(0, this.timeLeft - dt);
      const seconds = Math.ceil(this.timeLeft);
      const home = alive && inside(player, extraction, 2.2);
      if (home || this.timeLeft < 1e-6) {
        this.barrage.reset();
        this.progress.setState({
          phase: home ? "saved" : "lost", danger: "clear", seconds: home ? seconds : 0,
          score: state.score + (home ? 1000 + seconds * 25 : 0),
        });
        return;
      }
      if (seconds !== state.seconds) this.progress.setState({ seconds });
    }

    const hit = this.barrage.step(dt, player, terrain, phase === "escape");
    const target = this.barrage.pending;
    const danger = !target ? "clear" : inside(player, target.point, BLAST_RADIUS) ? "inside" : "outside";
    if (danger !== state.danger) this.progress.setState({ danger });
    if (hit) return this.burst(hit, "shell");
  }

  salvage(kills: number) {
    if (!kills) return;
    const points = kills * 75;
    this.progress.setState(s => ({ score: s.score + points, salvaged: s.salvaged + kills,
      bonus: { kills: s.kills, points } }));
  }

  defeat(feet: Vector3, terrain: Pick<Terrain, "ground">) {
    const state = this.progress.getState();
    if (this.finished) return;
    this.burst(feet, "scrap");
    const kills = state.kills + 1;
    const cleared = state.remaining === 1;
    const wave = state.wave + Number(cleared);
    let { kits, notice } = state;
    if (kills % MEDKIT_EVERY === 0) {
      const floor = terrain.ground(feet.x, feet.z, feet.y + .45, 2);
      const position = new Vector3(feet.x, floor?.y ?? feet.y, feet.z);
      kits = [...kits, { id: kills, position }].slice(-MAX_KITS);
      notice = { id: kills };
    }
    this.progress.setState({
      wave, kills, kits, notice,
      phase: state.phase === "keys" && kills >= ACCESS_KEYS ? "upload" : state.phase,
      remaining: cleared ? wave + 1 : state.remaining - 1,
      score: state.score + 100 + (cleared ? 50 * state.wave : 0),
    });
  }

  collect(player: Vector3Like, terrain: Pick<Terrain, "clear">, hp: number, max: number) {
    const { kits } = this.progress.getState();
    if (!kits.length || hp <= 0 || hp >= max) return 0;
    for (const kit of kits) {
      const p = kit.position;
      if ((player.x - p.x) ** 2 + (player.z - p.z) ** 2 > 1.55 ** 2
        || Math.abs(player.y - p.y - .9) > 1.1) continue;
      this.centre.copy(p).y += .55;
      if (!terrain.clear(this.centre, this.player.copy(player))) continue;
      const healed = Math.min(max - hp, MEDKIT_HP);
      this.progress.setState({ kits: kits.filter(k => k !== kit), notice: { id: kit.id, healed } });
      return healed;
    }
    return 0;
  }
}
