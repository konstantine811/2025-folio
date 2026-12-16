import { MathUtils, Spherical, Vector3, type Camera } from "three";
import { portal } from "../deck/deck-layout";
import type { Destination } from "../ship/expedition";

const centre = new Vector3().fromArray(portal);
const ease = MathUtils.smootherstep;
const duration = 2.85;

// One render clock for the camera, the travelling edge, the ring and the
// particles. A slow frame during import must not skip the silhouette.
export class Crossing {
  time = 0;
  private readonly eye = new Vector3();
  private readonly initial = new Spherical(0);
  private readonly shot = new Spherical();
  private readonly focus = new Vector3();
  private module?: Promise<unknown>;
  private finish!: () => void;
  readonly crossed = new Promise<void>(resolve => { this.finish = resolve; });
  readonly zone: Destination;

  constructor(zone: Destination) {
    this.zone = zone;
  }

  load() {
    // EntryModel always streams during the dissolve. Cubic Worlds also
    // preloads the whole prop library at module scope, so keep that burst
    // of GLTF decodes off the animation's main thread until the cut.
    return this.module ??= this.zone.importOnArrival
      ? this.crossed.then(() => this.zone.load())
      : this.zone.load();
  }

  advance(delta: number) {
    if (this.time >= duration) return;
    this.time = Math.min(duration, this.time + Math.min(.065, delta));
    if (this.time === duration) this.finish();
  }

  get pulse() {
    return MathUtils.smoothstep(this.time, 0, .85) * (1 - ease(this.time, 1.94, duration));
  }

  get dive() {
    return ease(this.time, 1.48, duration);
  }

  // Transition from the actual clipped orbit. The normal deck probe still
  // guards the shot, including when the player arrived facing sideways.
  frame(camera: Camera, target: Vector3) {
    if (!this.initial.radius) this.initial.setFromVector3(this.eye.sub(target));
    const portrait = Math.max(1, camera.projectionMatrix.elements[0] / 2.65);
    const gather = MathUtils.smoothstep(this.time, 0, .78);
    const dive = this.dive;
    this.focus.set(target.x * .68, target.y - .35, target.z).lerp(centre, dive);
    this.eye.set(.86 + target.x * .56, target.y + .19, Math.max(13.55, target.z - 3.42 * portrait));
    this.eye.lerp(centre, dive);
    this.eye.z -= .92 * dive;
    this.shot.setFromVector3(this.eye.sub(this.focus));
    const turn = this.shot.theta - this.initial.theta;
    this.shot.theta = this.initial.theta + gather * Math.atan2(Math.sin(turn), Math.cos(turn));
    this.shot.phi = MathUtils.lerp(this.initial.phi, this.shot.phi, gather);
    this.shot.radius = MathUtils.lerp(this.initial.radius, this.shot.radius, gather);
    target.lerp(this.focus, gather);
    camera.position.setFromSpherical(this.shot).add(target);
  }

  startAt(camera: Camera) {
    this.eye.copy(camera.position);
  }
}
