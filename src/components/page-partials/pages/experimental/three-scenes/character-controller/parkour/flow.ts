import { MathUtils, Vector3, type Vector3Like } from "three";
import { CarriedBody } from "./carried-body";
import type { ObstacleQuery } from "./obstacle";
import { FlowPose, type FlowAction } from "./flow-pose";
import { beside, ENTRY_REACH, entryWall, floorNear, highEdge, roomToRise, upcomingWall, type Wall, type Side } from "./flow-surfaces";

const { clamp, lerp, smoothstep } = MathUtils;
const FAST = 6.55, CONTACT = .64, RUN_TIME = 2.85;
const PUSH_TIME = .46, PUSH_SPEED = 1.1;
const v = new Vector3();
const sprintWeight = (speed: number) => smoothstep(speed, 4.35, 6.15);
type Input = {
  yaw: number; sprint: boolean; grounded: boolean; jump: boolean; back: boolean;
  sideways: number;
  /** Another move has priority, or the player is crouched. */
  free: boolean;
};
type ReturnPoint = { x: number; y: number; z: number; yaw: number };

/** A run is acquired on a fresh jump. After a kick only the opposite wall can
 * take the feet until the next landing. No level-specific wall IDs. */
export class ParkourFlow extends FlowPose {
  allowed = false;
  reduceMotion = false;
  retry?: (at: Vector3Like, grounded: boolean, requested?: boolean) => ReturnPoint | undefined;
  retryRequested = false;
  boost = 0;
  roll = 0;
  pull = 0;
  drop = 0;
  private readonly carried = new CarriedBody();
  private restoreShape?: () => void;
  private ready = false;
  private queued?: "slide" | "dive";
  private locked?: Side;
  private approach?: { side: Side; yaw: number; remaining: number };
  private landingTime = -1;
  private reverse = false;
  private base = 0;
  private lifted = 0;
  private airborne = 0;
  private speed = 0;
  private rush = 0;
  private initialFrame = 0;
  private lowView = 0;

  get active() { return !!this.action; }
  get pendingWall() { return !!this.approach; }
  get cameraYaw() { return this.yaw - (this.reverse ? Math.PI : 0); }
  get following() { return this.action === "wall" || this.action === "push" || this.action === "flip"; }

  requestSlide(dive: boolean) {
    if (this.active) return true;
    if (!this.ready || !this.allowed) return false;
    this.queued = dive ? "dive" : "slide";
    return true;
  }

  private play(action: FlowAction, from = 0) {
    this.approach = undefined;
    this.transition();
    this.action = action;
    this.frame = this.initialFrame = from;
    this.elapsed = 0;
    this.ready = false;
  }

  private attach(site: ObstacleQuery, wall: Wall, transfer = false) {
    this.play("wall", transfer ? 5 : 0);
    this.side = this.locked = wall.side;
    this.landingTime = -1;
    this.wallDistance = wall.distance;
    this.yaw = wall.yaw;
    this.lifted = site.at.y;
    this.wallY = this.base + .82;
    this.speed = FAST;
  }

  private release(site: ObstacleQuery, flip: boolean) {
    this.play(flip ? "flip" : "push", flip ? 12 : 11);
    this.lifted = site.at.y;
  }

  private finish() {
    this.transition();
    this.restoreShape?.();
    this.restoreShape = undefined;
    this.carried.release();
    this.action = this.edge = undefined;
    this.mix = 0;
  }

  /** A short, live Rapier capsule rather than letting the recording phase through a gate. */
  private lower({ physics: { rapier }, body, support }: ObstacleQuery) {
    const collider = body.collider(0), mass = collider.mass();
    const half = collider.halfHeight(), radius = collider.radius();
    const y = collider.translation().y - body.translation().y;
    const shape = (h: number, r: number, offset: number) => {
      collider.setShape(new rapier.Capsule(h, r));
      collider.setMass(mass);
      collider.setTranslationWrtParent({ x: 0, y: offset, z: 0 });
    };
    shape(.09, .27, .44 - support);
    this.restoreShape = () => { if (body.isValid() && collider.isValid()) shape(half, radius, y); };
  }

  private drive(site: ObstacleQuery, dt: number, forward: number, across: number, y: number) {
    const dx = Math.sin(this.yaw), dz = Math.cos(this.yaw);
    const hold = -site.physics.world.gravity.y * site.body.gravityScale() * dt * .6;
    site.body.setLinvel({ x: dx * forward + dz * across, z: dz * forward - dx * across,
      y: clamp((y - site.at.y) / dt, -10, 8) + hold }, true);
    return this.yaw;
  }

  private slide(site: ObstacleQuery, dt: number, input: Input) {
    const dive = this.action === "dive", low = dive ? 21 : 19;
    const ground = floorNear(site, .32);
    if (ground === undefined) { this.finish(); return; }
    const next = this.frame + dt * (dive ? 38 : 34);
    const blocked = next >= low && !!this.restoreShape && !roomToRise(site, this.yaw);
    this.frame = blocked ? low : next;
    if (this.frame >= 6 && this.frame < low && !this.restoreShape) this.lower(site);
    // The rear camera enters the tunnel later than the player. Let it pass
    // under the lintel too, before lifting the view back to standing height.
    if (blocked) this.lowView = 5;
    if (this.frame > low && !blocked) {
      this.restoreShape?.();
      this.restoreShape = undefined;
    }
    if (this.frame >= (dive ? 58 : 42)) { this.finish(); return; }
    const pace = lerp(this.speed, dive ? 2.6 : 4.6, smoothstep(this.frame, 4, low + 6));
    // A player under a long roof can back out, even after hitting a dead end.
    const backingOut = this.reverse ? !input.back && input.sprint : input.back;
    return this.drive(site, dt, blocked && backingOut ? -3 : pace, 0, ground + site.support);
  }

  private climb(site: ObstacleQuery, dt: number, input: Input) {
    if (!this.carried.followed) { this.cancel(); return; }
    const { face, height, origin, dir, feet } = this.edge!;
    if (this.frame >= 54) {
      this.carried.release(v.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(input.sprint ? this.speed : 0));
      this.finish();
      return;
    }
    this.frame = Math.min(54, this.frame + dt * 36);
    const clip = this.motions!.climb, start = clip.hips(this.initialFrame / 30, v).z;
    const { y, z } = clip.hips(this.frame / 30, v);
    const rise = y * this.scale + (height - 2.4 * this.scale) * smoothstep(this.frame, 11, 21);
    // Line up with the lip at source z=3.06. Move on past it only when both knees clear it.
    const approach = face + (start - 3.06) * this.scale;
    const along = Math.max(0, face + (z - 3.06) * this.scale -
      approach * (1 - smoothstep(this.frame, this.initialFrame, this.fromWall ? 25 : 17)));
    const exit = smoothstep(this.frame, 42, 54);
    v.copy(origin).addScaledVector(dir, along + .36 * exit);
    v.y = feet + site.support + lerp(rise - .94 * this.scale, height, exit);
    if (this.fromWall) {
      // Move along the wall into the hand plant, then turn back down the runway.
      const trail = -.88 * (1 - smoothstep(this.elapsed, 0, .18)) + .68 * exit;
      v.x += trail * Math.sin(this.yaw);
      v.z += trail * Math.cos(this.yaw);
      v.y = lerp(this.lifted, v.y, smoothstep(this.elapsed, 0, .14));
    }
    this.carried.move(v, dt);
    return this.yaw;
  }

  // A long run-up becomes a long overlap with the landing on the way back.
  // Only leave early if both the current stride and the landing have support.
  private canLand(site: ObstacleQuery, dt: number) {
    if (floorNear(site, 2) === undefined) {
      this.landingTime = 0;
      return false;
    }
    if (this.landingTime < 0) return false;
    this.landingTime += dt;
    if (this.landingTime <= .2) return false;
    const dx = Math.sin(this.yaw), dz = Math.cos(this.yaw);
    const at = v.copy(site.at);
    at.x += (dx * this.speed - dz * this.side * PUSH_SPEED) * PUSH_TIME;
    at.z += (dz * this.speed + dx * this.side * PUSH_SPEED) * PUSH_TIME;
    return floorNear({ ...site, at }, 2) !== undefined;
  }

  private wall(site: ObstacleQuery, dt: number, input: Input) {
    const wall = beside(site, this.yaw, this.side, this.elapsed < .2 ? ENTRY_REACH : undefined);
    if (input.jump && this.elapsed > .12) {
      if (wall && input.sideways === this.side && this.elapsed > .3) {
        const at = v.set(site.at.x + .88 * Math.sin(this.yaw), this.base, site.at.z + .88 * Math.cos(this.yaw));
        const edge = highEdge({ ...site, at }, this.yaw + this.side * Math.PI / 2);
        if (edge) {
          this.edge = edge;
          this.fromWall = true;
          this.lifted = site.at.y;
          this.play("climb", 17);
          this.carried.take(site.body);
          return this.climb(site, dt, input);
        }
      }
      this.release(site, true);
    } else if (!wall || !input.sprint || this.elapsed > RUN_TIME || this.canLand(site, dt)) this.release(site, false);
    else {
      const turn = wall.yaw - this.yaw;
      this.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-24 * dt));
      this.wallDistance = wall.distance;
      this.frame = this.initialFrame + this.elapsed * 32;
      this.phase = this.frame % 32;
      const across = this.side * clamp((wall.distance - CONTACT) * 13, -3.2, 3.2);
      const y = lerp(this.lifted, this.wallY, 1 - (1 - Math.min(1, this.elapsed / .44)) ** 2)
        - .44 * smoothstep(this.elapsed, 1.6, RUN_TIME);
      if (this.elapsed > .36 && Math.hypot(site.body.linvel().x, site.body.linvel().z) < 1.3) {
        this.finish();
        return;
      }
      return this.drive(site, dt, this.speed, across, y);
    }
    return this.flight(site, dt, input);
  }

  private flight(site: ObstacleQuery, dt: number, input: Input) {
    const flip = this.action === "flip", duration = flip ? .68 : PUSH_TIME;
    const t = Math.min(1, this.elapsed / duration);
    this.frame = lerp(this.initialFrame, flip ? 39 : 33, flip ? Math.min(1, t * 1.18) : t);
    const opposite = this.side === 1 ? -1 : 1;
    if (flip && t > .69 && input.sprint) {
      const next = beside(site, this.yaw, opposite, 1.05);
      if (next) {
        this.attach(site, next, true);
        return this.yaw;
      }
    }
    const ground = t > .38 ? floorNear(site, 1.8) : undefined;
    const end = ground !== undefined ? ground + site.support : this.base;
    const y = lerp(this.lifted, end, t * t) + (flip ? 3.8 : .96) * t * (1 - t);
    if (t === 1) {
      this.finish();
      return;
    }
    const kick = flip ? 4.45 : PUSH_SPEED;
    return this.drive(site, dt, this.speed, -this.side * kick, y);
  }

  /** Once per fixed step. An absent heading leaves velocity and jumps to normal locomotion. */
  step(dt: number, site: ObstacleQuery, input: Input): number | undefined {
    const vel = site.body.linvel(), speed = Math.hypot(vel.x, vel.z);
    this.at.copy(site.at);
    this.lowView = Math.max(0, this.lowView - dt * Math.max(2, speed));
    const canRun = this.allowed && input.free && input.sprint && !!this.motions && !!this.scale;
    this.ready = canRun && input.grounded && speed > 2.6 && !this.active;
    // Sample the capsule even during a slide or a wall transfer. A blocked
    // slide can last indefinitely and should lose the sense of speed.
    const travelling = this.active ? this.action !== "climb" : canRun;
    this.rush = travelling ? sprintWeight(speed) : 0;
    this.phase = (this.phase + dt * speed / .204) % 32;
    this.airborne = input.grounded ? 0 : this.airborne + dt;
    if (!this.active) {
      if (input.grounded) this.locked = undefined;
      this.boost = this.ready ? Math.min(1, this.boost + dt * 1.5) : 0;
      this.mix = this.ready ? this.rush : 0;
      const queued = this.queued;
      this.queued = undefined;
      this.speed = Math.max(5.5, speed);
      this.yaw = input.yaw;
      this.reverse = input.back;
      const entry = this.approach;
      if (entry) {
        entry.remaining -= dt;
        if (!canRun || speed < 2.3 || entry.remaining <= 0 || Math.cos(entry.yaw - input.yaw) < .87) {
          this.approach = undefined;
        }
      }
      if (queued && input.free && this.allowed && input.grounded) {
        this.play(queued);
      } else if (this.approach) {
        const wall = beside(site, input.yaw, this.approach.side, ENTRY_REACH);
        if (wall) this.attach(site, wall);
      } else if (input.jump && canRun && speed > 2.3 && this.airborne < .44) {
        this.base = site.at.y;
        const edge = input.grounded && highEdge(site, input.yaw);
        if (edge) {
          this.edge = edge;
          this.fromWall = false;
          this.play("climb", clamp((3.06 - edge.face / this.scale) * 6.35, 0, 14));
          this.carried.take(site.body);
        } else {
          const nearest = entryWall(site, input.yaw, this.locked);
          if (nearest) this.attach(site, nearest);
          else if (input.grounded) {
            const side = upcomingWall(site, input.yaw, speed);
            if (side) this.approach = { side, yaw: input.yaw, remaining: .5 };
          }
        }
      }
    }
    if (!this.active) return;
    this.elapsed += dt;
    switch (this.action) {
      case "wall": return this.wall(site, dt, input);
      case "flip": case "push": return this.flight(site, dt, input);
      case "climb": return this.climb(site, dt, input);
      case "dive": case "slide": return this.slide(site, dt, input);
    }
  }

  get multiplier() { return 1 + .49 * this.boost; }

  show(dt: number) {
    super.show(dt);
    const side = this.action === "wall" ? this.side * (this.reverse ? -1 : 1) : 0;
    this.roll = MathUtils.damp(this.roll, this.reduceMotion ? 0 : side * .14, 8, dt);
    this.pull = this.reduceMotion || !this.allowed ? 0 : MathUtils.damp(this.pull, this.rush, 7, dt);
    if (this.pull < .002) this.pull = 0;
    this.drop = MathUtils.damp(this.drop, this.restoreShape || this.lowView > 0 ? .91 : 0, 13, dt);
  }
  rest(flight?: Vector3Like) {
    this.approach = undefined;
    this.ready = false;
    this.queued = undefined;
    this.boost = this.mix = 0;
    // A gap jump takes over the pose but may still carry sprint momentum.
    this.rush = flight ? sprintWeight(Math.hypot(flight.x, flight.z)) : 0;
  }
  cancel() {
    this.finish();
    super.cancel();
    this.rest();
    this.locked = undefined;
    this.retryRequested = false;
    this.roll = this.pull = this.drop = this.airborne = this.lowView = 0;
  }
}
