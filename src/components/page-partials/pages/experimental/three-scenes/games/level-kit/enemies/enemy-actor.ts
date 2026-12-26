import type { RapierRigidBody } from "@react-three/rapier";
import type { Object3D, Vector3 } from "three";
import type { EnemyKind } from "./enemy-kinds";
import { interrupt, type EnemyInjury } from "./enemy-injury";
import { WEAPONS } from "../../../character-controller/rifle/weapons";
import type { TargetHit } from "../../../character-controller/rifle/rifle-targets";
import type { RefObject } from "react";
import { usePlayerPositionStore } from "../../../character-controller/physics-world/usePlayerPositionStore";
import type { BloodFx } from "../../../character-controller/rifle/rifle-blood";
import type { PlayAudio } from "../audio/level-play-sounds";
import type { StalkerTracks } from "../landscape/stalker-tracks";
import type { LevelObject } from "../level.types";
import { usePlaySession } from "../play-session";
import { onRailcar } from "../greenhouse/run";
import { BladeStagger } from "./blade-stagger";
import { HitReaction } from "./hit-reaction";
import type { EnemyBrain } from "./enemy-brain";
import type { Deployment } from "./foundry-line";
import type { EnemyFall } from "./enemy-fall";
import type { Terrain } from "./enemy-navigation";
import { hpAfterHit, useHitMarker, type Encounter } from "./level-combat";
import type { StalkerBrain } from "./stalker-brain";

/** Any brain the Play scene drives. */
export type EnemyAgent = EnemyBrain | StalkerBrain;

/** What Play gives each enemy component (see `ENEMY_ACTORS` in level-enemies.tsx). */
export type EnemyActorProps = {
  object: LevelObject;
  deployment?: Deployment;
  /** 1-based position among the level's enemies, shown in the F8 overlay. */
  index: number;
  terrain: Terrain;
  encounter: Encounter;
  audio: RefObject<PlayAudio>;
  blood: RefObject<BloodFx | null>;
  /** Shared claw prints, when the level has Desert or Sand and an enemy that leaves them. */
  tracks?: StalkerTracks;
};

/** Enemies think only while Play is ready and the game menu is closed. */
export function simulating() {
  const { playStatus, playMenu, greenhouse } = usePlaySession.getState();
  return playStatus === "ready" && !playMenu && !onRailcar(greenhouse?.stage);
}

/** A shot or strike reached the player's capsule. */
export function isPlayerBody(body: { userData?: unknown } | null | undefined) {
  return (body?.userData as { type?: string } | undefined)?.type === "player";
}

/** Damage in quick succession that throws an enemy off its stance, and how long
 * it then shrugs off further rounds. Without that pause a creature could never
 * reach a player who keeps firing. */
const BURST = {
  guard: { rounds: 26, pause: 0 },
  robot: { rounds: 32, pause: 0.55 },
  stalker: { rounds: 38, pause: 0.7 },
};

/**
 * What every enemy keeps besides its brain and rig, for one Play session:
 * health, the ragdoll after a fatal hit and the snap to the ground below its
 * marker. Each kind still decides how a wound looks and how it falls.
 */
export class EnemyLife {
  readonly reaction = new HitReaction();
  readonly stagger = new BladeStagger();
  hp: number;
  fall: EnemyFall | null = null;
  private placed = false;
  /** How close the latest rounds are to throwing the body, 0–1. */
  private pressure = 0;
  /** Seconds before rounds can throw it again. */
  private resist = 0;
  private side = 1;

  constructor(private readonly encounter: Encounter) {
    this.hp = encounter.enemyHealth;
  }

  /** Take a round and turn towards the player. True when it was fatal. */
  hit(brain: EnemyAgent, kind: Exclude<EnemyKind, "dummy">, injury: EnemyInjury, velocity: Vector3,
    audio: PlayAudio, hit: TargetHit) {
    const { dir, point, damage, saw, contact } = hit;
    if (this.hp <= 0) return true;
    const missing = injury.missing.size;
    const amount = saw ? injury.cut(brain, contact?.bone, dir, damage ?? WEAPONS.saw.damage) : damage;
    if (amount !== undefined && (!Number.isFinite(amount) || amount <= 0)) return false;
    this.hp = hpAfterHit(this.hp, amount);
    const player = usePlayerPositionStore.getState().position;
    if (player) brain.alert(player, true);
    const head = /head|neck/i.test(contact?.bone.name ?? "");
    const heavy = !!saw || head;
    const kindOfHit = !this.hp ? "kill" : head ? "head" : "body";
    useHitMarker.setState(s => ({ count: s.count + 1, kind: kindOfHit }));
    audio.sfx?.pain(brain, kind, !this.hp ? "death" : heavy ? "heavy" : "hit", point);
    if (!this.hp) return true;
    injury.nudge(point, dir, saw ? 3.2 : 1.6);
    // A severed limb already starts a full-body stagger or collapse.
    if (injury.missing.size !== missing) this.reaction.reset();
    else {
      const v = missing ? injury.velocity : velocity;
      this.reaction.start(dir, Math.hypot(v.x, v.z) > 0.65, heavy, kind === "stalker", contact?.bone.name);
    }
    return false;
  }

  /** The enemy is still on its feet: a blade, or enough rounds in a row, throw it
   * back and take its action away. A leap keeps its momentum, and a wounded
   * body its own fall. */
  reel(brain: EnemyAgent, model: Object3D, injury: EnemyInjury, kind: Exclude<EnemyKind, "dummy">, hit: TargetHit, arms: boolean) {
    if (injury.missing.size || !injury.canKick(brain)) return;
    const { dir, blade, saw, damage = WEAPONS.ak.damage, contact } = hit;
    if (blade) this.reaction.reset();
    else {
      const { rounds, pause } = BURST[kind];
      if (saw || this.resist > 0) return;
      this.pressure += damage / rounds;
      if (this.pressure < 1 || (this.stagger.active && !this.stagger.spent)) return;
      this.pressure = 0;
      this.resist = pause;
      // A struck shoulder leads, otherwise a burst throws it from side to side.
      const bone = contact?.bone.name ?? "";
      const left = Math.cos(brain.yaw) * dir.z + Math.sin(brain.yaw) * dir.x < 0 ? 1 : -1;
      this.side = /left/i.test(bone) ? left : /right/i.test(bone) ? -left : -this.side;
    }
    this.stagger.start(model, brain.yaw, dir, blade ?? { side: this.side, force: 0, stop: 0, power: 0.66 }, arms);
    interrupt(brain);
  }

  /** Between bursts the enemy finds its feet again. */
  relax(dt: number) {
    this.pressure = Math.max(0, this.pressure - dt * 1.4);
    if (!this.stagger.active) this.resist -= dt;
  }

  /** Hand the body to its ragdoll. The capsule stops blocking the player and rounds. */
  die(body: RapierRigidBody | null, fall: EnemyFall) {
    body?.collider(0)?.setEnabled(false);
    this.fall = fall;
    this.encounter.fallen.add(fall);
    return fall;
  }

  /** Stand on the ground under the marker once its collider exists. False until then. */
  settle(brain: EnemyAgent, terrain: Terrain, body: RapierRigidBody | null) {
    if (this.placed) return true;
    const p = brain.position;
    const floor = terrain.ground(p.x, p.z, p.y + 0.38, 1000);
    if (!floor || !body) return false;
    p.y = floor.y;
    terrain.place(brain);
    brain.home.copy(p);
    body.setTranslation(p, true);
    return (this.placed = true);
  }

  dispose() {
    this.reaction.reset();
    this.stagger.reset();
    if (!this.fall) return;
    this.encounter.fallen.delete(this.fall);
    this.fall.dispose();
  }
}
