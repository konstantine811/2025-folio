import type { RigidBody } from "@dimforge/rapier3d-compat";
import type { RapierContext } from "@react-three/rapier";
import { MathUtils, Quaternion, Vector3 } from "three";

/** How low the body is. In between, it is on its way from one to the next. */
export const STAND = 0, KNEEL = 1, PRONE = 2;
export type Posture = typeof STAND | typeof KNEEL | typeof PRONE;

/** Postures per second: down on a knee, up from it, and between the knee and the ground. */
const DROP = 1.9, RISE = 1.7, LIE = 1;
/** Paces on the pilot (m/s), whose capsule is 1.78 m tall. */
const KNEEL_PACE = 1.65, CRAWL_PACE = .85, BACK_PACE = .5, BUILD = 1.78;
/** Top of the capsule on one knee, as a share of the standing one. */
const KNEEL_TOP = .72;
/** The lying capsule: radius, half length and centre along the body, on the pilot. */
const LYING = { radius: .25, half: .5, along: .02, gap: .1 };
/** Free way needed to lie down, nose to boots. */
const ROOM = 1.5;
/** How far the eyes of the camera go down. */
const VIEW = [0, .42, .98];
/** A body on the ground turns slowly (rad/s). */
export const PRONE_TURN = 2.4;
/** Feet off the ground this long: get up and fall like anyone else. */
const FALL_AFTER = .25;

const { clamp, smoothstep, lerp } = MathUtils;
const UP = new Vector3(0, 1, 0), RIGHT = new Vector3(1, 0, 0);
const turn = new Quaternion(), pitch = new Quaternion(), offset = new Vector3();
const UPRIGHT = { x: 0, y: 0, z: 0, w: 1 };

type Site = {
  physics: Pick<RapierContext, "world" | "rapier">;
  filter: number;
  body: RigidBody;
  /** Body centre above the soles, also half of the standing height. */
  support: number;
  yaw: number;
  grounded: boolean;
};
type Shape = { half: number; radius: number; y: number; mass: number };

/**
 * Down on a knee and on the ground. Physics moves `at` between the postures and
 * shapes the capsule, so the body fits behind and under what it hides from.
 * The body's centre stays where it stands: every system that reads it goes on.
 */
export class Stance {
  /** The recordings are in. */
  ready = false;
  want: Posture = STAND;
  at = 0;
  /** What the picture shows of `at`. */
  shown = 0;
  /** Rise over run of the ground under a lying body, along its heading. */
  slope = 0;
  /** Set by the scene: the gun is aimed or firing, so a lying body stays put. */
  planted = false;
  /** Set by the scene: a torch in the right hand. */
  torch = false;
  private loose = 0;
  private free: Posture | -1 = -1;
  private standing?: Shape;
  private shaped = "";
  private body?: RigidBody;
  private rapier?: Site["physics"]["rapier"];

  get low() { return this.at > 0 || this.want > 0; }
  /** Share of the lying posture. */
  get lying() { return smoothstep(this.at, 1.1, 1.9); }
  get isProne() { return this.want === PRONE || this.at > 1; }
  /** Metres the ground and wall rays start lower than the body's centre. */
  get rayDrop() { return this.at > 1.5 ? this.support - .5 * this.size : 0; }
  /** Metres the camera goes down. */
  get drop() {
    const i = Math.min(1, Math.floor(this.at));
    return lerp(VIEW[i], VIEW[i + 1], smoothstep(this.at - i, 0, 1)) * this.size;
  }
  /** Share of the recoil that the body lets through: a knee or both elbows hold the gun. */
  get brace() { return this.at > 1 ? lerp(.7, .45, this.at - 1) : lerp(1, .7, this.at); }
  private get size() { return this.support / (BUILD / 2); }
  private support = BUILD / 2;

  /** C or Z: into the posture, or out of it. */
  toggle(posture: Posture) {
    if (!this.ready) return;
    this.want = this.want === posture ? STAND : posture;
  }
  /** Space: one posture up. */
  up() { if (this.want) this.want = this.want - 1 as Posture; }
  stand() { this.want = STAND; }
  reset() {
    this.want = STAND;
    this.at = this.shown = this.slope = 0;
    this.planted = false;
    if (this.body?.isValid() && this.rapier) this.shape(this.body, 0, this.rapier);
    this.body = undefined;
    this.shaped = "";
  }

  /** Metres per second. The standing pace gives way on the way down. `back`: feet first. */
  pace(standing: number, back = false) {
    if (this.at > 1 && this.at < PRONE) return 0;
    if (this.at >= PRONE) return this.planted ? 0 : (back ? BACK_PACE : CRAWL_PACE) * this.size;
    return lerp(standing, Math.min(standing, KNEEL_PACE * this.size), smoothstep(this.at, 0, .6));
  }

  step(dt: number, site: Site) {
    const { body } = site;
    if (this.body !== body) {
      this.body = body;
      this.standing = undefined;
      this.shaped = "";
    }
    this.support = site.support;
    if (!this.low) return;
    this.loose = site.grounded ? 0 : this.loose + dt;
    if (this.loose > FALL_AFTER) this.want = STAND;

    let target: number = this.want;
    if (target > this.at && this.at <= KNEEL && target === PRONE && this.at + dt * DROP >= KNEEL && !this.canLie(site)) {
      target = this.want = KNEEL;
    }
    if (target < this.at) {
      // Something overhead: stay down until there is room, then get up by itself.
      const next = this.at > KNEEL ? KNEEL : STAND;
      if (this.free !== next && !this.fits(site, next)) target = this.at;
      else this.free = next;
    } else this.free = -1;
    const rate = this.at > KNEEL || (this.at === KNEEL && target > KNEEL) ? LIE : target > this.at ? DROP : RISE;
    const before = this.at;
    this.at = target > before ? Math.min(target, before + dt * rate) : Math.max(target, before - dt * rate);
    // Each posture has its own pace and its own check of the room above.
    if ((before - KNEEL) * (this.at - KNEEL) < 0) this.at = KNEEL;

    if (this.at > KNEEL) this.slope += (this.measureSlope(site) - this.slope) * (1 - Math.exp(-10 * dt));
    else this.slope = 0;
    this.rapier = site.physics.rapier;
    this.shape(body, site.yaw, this.rapier);
  }

  private shape(body: RigidBody, yaw: number, rapier: Site["physics"]["rapier"]) {
    const collider = body.collider(0);
    if (!collider) return;
    if (!this.standing) {
      this.standing = { half: collider.halfHeight(), radius: collider.radius(),
        y: collider.translation().y - body.translation().y, mass: collider.mass() };
    }
    const s = this.standing, size = this.size;
    const prone = this.at > 1.5, kneel = !prone && this.at > .5;
    const key = prone ? "prone" : kneel ? "kneel" : "stand";
    if (key !== this.shaped) {
      this.shaped = key;
      const { half, radius, y } = prone ? { half: LYING.half * size, radius: LYING.radius * size, y: 0 }
        : kneel ? this.kneeling() : s;
      // Not setHalfHeight: Rapier would keep the old shape for the casts that read it.
      collider.setShape(new rapier.Capsule(half, radius));
      collider.setMass(s.mass);
      if (!prone) {
        collider.setTranslationWrtParent({ x: 0, y, z: 0 });
        collider.setRotationWrtParent(UPRIGHT);
      }
    }
    if (!prone) return;
    // Lie along the heading and along the slope.
    turn.setFromAxisAngle(UP, yaw).multiply(pitch.setFromAxisAngle(RIGHT, Math.PI / 2 - Math.atan(this.slope)));
    offset.set(0, LYING.along * size, 0).applyQuaternion(turn);
    offset.y += (LYING.radius + LYING.gap) * size - this.support;
    collider.setTranslationWrtParent(offset);
    collider.setRotationWrtParent(turn);
  }

  /** The same bottom as standing, a lower top. */
  private kneeling() {
    const { half, radius, y } = this.standing!;
    const bottom = y - half - radius, top = 2 * this.support * KNEEL_TOP - this.support;
    const inside = Math.max(.02, (top - bottom) / 2 - radius);
    return { half: inside, radius, y: bottom + radius + inside };
  }

  /** Is there room for the body in a higher posture? */
  private fits({ physics: { world, rapier }, filter, body }: Site, posture: Posture) {
    if (!this.standing) return true;
    const { half, radius, y } = posture === STAND ? this.standing : this.kneeling();
    const at = body.translation();
    return !world.intersectionWithShape({ x: at.x, y: at.y + y + .03, z: at.z }, UPRIGHT,
      new rapier.Capsule(half, radius * .85), undefined, filter, undefined, body);
  }

  private canLie({ physics: { world, rapier }, filter, body, yaw }: Site) {
    const at = body.translation(), reach = 1.2 * this.size;
    const free = [1, -1].map(way => world.castRay(new rapier.Ray({ x: at.x, y: at.y - this.support + .3 * this.size, z: at.z },
      { x: Math.sin(yaw) * way, y: 0, z: Math.cos(yaw) * way }), reach, true, undefined, filter, undefined, body)?.timeOfImpact ?? reach);
    return free[0] + free[1] >= ROOM * this.size;
  }

  private measureSlope({ physics: { world, rapier }, filter, body, yaw }: Site) {
    const at = body.translation(), arm = .5 * this.size, from = .5;
    const [front, back] = [1, -1].map(way => {
      const hit = world.castRay(new rapier.Ray({ x: at.x + Math.sin(yaw) * arm * way, y: at.y - this.support + from, z: at.z + Math.cos(yaw) * arm * way },
        { x: 0, y: -1, z: 0 }), 1.2, true, undefined, filter, undefined, body);
      return hit && from - hit.timeOfImpact;
    });
    if (front == null || back == null) return this.slope;
    return clamp((front - back) / (2 * arm), -.7, .7);
  }

  /** The picture runs on its own clock, close to the physics. */
  show(dt: number) {
    const step = dt * 2;
    this.shown = clamp(this.at, this.shown - step, this.shown + step);
    if (Math.abs(this.shown - this.at) > .3) this.shown = this.at;
    return this.shown;
  }
}

/** The player's own. Input, weapon and scene share it, like the rifle's state. */
export const stance = new Stance();
