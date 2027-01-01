import { MathUtils, Quaternion, Vector3, type Group, type Interpolant, type Object3D } from "three";
import { usePlayerPositionStore } from "../../../character-controller/physics-world/usePlayerPositionStore";
import { rifleRuntime } from "../../../character-controller/rifle/rifle-store";
import type { DummyGuide, Stage } from "./dummy-guides";
import { dummyClip, type DummyRig } from "./dummy-rig";
import type { DummyLook } from "./dummy-settings";
import { simulating } from "./enemy-actor";
import { enemyPhase } from "./enemy-tactics";
import { robotTurn } from "./robot-turn";
import type { Pivot } from "./stalker-brain";

const PACK = "/3d-models/animations-pack/";
/** `travel`: metres per loop on a body whose hips are 1.03 m up. */
const GAIT = { walk: 1.72, run: 2.9 };
export const CIVILIAN_URLS = [
  "Locomotion Pack/walking", "Locomotion Pack/running",
  "Equip/Pro Melee Axe Pack/unarmed idle looking ver. 1",
].map(file => encodeURI(PACK + file + ".fbx"));
const HIPS = 1.03;
/** How far from home people stroll, and from how far a shot scares them. */
const RANGE = 9, EARSHOT = 26;
const RUN = 3.3;
/** Radians: a standing person looks less far round without moving the feet, and turns at most this far in one pair of steps. */
const GLANCE = .3, PAIR = 1.75;
/** Seconds of a half turn in one pair of steps, at ease and in fright. */
const TURN = { calm: 1.3, scared: .7 };
/** Slower than this the feet stand. */
const STILL = .12;
/** Two people stand no closer than this. */
const BODY = .5;

const { clamp, damp, smoothstep } = MathUtils;
const q = new Quaternion(), to = new Vector3(), heading = new Vector3(), apart = new Vector3(), next = new Vector3();
const turnTo = (from: number, yaw: number) => Math.atan2(Math.sin(yaw - from), Math.cos(yaw - from));

type Take = { duration: number; curves: (Interpolant | undefined)[]; height: Interpolant };

/** Standing, looking around, walking and running, blended by the speed. */
export function civilianPose(scene: Object3D, look: DummyLook, rig: DummyRig, idle: Group, sources: Group[]) {
  rig.toRest();
  const clips = [idle, ...sources].map((source, i) => dummyClip(scene, look, rig.model, source, i ? CIVILIAN_URLS[i - 1] : "idle", true));
  const names = clips[0].tracks.map(t => t.name).filter(name => name.endsWith(".quaternion") && !(look === "wood" && /Hand(Index|Middle|Ring|Pinky|Thumb)/i.test(name)));
  const joints = names.map(name => rig.model.getObjectByName(name.split(".")[0])!);
  type Track = { name: string; createInterpolant(): Interpolant };
  const takes = clips.map((clip, i): Take => {
    const tracks = new Map((clip.tracks as unknown as Track[]).map(t => [t.name, t]));
    const hips = [idle, ...sources][i].animations[0].tracks.find(t => /Hips\.position$/i.test(t.name)) as unknown as Track;
    return { duration: clip.duration, curves: names.map(name => tracks.get(name)?.createInterpolant()), height: hips.createInterpolant() };
  });
  const [stand, walk, run, watch] = takes;
  const steps = robotTurn(rig.model, { size: .55, arms: .25 });

  return {
    stride: rig.standing / HIPS,
    /** `phase`: loops walked. `looking` 0–1: turns the head about instead of just standing.
     * `pivot`: turning on the spot, one foot after the other. */
    apply(speed: number, phase: number, time: number, looking: number, pivot: Pivot | null = null) {
      const running = smoothstep(speed, 2, 2.9), moving = smoothstep(speed, .04, .55), loop = phase - Math.floor(phase);
      const parts: [Take, number, number][] = [
        [stand, time % stand.duration, (1 - moving) * (1 - looking)], [watch, time % watch.duration, (1 - moving) * looking],
        [walk, loop * walk.duration, moving * (1 - running)], [run, loop * run.duration, moving * running],
      ];
      let sum = 0, height = 0;
      for (const [take, at, weight] of parts) {
        if (weight < .001) continue;
        sum += weight;
        joints.forEach((joint, i) => {
          const curve = take.curves[i];
          if (!curve) return;
          q.fromArray(curve.evaluate(at) as unknown as number[]);
          if (sum === weight) joint.quaternion.copy(q); else joint.quaternion.slerp(q, weight / sum);
        });
        height += weight * (take.height.evaluate(at) as unknown as number[])[1] * rig.recorded;
      }
      rig.place(0, height / sum, 0);
      if (!pivot) return;
      rig.model.updateMatrixWorld(true);
      steps.pose("Idle", 0, pivot);
    },
  };
}

/** Somebody with their own errands. Strollers go from stall to stall, the others mind their place. */
export class Civilian {
  readonly home: Vector3;
  readonly facing: number;
  readonly position: Vector3;
  yaw: number;
  speed = 0;
  /** Loops of the walk. */
  phase = Math.random();
  time = Math.random() * 20;
  looking = 0;
  /** The turn on the spot that is under way. */
  pivot: Pivot | null = null;
  /** Seconds of fright left. */
  fear = 0;
  private readonly goal = new Vector3();
  private going = false;
  private wait: number;
  private stuck = 0;
  private gaze: number;
  private readonly pace: number;
  private side = Math.random() < .5 ? -1 : 1;
  private heard = rifleRuntime.shots;

  constructor(home: Vector3, yaw: number, readonly strolls: boolean, id: string, private readonly crowd: Set<Civilian>) {
    this.home = home.clone();
    this.position = home.clone();
    this.yaw = this.facing = this.gaze = yaw;
    this.pace = .95 + .4 * enemyPhase(id);
    this.wait = strolls ? 2.5 * enemyPhase(id + "wait") : 1;
  }

  update(dt: number, player: Vector3, terrain: Pick<Stage["terrain"], "step">, stride = 1) {
    this.time += dt;
    this.fear -= dt;
    if (rifleRuntime.shots !== this.heard) {
      this.heard = rifleRuntime.shots;
      if (this.strolls && Math.hypot(player.x - this.position.x, player.z - this.position.z) < EARSHOT) this.scare(player, terrain);
    }
    if (!this.going) {
      this.wait -= dt;
      if (this.wait <= 0) this.choose(terrain);
    }
    let pace = 0;
    if (this.going) {
      to.subVectors(this.goal, this.position).setY(0);
      const left = to.length();
      if (left < .3) this.arrive();
      else {
        heading.copy(to).divideScalar(left);
        pace = (this.fear > 0 ? RUN : this.pace) * Math.min(1, .35 + left / 1.2);
        pace *= this.steer(player);
        this.gaze = Math.atan2(heading.x, heading.z);
      }
    }
    // People turn first and walk where they look, so the feet never slide sideways.
    let turn = turnTo(this.yaw, this.gaze);
    // From a standstill the feet take the body round. On the move the next steps do.
    const standing = this.speed < STILL;
    if (!this.pivot && standing && Math.abs(turn) > GLANCE) {
      const angle = Math.abs(turn) > PAIR ? turn / 2 : turn;
      this.pivot = { from: this.yaw, angle, phase: 0, yaw: 0, duration: (this.fear > 0 ? TURN.scared : TURN.calm) * (.5 + Math.abs(angle) / Math.PI / 2) };
    }
    const { pivot } = this;
    if (pivot) {
      pivot.phase = Math.min(1, pivot.phase + dt / pivot.duration);
      pivot.yaw = pivot.angle * smoothstep(pivot.phase, .12, .9);
      this.yaw = pivot.from + pivot.yaw;
      if (pivot.phase === 1) this.pivot = null;
      turn = Math.PI / 2;
    } else if (!standing) this.yaw += clamp(turn * 6, -3.4, 3.4) * dt * Math.min(1, this.speed / .5);
    const wanted = pace * Math.max(0, Math.cos(turn)) ** 2;
    this.speed = damp(this.speed, wanted, wanted > this.speed ? 4 : 8, dt);
    if (this.speed < .02 && !pace) this.speed = 0;
    if (this.speed) {
      const far = this.speed * dt;
      if (terrain.step(this.position, Math.sin(this.yaw) * far, Math.cos(this.yaw) * far, next) && !this.bumps(next)) {
        this.position.copy(next);
        this.stuck = Math.max(0, this.stuck - dt);
      } else {
        this.speed = 0;
        this.stuck += dt;
      }
    }
    if (this.going && this.speed < .1 && !this.pivot) this.stuck += dt * .5;
    // Something is in the way: think of another place.
    if (this.stuck > .7) this.rest(.3 + Math.random() * .8);
    const run = smoothstep(this.speed, 2, 2.9);
    this.phase += this.speed * dt / ((GAIT.walk + (GAIT.run - GAIT.walk) * run) * stride);
    const looks = !this.going && this.fear < 0 && Math.sin(this.time * .35 + this.pace * 40) > .2;
    this.looking = damp(this.looking, looks ? 1 : 0, 3, dt);
  }

  /** The body was pushed or knocked over and now stands here. */
  hold(feet: Vector3, yaw: number) {
    this.position.copy(feet);
    this.yaw = this.gaze = yaw;
    this.pivot = null;
    this.speed = 0;
    if (!this.going) this.wait = Math.max(this.wait, 1.2);
  }

  private rest(seconds: number) {
    this.going = false;
    this.stuck = 0;
    this.wait = seconds;
    this.gaze = this.yaw;
  }

  private arrive() {
    this.rest(3 + Math.random() * 6);
    if (!this.strolls) {
      this.gaze = this.facing;
      return;
    }
    // Look at the seller, or at whoever is near.
    let near = 3.4;
    for (const other of this.crowd) {
      const d = other === this ? Infinity : other.position.distanceTo(this.position) + (other.strolls ? 1 : 0);
      if (d > near) continue;
      near = d;
      this.gaze = Math.atan2(other.position.x - this.position.x, other.position.z - this.position.z);
    }
  }

  private go(x: number, z: number, terrain: Pick<Stage["terrain"], "step">) {
    const { position } = this;
    if (!terrain.step(position, x - position.x, z - position.z, next, true)) return false;
    this.goal.copy(next);
    this.stuck = 0;
    return this.going = true;
  }

  private choose(terrain: Pick<Stage["terrain"], "step">) {
    const { home, position } = this;
    if (!this.strolls) {
      const strayed = Math.hypot(home.x - position.x, home.z - position.z) > .25;
      if (!strayed || !this.go(home.x, home.z, terrain)) this.wait = 1.5;
      if (!this.going) this.gaze = this.facing;
      return;
    }
    const sellers = Array.from(this.crowd).filter(c => !c.strolls && c.home.distanceTo(home) < RANGE);
    for (let i = 0; i < 7; i++) {
      let x: number, z: number;
      const seller = i < 4 && Math.random() < .65 ? sellers[Math.floor(Math.random() * sellers.length)] : undefined;
      if (seller) {
        // In front of the counter.
        const ahead = 1.95 + Math.random() * .4, aside = Math.random() * 1.8 - .9, sin = Math.sin(seller.facing), cos = Math.cos(seller.facing);
        x = seller.home.x + sin * ahead + cos * aside;
        z = seller.home.z + cos * ahead - sin * aside;
      } else {
        const angle = Math.random() * 2 * Math.PI, r = RANGE * Math.sqrt(Math.random());
        x = home.x + Math.sin(angle) * r;
        z = home.z + Math.cos(angle) * r;
      }
      if (Math.hypot(x - position.x, z - position.z) < 1.5 || this.taken(x, z)) continue;
      if (this.go(x, z, terrain)) return;
    }
    this.wait = .6;
  }

  private taken(x: number, z: number) {
    for (const other of this.crowd) {
      if (other === this) continue;
      const at = other.going ? other.goal : other.position;
      if (Math.hypot(at.x - x, at.z - z) < .85) return true;
    }
    return false;
  }

  /** A step to there would go into somebody. */
  private bumps(at: Vector3) {
    for (const { position } of this.crowd) {
      if (position === this.position) continue;
      const d = Math.hypot(position.x - at.x, position.z - at.z);
      if (d < BODY && d < Math.hypot(position.x - this.position.x, position.z - this.position.z)) return true;
    }
    return false;
  }

  /** Away from the noise, wherever there is room. */
  scare(from: Vector3, terrain: Pick<Stage["terrain"], "step">) {
    if (this.fear > 2.5) return;
    this.fear = 4 + Math.random() * 2;
    const away = Math.atan2(this.position.x - from.x, this.position.z - from.z);
    for (let i = 0; i < 9; i++) {
      const angle = away + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * .4 * this.side, far = 7 - i * .35;
      if (this.go(this.position.x + Math.sin(angle) * far, this.position.z + Math.cos(angle) * far, terrain)) return;
    }
  }

  /** Bends `heading` around the people in the way. Returns the share of the pace that is left. */
  private steer(player: Vector3) {
    let pace = 1;
    const avoid = (at: Vector3, hero: boolean) => {
      apart.subVectors(at, this.position).setY(0);
      const d = apart.length(), reach = hero ? 1.5 : 1.7;
      if (d > reach || d < .001) return;
      const ahead = apart.dot(heading) / d;
      if (ahead < 0) return;
      const cross = heading.x * apart.z - heading.z * apart.x, close = 1 - d / reach;
      const lateral = Math.abs(cross);
      if (lateral < .8) {
        const side = lateral < .06 ? this.side : Math.sign(cross), push = 1.5 * close * (1 - lateral / .8);
        // To the other side of where they are.
        const { x, z } = heading;
        heading.x += side * z * push;
        heading.z -= side * x * push;
        heading.normalize();
      }
      if (d < .85 && ahead > .6) pace = Math.min(pace, hero ? .15 : clamp((d - .45) / .4, .1, 1));
    };
    for (const other of this.crowd) if (other !== this) avoid(other.position, false);
    avoid(player, true);
    return pace;
  }
}

/** Walks a dummy through the life of a civilian. */
export function civilianGuide(who: Civilian, pose: ReturnType<typeof civilianPose>, { terrain, encounter }: Pick<Stage, "terrain"> & { encounter: { civilians: Set<Civilian> } }): DummyGuide {
  encounter.civilians.add(who);
  const player = new Vector3();
  return {
    position: who.position, airborne: false,
    get yaw() { return who.yaw; },
    step(dt) {
      const at = usePlayerPositionStore.getState().position;
      if (!at || !simulating()) return;
      who.update(dt, player.copy(at), terrain, pose.stride);
    },
    hold: (feet, yaw) => who.hold(feet, yaw),
    pose: () => pose.apply(who.speed, who.phase, who.time, who.looking, who.pivot),
    hurt() {
      const at = usePlayerPositionStore.getState().position;
      if (at && who.strolls) who.scare(player.copy(at), terrain);
    },
    leave: () => { encounter.civilians.delete(who); },
  };
}
