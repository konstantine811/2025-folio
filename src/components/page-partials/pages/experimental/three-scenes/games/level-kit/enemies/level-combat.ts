import { create } from "zustand";
import type { RapierRigidBody } from "@react-three/rapier";
import { Vector3 } from "three";
import { usePlayerPositionStore } from "../../../character-controller/physics-world/usePlayerPositionStore";

const INITIAL = { hp: 100, hit: 0, protected: false };
export const useVitals = create(() => INITIAL);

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
    const hp = Math.max(0, state.hp - 10);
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
