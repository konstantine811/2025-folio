import type { RapierRigidBody } from "@react-three/rapier";
import { Vector3, type Object3D } from "three";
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
import { FireStagger, LIGHT, shotSide, Volley } from "./death-take";
import { HitReaction } from "./hit-reaction";
import type { EnemyBrain } from "./enemy-brain";
import type { Deployment } from "./foundry-line";
import type { EnemyFall } from "./enemy-fall";
import type { Terrain } from "./enemy-navigation";
import { hpAfterHit, useHitMarker, type Encounter } from "./level-combat";
import type { StalkerBrain } from "./stalker-brain";

/** From this speed on, m/s, rounds catch a body off balance. */
const RUNNING = 2.5;

/** Any brain the Play scene drives. */
export type EnemyAgent = EnemyBrain | StalkerBrain;
/** On the backs of its packmates. */
const climbs = (brain: EnemyAgent): brain is StalkerBrain => "climbing" in brain && brain.climbing;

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

/**
 * What every enemy keeps besides its brain and rig, for one Play session:
 * health, the ragdoll after a fatal hit and the snap to the ground below its
 * marker. Each kind still decides how a wound looks and how it falls.
 */
export class EnemyLife {
  readonly reaction = new HitReaction();
  readonly blow = new BladeStagger();
  readonly fire = new FireStagger();
  hp: number;
  fall: EnemyFall | null = null;
  private placed = false;
  private readonly volley: Volley;
  /** Where the last round came from. */
  private readonly aim = new Vector3();

  constructor(private readonly encounter: Encounter, kind: Exclude<EnemyKind, "dummy">) {
    this.volley = new Volley(kind);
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

  /** Whatever drives the body off its stance now. */
  get stagger(): Pick<BladeStagger, "active" | "advance" | "beat" | "apply" | "restore" | "reset"> {
    return this.fire.active ? this.fire : this.blow;
  }
  /** Killed, but still on its way down. */
  get dying() { return this.fire.dying; }
  get dead() { return this.dying || !!this.fall; }

  restore() {
    this.reaction.restore();
    this.fire.restore();
    this.blow.restore();
  }

  /** Let go of every reaction at once. */
  drop() {
    this.fire.reset();
    this.blow.reset();
  }

  /** The enemy is still on its feet: a blade, or enough rounds in a row, throw it
   * back and take its action away. `velocity` is the run they break. In a leap
   * rounds throw the body too, but it keeps its momentum until it lands. A
   * wounded body has its own fall. */
  reel(brain: EnemyAgent, model: Object3D, injury: EnemyInjury, hit: TargetHit, arms: boolean, velocity?: Vector3) {
    if (climbs(brain)) {
      // Struck on the backs of others, it loses its grip and comes down first.
      brain.loseGrip();
      if (hit.blade) return;
    }
    const aloft = "aloft" in brain && brain.aloft;
    if (injury.missing.size || (!injury.canKick(brain) && (!aloft || hit.blade))) return;
    const { dir, blade, saw, damage = WEAPONS.ak.damage } = hit;
    if (blade) {
      this.reaction.reset();
      this.fire.reset();
      this.blow.start(model, brain.yaw, dir, blade, arms);
      return interrupt(brain);
    }
    if (saw) return;
    const { volley } = this, side = shotSide(brain.yaw, dir);
    this.aim.copy(dir);
    const floored = volley.floors(damage);
    if (floored && this.fire.active) return this.fire.fell(side, arms);
    // Every further round keeps it reeling.
    if (this.fire.active) return this.fire.feed(side, arms, volley.endless);
    if (this.blow.active && !this.blow.spent) return;
    if (!volley.land(damage, aloft || (!!velocity && Math.hypot(velocity.x, velocity.z) > RUNNING)) && !floored) return;
    this.reaction.reset();
    this.blow.reset();
    this.fire.feed(side, arms, volley.endless);
    if (floored) this.fire.fell(side, arms);
    if (aloft) return;
    if (velocity) this.fire.carry(velocity);
    interrupt(brain);
  }

  /** Thrown in mid-leap: true while the brain still flies the body, up to the landing. */
  tumble(brain: EnemyAgent, dt: number) {
    if (!this.fire.active || this.dying || !("aloft" in brain)) return false;
    if (brain.aloft) {
      this.fire.float(dt);
      return true;
    }
    // Down again: the attack is lost, and the reel goes on where it stands.
    if (brain.motion === "Bound" || brain.motion === "Pounce") interrupt(brain);
    return false;
  }

  /** The fatal round: true when the body goes down in its own time, and physics
   * only takes it once it has lost its balance. */
  crumple(brain: EnemyAgent, injury: EnemyInjury, hit: TargetHit, arms: boolean, velocity?: Vector3) {
    const { dir, blade, saw, damage = WEAPONS.ak.damage } = hit;
    const side = shotSide(brain.yaw, dir);
    if (blade || saw || damage >= LIGHT || injury.missing.size || climbs(brain) || !injury.canKick(brain)) return false;
    this.reaction.reset();
    this.blow.reset();
    const running = !this.fire.active;
    if (!this.fire.die(side, arms)) return false;
    if (running && velocity) this.fire.carry(velocity);
    interrupt(brain);
    return true;
  }

  /** Three rounds of a burst put it on the floor: true when the body has lost its
   * balance, or its back is against a wall, and the ragdoll takes over. */
  floor(brain: EnemyAgent, injury: EnemyInjury, clear: boolean | void) {
    const { fire } = this;
    if (!fire.falling || this.dying || (!fire.toppled && clear !== false)) return false;
    this.volley.clear();
    injury.drop(brain, this.aim, fire);
    return true;
  }

  /** Between bursts the enemy finds its feet again. */
  relax(dt: number) {
    this.volley.relax(dt, this.stagger.active);
  }

  /** Hand the body to its ragdoll. The capsule stops blocking the player and rounds. */
  die(body: RapierRigidBody | null, fall: EnemyFall) {
    if (this.dying) fall.drive(this.fire.motion);
    this.fire.dying = false;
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
    this.drop();
    if (!this.fall) return;
    this.encounter.fallen.delete(this.fall);
    this.fall.dispose();
  }
}
