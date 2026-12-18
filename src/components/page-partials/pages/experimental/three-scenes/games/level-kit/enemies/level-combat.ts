import { create } from "zustand";
import type { RapierRigidBody } from "@react-three/rapier";
import { Vector3, type Object3D } from "three";
import { usePlayerPositionStore } from "../../../character-controller/physics-world/usePlayerPositionStore";
import type { EnemyBrain } from "./enemy-brain";
import { EnemyExperience } from "./enemy-learning";

export const MAX_HP = 100;
export const HIT_DAMAGE = 10;

export function enemyStartingHealth(value?: number) {
  if (typeof value !== "number") return MAX_HP;
  const hp = Math.round(value);
  return Number.isSafeInteger(hp) ? Math.max(1, hp) : MAX_HP;
}

// The player and every guard take the same damage at any hit location.
export function hpAfterHit(hp: number) {
  return Math.max(0, hp - HIT_DAMAGE);
}

const INITIAL = { hp: MAX_HP, hit: 0, protected: false };
export const useVitals = create(() => INITIAL);
// Only publish the session reference. The optional HUD samples it at 4 Hz.
export const useEnemyRoster = create<{ living: ReadonlySet<EnemyBrain> | null }>(() => ({ living: null }));

/** Sample the player's posed upper body once for all guards. The two
 * Level Kit characters have different heights and lean when aiming. */
export class PlayerSight {
  private model?: Object3D;
  private chest?: Object3D;
  private head?: Object3D;
  private crown?: Object3D;
  private readonly points = { chest: new Vector3(), head: new Vector3() };
  private readonly tip = new Vector3();
  upperBody?: typeof this.points;

  sample(model: Object3D | null | undefined) {
    if (this.model !== model) {
      this.model = model ?? undefined;
      this.chest = model?.getObjectByName("mixamorigSpine2");
      this.head = model?.getObjectByName("mixamorigHead");
      this.crown = model?.getObjectByName("mixamorigHeadTop_End");
    }
    if (!this.chest || !this.head) {
      this.upperBody = undefined;
      return;
    }
    this.chest.getWorldPosition(this.points.chest);
    this.head.getWorldPosition(this.points.head);
    if (this.crown) this.points.head.lerp(this.crown.getWorldPosition(this.tip), 0.5);
    this.upperBody = this.points;
  }
}

/** Lifetime is a single Play session. Never write damage into the level. */
export class Encounter {
  readonly sight = new PlayerSight();
  readonly enemyHealth: number;
  readonly living = new Set<EnemyBrain>();
  readonly experience: EnemyExperience;
  private elapsed = 0;
  private countdown = 0;
  private player: RapierRigidBody | null = null;
  private grace = 0;
  private readonly start: Vector3;
  constructor(spawn: readonly number[], enemyHealth?: number, private readonly levelId?: string) {
    this.start = new Vector3(...spawn);
    this.enemyHealth = enemyStartingHealth(enemyHealth);
    this.experience = levelId ? EnemyExperience.load(levelId) : new EnemyExperience();
  }

  playerShot(muzzle: Vector3, end: Vector3) {
    let witnessed = false;
    for (const agent of this.living) {
      witnessed ||= agent.visible;
      agent.playerShot(muzzle, end);
    }
    if (witnessed) this.experience.shot(this.elapsed);
  }

  saveExperience() {
    if (this.levelId) this.experience.save(this.levelId);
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
    this.elapsed += dt;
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
