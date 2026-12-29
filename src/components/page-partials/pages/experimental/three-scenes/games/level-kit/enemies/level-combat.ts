import { consolePad } from "../../arah/mission";
import { ArahRun } from "../../arah/survival";
import { create } from "zustand";
import type { RapierRigidBody } from "@react-three/rapier";
import { Vector3, type Object3D } from "three";
import type { BloodFx } from "../../../character-controller/rifle/rifle-blood";
import { CameraRecoil } from "../../../character-controller/rifle/camera-recoil";
import { blockMelee, equipWeapon, useRifle } from "../../../character-controller/rifle/rifle-store";
import { usePlayerPositionStore } from "../../../character-controller/physics-world/usePlayerPositionStore";
import type { StalkerBrain } from "./stalker-brain";
import type { EnemyBrain } from "./enemy-brain";
import { BiteReaction } from "./bite-reaction";
import { HitReaction } from "./hit-reaction";
import type { Civilian } from "./civilian";
import type { EnemyFall } from "./enemy-fall";
import { EnemyExperience } from "./enemy-learning";

export const MAX_HP = 100;
export const HIT_DAMAGE = 10;
export const RESPAWN_DELAY = 2.35;

export function enemyStartingHealth(value?: number) {
  if (typeof value !== "number") return MAX_HP;
  const hp = Math.round(value);
  return Number.isSafeInteger(hp) ? Math.max(1, hp) : MAX_HP;
}

// Rifle rounds deal the same damage at any hit location.
export function hpAfterHit(hp: number, damage = HIT_DAMAGE) {
  return Math.max(0, hp - damage);
}

/** `mark` is what the blow leaves on the view besides the splash. */
export type MeleeSplash = { heavy: boolean; side: number; mark?: "claws" | "bite" };
export const useHitMarker = create(() => ({ count: 0, kind: "body" as "body" | "head" | "kill" }));
const INITIAL = { hp: MAX_HP, hit: 0, bearing: null as number | null, protected: false, splash: null as MeleeSplash | null };
export const useVitals = create(() => INITIAL);
// Only publish the session reference. The optional HUD samples it at 4 Hz.
export const useEnemyRoster = create<{ encounter: Encounter | null }>(() => ({ encounter: null }));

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
  readonly reaction = new HitReaction();
  readonly bite = new BiteReaction();
  /** Shows the hero's blood. Play connects it once its effects exist. */
  blood?: { readonly current: Pick<BloodFx, "hurt"> | null };
  readonly recoil = new CameraRecoil();
  readonly view = new Vector3(0, 0, -1);
  reduceMotion = false;
  readonly enemyHealth: number;
  readonly run?: ArahRun;
  /** Living riflemen (EnemyBrain). */
  readonly guards = new Set<EnemyBrain>();
  /** Living melee hunters (StalkerBrain): Stalkers and robots. */
  readonly hunters = new Set<StalkerBrain>();
  /** Peaceful people of the level. */
  readonly civilians = new Set<Civilian>();
  readonly fallen = new Set<EnemyFall>();
  readonly experience: EnemyExperience;
  private elapsed = 0;
  readonly fatalDirection = new Vector3();
  deathTime = 0;
  private player: RapierRigidBody | null = null;
  private grace = 0;
  private readonly start: Vector3;
  constructor(spawn: readonly number[], enemyHealth?: number, private readonly levelId?: string) {
    this.start = new Vector3(...spawn);
    if (levelId === "arah") this.run = new ArahRun();
    this.enemyHealth = enemyStartingHealth(enemyHealth);
    this.experience = levelId ? EnemyExperience.load(levelId) : new EnemyExperience();
  }

  playerShot(muzzle: Vector3, end: Vector3) {
    for (const hunter of this.hunters) hunter.alert(muzzle);
    let witnessed = false;
    for (const agent of this.guards) {
      witnessed ||= agent.visible;
      agent.playerShot(muzzle, end);
    }
    if (witnessed) this.experience.shot(this.elapsed);
  }

  saveExperience() {
    if (this.levelId) this.experience.save(this.levelId);
  }

  reset() {
    for (const fall of this.fallen) fall.dispose();
    this.fallen.clear();
    this.run?.reset();
    this.reaction.reset();
    this.bite.reset();
    this.recoil.reset();
    useHitMarker.setState(useHitMarker.getInitialState());
    useVitals.setState(INITIAL);
    this.player = null;
    this.deathTime = this.grace = 0;
  }

  /** Where a blow opens the hero: the neck for teeth, otherwise the near side of the chest. */
  private woundAt(body: RapierRigidBody, bite: boolean, direction: Vector3, out: Vector3) {
    const upper = this.sight.upperBody;
    if (upper) out.copy(upper.chest).lerp(upper.head, bite ? 0.6 : 0.1);
    else out.copy(body.translation()).y += bite ? 0.5 : 0.28;
    return out.addScaledVector(direction, bite ? -0.08 : -0.16);
  }

  /** What a blow does to the body of the hero, without the harm: it flinches and bleeds. `at` is the exact contact, if known. */
  feel(body: RapierRigidBody, direction: Vector3, heavy: boolean, splash?: MeleeSplash, at?: Vector3) {
    const bite = splash?.mark === "bite", v = body.linvel(), dir = direction.clone().normalize();
    this.reaction.start(dir, Math.hypot(v.x, v.z) > 0.65, heavy && !bite);
    if (bite) this.bite.start(dir, splash!.side);
    // Follow-up spurts leave from the body, wherever it has got to.
    const offset = at?.clone().sub(this.woundAt(body, bite, dir, new Vector3()));
    this.blood?.current?.hurt(out => {
      this.woundAt(body, bite, dir, out);
      return offset ? out.add(offset) : out;
    }, dir, heavy || bite);
  }

  hit(body: RapierRigidBody, damage = HIT_DAMAGE, splash?: MeleeSplash, direction?: Vector3, at?: Vector3) {
    if (this.run?.finished || this.grace > 0 || this.player || !Number.isFinite(damage) || damage <= 0) return false;
    const state = useVitals.getState();
    const hp = hpAfterHit(state.hp, damage);
    // Clockwise from the top of the HUD, pointing toward the source.
    // Project onto the horizontal camera basis so looking down doesn't flip it.
    let bearing: number | null = null;
    if (direction) {
      const { x, z } = direction;
      if (x || z) bearing = Math.atan2(x * this.view.z - z * this.view.x, -x * this.view.x - z * this.view.z);
      this.feel(body, direction, damage >= 20, splash, at);
    }
    if (!this.reduceMotion) this.recoil.hurt(bearing, state.hp - hp);
    if (!hp) {
      this.player = body;
      this.deathTime = 0;
      this.fatalDirection.copy(direction ?? this.view).setY(0).normalize();
      this.reaction.reset();
      this.bite.reset();
      // Release a held trigger, saw or reload without replacing the loadout.
      const { weapon, ammo, armed } = useRifle.getState();
      equipWeapon({ weapon, ammo }, armed);
    }
    useVitals.setState({ hp, bearing, hit: state.hit + 1, splash: splash ?? state.splash });
    return true;
  }

  get down() { return !!this.player; }

  /** Down, or just back on their feet and still protected: no blow can land, so none should be thrown. */
  get untouchable() {
    return this.grace > 0 || !!this.player;
  }

  melee(body: RapierRigidBody, source: Vector3, pounce: boolean, side = 0, damage = pounce ? 30 : 20, mark?: MeleeSplash["mark"], at?: Vector3) {
    if (this.grace > 0 || this.player || blockMelee(body.translation(), source)) return false;
    const push = new Vector3().subVectors(body.translation(), source).setY(0).normalize();
    if (!this.hit(body, damage, { heavy: pounce, side, mark }, push, at)) return false;
    body.applyImpulse(push.multiplyScalar(body.mass() * (pounce ? 4.3 : 2.8)), true);
    return true;
  }

  /** Move the point where the player returns after a death. */
  checkpoint(point: readonly [number, number, number]) {
    this.start.set(...point);
  }

  update(dt: number) {
    this.elapsed += dt;
    if (this.grace > 0 && (this.grace -= dt) <= 0) useVitals.setState({ protected: false });
    if (!this.player) return;
    this.deathTime += dt;
    if (this.deathTime < RESPAWN_DELAY) return;
    this.deathTime = 0;
    this.reaction.reset();
    // A death during the escape must not teleport the pilot to extraction.
    const checkpoint = this.run?.progress.getState().phase === "escape"
      ? consolePad.clone().add(new Vector3(0, 1.3, 0)) : this.start;
    this.player.setTranslation(checkpoint, true);
    this.player.setLinvel({ x: 0, y: 0, z: 0 }, true);
    usePlayerPositionStore.getState().setPosition(checkpoint);
    this.player = null;
    this.grace = 3;
    useVitals.setState({ ...INITIAL, protected: true });
  }
}
