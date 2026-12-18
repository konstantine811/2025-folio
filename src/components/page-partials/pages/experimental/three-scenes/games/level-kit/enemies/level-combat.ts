import { create } from "zustand";
import type { RapierRigidBody } from "@react-three/rapier";
import { Vector3 } from "three";
import { usePlayerPositionStore } from "../../../character-controller/physics-world/usePlayerPositionStore";
import type { EnemyBrain } from "./enemy-brain";

export const MAX_HP = 100;

// The player and every guard take the same damage at any hit location.
export function hpAfterHit(hp: number) {
  return Math.max(0, hp - 10);
}

const INITIAL = { hp: MAX_HP, hit: 0, protected: false };
export const useVitals = create(() => INITIAL);
// Only publish the session reference. The optional HUD samples it at 4 Hz.
export const useEnemyRoster = create<{ living: ReadonlySet<EnemyBrain> | null }>(() => ({ living: null }));

/** Lifetime is a single Play session. Never write damage into the level. */
export class Encounter {
  private countdown = 0;
  private player: RapierRigidBody | null = null;
  private grace = 0;
  private readonly start: Vector3;
  constructor(spawn: readonly number[]) {
    this.start = new Vector3(...spawn);
  }

  reset() {
    useVitals.setState(INITIAL);
    this.player = null;
    this.countdown = this.grace = 0;
  }

  hit(body: RapierRigidBody) {
    if (this.grace > 0 || this.player) return;
    const state = useVitals.getState();
    const hp = hpAfterHit(state.hp);
    useVitals.setState({ hp, hit: state.hit + 1 });
    if (!hp) {
      this.player = body;
      this.countdown = 0.85;
    }
  }

  update(dt: number) {
    if (this.grace > 0 && (this.grace -= dt) <= 0) useVitals.setState({ protected: false });
    if (!this.player || (this.countdown -= dt) > 0) return;
    this.player.setTranslation(this.start, true);
    this.player.setLinvel({ x: 0, y: 0, z: 0 }, true);
    usePlayerPositionStore.getState().setPosition(this.start);
    this.player = null;
    this.grace = 3;
    useVitals.setState({ ...INITIAL, protected: true });
  }
}
