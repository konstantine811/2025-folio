import { Vector3, type Camera } from "three";

/**
 * Third-person camera recoil, layered on top of a follow camera.
 *
 * - Kick: each round gives the view an upward (and slightly sideways)
 *   velocity on a critically damped spring, so it snaps up and settles back
 *   without overshoot, instead of jumping by a fixed angle.
 * - Shake: "trauma" (Eiserloh, GDC 2016) rises per round, falls linearly, and
 *   drives smooth value noise by trauma², so single shots barely shake and only
 *   a long burst builds up. No high-frequency sine jitter.
 * - Push: a centimetre or two back along the view, on the same kind of spring.
 *
 * Rotation is re-aimed by the follow camera every frame, so it never builds
 * up. The position is carried into the follow camera's smoothing, so `undo`
 * takes it back out before that camera runs.
 */
export const RECOIL = {
  /** spring frequency (Hz) of the kick and the push */
  spring: 4,
  /** upward kick per round, as the spring's peak angle (rad) */
  kick: { aimed: 0.0045, hip: 0.007 },
  /** sideways kick as a share of the upward one, random sign */
  sideways: 0.35,
  /** peak push back per round (m) */
  push: { aimed: 0.012, hip: 0.02 },
  /** caps of the summed spring offsets, so a long burst cannot climb away */
  maxKick: 0.012,
  maxPush: 0.035,
  /** per round, cap, and linear fall: at 8 rounds/s a burst builds over ~1 s */
  trauma: { aimed: 0.12, hip: 0.18, max: 0.6, fallPerSecond: 0.7 },
  /** shake at trauma 1 (rad) and the noise frequency (Hz) */
  shake: { pitch: 0.006, yaw: 0.006, roll: 0.01, frequency: 14 },
};

/** smooth 1D value noise in [-1, 1] */
function noise(seed: number, t: number) {
  const i = Math.floor(t);
  const f = t - i;
  const hash = (n: number) => {
    const x = Math.sin((n + seed * 101.7) * 127.1) * 43758.5453;
    return (x - Math.floor(x)) * 2 - 1;
  };
  const s = f * f * (3 - 2 * f);
  return hash(i) * (1 - s) + hash(i + 1) * s;
}

type Spring = { x: number; v: number };

function stepSpring(s: Spring, omega: number, dt: number) {
  // critically damped: x'' = -ω²x - 2ωx'
  s.v += (-omega * omega * s.x - 2 * omega * s.v) * dt;
  s.x += s.v * dt;
}

const back = new Vector3();

export class CameraRecoil {
  readonly pitch: Spring = { x: 0, v: 0 };
  readonly yaw: Spring = { x: 0, v: 0 };
  readonly push: Spring = { x: 0, v: 0 };
  private readonly dip: Spring = { x: 0, v: 0 };
  private readonly roll: Spring = { x: 0, v: 0 };
  trauma = 0;
  /** Share of the kick that a braced body lets through. */
  brace = 1;
  private time = 0;
  private applied = new Vector3();

  /** One round: an impulse whose spring peaks at the configured angle. */
  fire(aimed: boolean) {
    const omega = 2 * Math.PI * RECOIL.spring;
    // a critically damped spring hit with velocity v peaks at v / (ω·e)
    const impulse = omega * Math.E;
    const kick = (aimed ? RECOIL.kick.aimed : RECOIL.kick.hip) * this.brace;
    if (this.pitch.x < RECOIL.maxKick) this.pitch.v += kick * impulse;
    this.yaw.v += kick * RECOIL.sideways * (Math.random() < 0.5 ? -1 : 1) * impulse;
    if (this.push.x < RECOIL.maxPush) this.push.v += (aimed ? RECOIL.push.aimed : RECOIL.push.hip) * this.brace * impulse;
    const t = RECOIL.trauma;
    this.trauma = Math.min(t.max, this.trauma + (aimed ? t.aimed : t.hip) * this.brace);
  }

  /** A single short pulse along the cut. No random gun shake or climb. */
  blade(force:number, side:number) {
    const impulse = 2*Math.PI*RECOIL.spring*Math.E*force;
    this.push.v += .023*impulse;
    this.dip.v += (side ? .006 : .012)*impulse;
    this.roll.v += side*.009*impulse;
  }

  /** The leaping strike lands: the view drops and trembles for a moment. */
  slam(weight = 0) {
    this.dip.v += (.03+.012*weight)*2*Math.PI*RECOIL.spring*Math.E;
    this.trauma = Math.max(this.trauma,.62+.2*weight);
  }

  /** Incoming hits have a separate downward kick and bank away from
   * the attacker. Never feed them into the weapon's upward spring. */
  hurt(bearing: number | null, damage: number) {
    const side = bearing === null ? 0 : Math.sin(bearing);
    const impulse = Math.min(1.8, 0.74 + damage * 0.034) * 2 * Math.PI * RECOIL.spring * Math.E;
    this.dip.v += 0.022 * impulse;
    this.roll.v += 0.036 * side * impulse;
  }

  update(delta: number) {
    const dt = Math.min(delta, 0.05);
    this.time += dt;
    const omega = 2 * Math.PI * RECOIL.spring;
    // substeps keep the explicit spring stable at low frame rates
    const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
    for (let i = 0; i < steps; i++) {
      stepSpring(this.pitch, omega, dt / steps);
      stepSpring(this.yaw, omega, dt / steps);
      stepSpring(this.push, omega, dt / steps);
      stepSpring(this.dip, omega, dt / steps);
      stepSpring(this.roll, omega, dt / steps);
    }
    this.trauma = Math.max(0, this.trauma - RECOIL.trauma.fallPerSecond * dt);
  }

  get active() {
    return this.trauma > 0 || Math.abs(this.dip.x) + Math.abs(this.roll.x) > 1e-6
      || Math.abs(this.pitch.x) + Math.abs(this.yaw.x) + Math.abs(this.push.x) > 1e-6
      || Math.abs(this.pitch.v) + Math.abs(this.push.v) > 1e-5;
  }

  /** The offsets as rotation (rad) and push (m), for tests and debugging. */
  offsets() {
    const shake = this.trauma * this.trauma;
    const t = this.time * RECOIL.shake.frequency;
    return {
      pitch: this.pitch.x - Math.min(0.037, this.dip.x) + noise(1, t) * shake * RECOIL.shake.pitch,
      yaw: this.yaw.x + noise(2, t) * shake * RECOIL.shake.yaw,
      roll: Math.max(-0.055, Math.min(0.055, this.roll.x)) + noise(3, t) * shake * RECOIL.shake.roll,
      push: this.push.x,
    };
  }

  /** Take back last frame's push. Run before the follow camera. */
  undo(camera: Camera) {
    camera.position.sub(this.applied);
    this.applied.set(0, 0, 0);
  }

  /** Apply on top of the follow camera's pose. Run after it. */
  apply(camera: Camera) {
    if (!this.active) return;
    const o = this.offsets();
    camera.getWorldDirection(back).multiplyScalar(-o.push);
    camera.position.add(back);
    this.applied.copy(back);
    camera.rotateX(o.pitch);
    camera.rotateY(o.yaw);
    camera.rotateZ(o.roll);
  }

  reset() {
    this.pitch.x = this.pitch.v = this.yaw.x = this.yaw.v = this.push.x = this.push.v = 0;
    this.dip.x = this.dip.v = this.roll.x = this.roll.v = 0;
    this.trauma = 0;
    this.applied.set(0, 0, 0);
  }
}
