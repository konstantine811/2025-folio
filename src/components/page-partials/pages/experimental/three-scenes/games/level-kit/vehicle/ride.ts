import type { Collider, RigidBody, World } from "@dimforge/rapier3d-compat";
import type RAPIER from "@dimforge/rapier3d-compat";
import { Euler, MathUtils, Quaternion, Vector3, type Camera, type Object3D } from "three";
import { create } from "zustand";
import type { Motion, Recorded } from "../../../character-controller/parkour/recorded";
import { groups, LAYER, SCENERY_GROUPS, SCENERY_QUERY } from "../physics-layers";
import { TRUCK, TruckDrive, type Pedals } from "./truck-drive";

const { sin, cos, PI, min, max, abs, hypot, atan2 } = Math;
const ease = (from: number, to: number, t: number) => MathUtils.smoothstep(t, from, to);
const wrap = (a: number) => atan2(sin(a), cos(a));

/** A car under way is no scenery: the camera and the wheels look through it. */
const MOVING = groups(LAYER.enemy, [LAYER.scenery, LAYER.enemy]);
/** Seconds from the ground beside the door to the hands on the wheel. */
export const BOARDING = 1.9;
/** The driver's hip joint in the truck, and how high it is over the soles of somebody standing. */
const SEAT = new Vector3(.47, .97, .13), STANDING = .96;
const STEP = { x: 1.5, z: .08 };
const WHEEL = { at: new Vector3(.472, 1.253, .74), rim: .25, up: new Vector3(0, .563, .826), face: new Vector3(0, .826, -.563) };
/** Radians: the steering wheel at full lock, and an open door. */
const LOCK = .75, OPEN = 1.15;

/** `near`: the truck whose door the hero stands at. */
export const useRide = create<{ near?: string; phase: "out" | "in" | "drive" | "exit"; still: boolean }>(() => ({ phase: "out", still: true }));

export type Seat = { x: number; y: number; z: number; yaw: number; walking: boolean };
export type Vehicle = { id: string; group: Object3D; body: RigidBody; world: World; rapier: typeof RAPIER; drive?: TruckDrive; rest: number };

/** One truck at a time has a driver. This is the way in, the seat, and the way out, which is the way in played back. */
export class Ride implements Recorded<"sit"> {
  truck?: Vehicle;
  motions?: Record<"sit", Motion>;
  scale = 0;
  layers = [{ name: "sit" as const, time: 0, weight: 1 }];
  /** 1 at the driver's door, -1 at the other one. */
  private side = 1;
  /** Seconds on the way in. */
  time = 0;
  private walk?: { x: number; z: number; yaw: number; t: number; length: number };
  private at: Seat = { x: 0, y: 0, z: 0, yaw: 0, walking: false };
  /** The ground beside the door, over the ground under the truck. */
  private step = 0;
  private turned?: { yaw: number; pivot: number };
  private idle = 0;

  /** Where the hero looked before the door opened. */
  facing = 0;
  get active() { return !!this.truck; }
  get speed() { return this.truck?.drive?.speed ?? 0; }

  /** The door of the truck that somebody at `p` (the middle of the body) can take. */
  door(group: Object3D, p: { x: number; y: number; z: number }) {
    const { x, y, z } = group.worldToLocal(v.set(p.x, p.y, p.z));
    return abs(y - .9) < .9 && z > -.75 && z < 1.35 && abs(x) > .7 && abs(x) < 2 ? Math.sign(x) : 0;
  }

  enter(truck: Vehicle, p: { x: number; y: number; z: number }, yaw: number) {
    if (this.truck) return;
    this.side = this.door(truck.group, p) || 1;
    this.truck = truck;
    this.time = 0;
    this.turned = undefined;
    this.wake(truck);
    for (let i = 0; i < truck.body.numColliders(); i++) truck.body.collider(i).setCollisionGroups(MOVING);
    truck.drive ??= new TruckDrive(truck.world, truck.body);
    truck.rest = 0;
    this.pose();
    this.level();
    const to = this.beside(this.side);
    this.walk = { x: p.x, z: p.z, yaw, t: 0, length: MathUtils.clamp(hypot(to.x - p.x, to.z - p.z) / 1.9, .12, 1) };
    Object.assign(this.at, { x: p.x, y: p.y, z: p.z, yaw, walking: true });
    useRide.setState({ phase: "in", near: undefined });
  }

  leave() {
    if (useRide.getState().phase === "drive") useRide.setState({ phase: "exit" });
  }

  /** Before every step of the world, for the truck with the driver. */
  drive(dt: number, pedals: Pedals) {
    const truck = this.truck, { phase } = useRide.getState();
    if (!truck) return;
    this.wake(truck);
    truck.drive!.step(dt, phase === "drive" ? pedals : undefined, undefined, SCENERY_QUERY);
    this.pose();
    const still = abs(this.speed) < .7;
    if (phase === "in") {
      if (this.walk && (this.walk.t += dt) >= this.walk.length) this.walk = undefined;
      if (!this.walk && (this.time = min(BOARDING, this.time + dt)) === BOARDING) useRide.setState({ phase: "drive" });
    } else if (phase === "exit") {
      // It has to stand before the door opens.
      if (this.time === BOARDING && still) {
        this.side = [1, -1].find(side => this.free(this.beside(side))) ?? 1;
        this.level();
      }
      if (this.time < BOARDING || still) this.time = max(0, this.time - dt);
      if (!this.time) return this.out();
    } else if (still !== useRide.getState().still) useRide.setState({ still });
    this.place(dt);
  }

  /** The body of the driver in this step, while it belongs to the truck. */
  seat = (yaw: number) => {
    if (this.truck) return this.at;
    this.facing = yaw;
  };

  /** Gone with the level, or dead at the wheel. */
  drop() {
    if (!this.truck) return;
    this.time = 0;
    this.out();
  }

  /** Steps down, and the truck stays where it stopped once its springs are quiet. */
  settle(truck: Vehicle, dt: number) {
    if (!truck.drive || truck === this.truck) return;
    this.wake(truck);
    truck.drive.step(dt, undefined, undefined, SCENERY_QUERY);
    truck.rest = abs(truck.drive.speed) < .08 ? truck.rest + dt : 0;
    if (truck.rest > 1) this.park(truck);
  }

  /** The physics of the scene may have rendered anew and made the body a fixed one again. */
  private wake({ body, rapier }: Vehicle) {
    if (!body.isDynamic()) body.setBodyType(rapier.RigidBodyType.Dynamic, true);
  }

  private park(truck: Vehicle) {
    truck.drive?.dispose();
    truck.drive = undefined;
    truck.body.setBodyType(truck.rapier.RigidBodyType.Fixed, false);
  }

  private out() {
    const { truck } = this;
    if (!truck) return;
    for (let i = 0; i < truck.body.numColliders(); i++) truck.body.collider(i).setCollisionGroups(SCENERY_GROUPS);
    this.truck = undefined;
    truck.rest = 0;
    useRide.setState({ phase: "out", still: true });
  }

  private others = (c: Collider) => c.parent()?.handle !== this.truck?.body.handle;
  private pose() {
    const { body } = this.truck!, { x, y, z } = body.translation(), r = body.rotation();
    origin.set(x, y, z);
    frame.set(r.x, r.y, r.z, r.w);
    heading = new Euler().setFromQuaternion(frame, "YXZ").y;
  }
  private beside(side: number) {
    return new Vector3(side * STEP.x, 0, STEP.z).applyQuaternion(frame).add(origin);
  }
  /** Height of the ground under `p`, close to the height it has. */
  private floor(p: Vector3) {
    const { world, rapier } = this.truck!;
    const hit = world.castRay(new rapier.Ray({ x: p.x, y: p.y + 1.3, z: p.z }, { x: 0, y: -1, z: 0 }), 3.5, true, undefined, SCENERY_QUERY, undefined, undefined, this.others);
    return hit ? p.y + 1.3 - hit.timeOfImpact : undefined;
  }
  private level() {
    const p = this.beside(this.side);
    this.step = MathUtils.clamp((this.floor(p) ?? p.y) - p.y, -.5, .5);
  }
  private free(p: Vector3) {
    const { world, rapier } = this.truck!, y = this.floor(p);
    return y !== undefined && abs(y - p.y) < .9
      && !world.intersectionWithShape({ x: p.x, y: y + 1, z: p.z }, { x: 0, y: 0, z: 0, w: 1 }, new rapier.Capsule(.45, .28), undefined, SCENERY_QUERY, undefined, undefined, this.others);
  }

  /** Where the capsule is carried. Its middle stands .89 over the soles. */
  private place(dt: number) {
    const { at, walk, side } = this, t = this.time, inside = ease(.45, 1.15, t);
    v.set(MathUtils.lerp(side * STEP.x, SEAT.x, inside), MathUtils.lerp(this.step, SEAT.y - STANDING, inside), MathUtils.lerp(STEP.z, SEAT.z, inside)).applyQuaternion(frame).add(origin);
    // Steps up to the seat with the face to it, then turns to the road.
    const yaw = heading - side * 1.05 * (1 - ease(.35, 1.1, t));
    if (walk) {
      const k = walk.t / walk.length;
      v.x = MathUtils.lerp(walk.x, v.x, k);
      v.z = MathUtils.lerp(walk.z, v.z, k);
      v.y = MathUtils.lerp(at.y - .89, v.y, min(1, dt * 12));
      at.yaw = walk.yaw + wrap(yaw - walk.yaw) * ease(0, 1, k);
    } else at.yaw = yaw;
    at.x = v.x; at.y = v.y + .89; at.z = v.z;
    at.walking = !!walk;
  }

  /** 0…1 of each door, [driver's, other]. */
  doors(): [number, number] {
    const open = this.truck ? ease(.02, .45, this.time) * (1 - ease(1.3, 1.72, this.time)) : 0;
    return this.side > 0 ? [open, 0] : [0, open];
  }
  /** Turn of the steering wheel, radians to the left. */
  get steering() { return (this.truck?.drive?.wheels[0].steer ?? 0) / .58 * LOCK; }

  /* The pose. Everything here is in the truck as it is drawn in this frame. */
  show() { this.truck?.group.updateWorldMatrix(true, false); }
  cancel() {}
  weight() { return this.truck && !this.walk ? ease(.3, .9, this.time) : 0; }
  private local = (x: number, y: number, z: number, out: Vector3) => this.truck!.group.localToWorld(out.set(x, y, z));
  pelvis(_soles: Vector3, out: Vector3) {
    const t = this.time, inside = ease(.5, 1.2, t);
    // Over the sill and under the roof.
    return this.local(MathUtils.lerp(this.side * STEP.x, SEAT.x, inside), MathUtils.lerp(STANDING + this.step, SEAT.y, inside) + .05 * sin(PI * inside),
      MathUtils.lerp(STEP.z, SEAT.z, inside), out);
  }
  orientation() {
    const dip = sin(PI * ease(.4, 1.35, this.time));
    this.truck!.group.getWorldQuaternion(tilt);
    flat.setFromEuler(angles.set(0, angles.setFromQuaternion(tilt, "YXZ").y, 0));
    return { bank: this.side * .42 * dip, yaw: 0, tilt: tilt.multiply(flat.invert()) };
  }
  hand(side: "left" | "right", out: Vector3) {
    const t = this.time, outer = (side === "left") === this.side > 0, share = this.weight(), s = side === "left" ? 1 : -1;
    if (!share) return 0;
    // The outer hand pulls the door to before it takes the wheel.
    const door = outer ? ease(1.05, 1.3, t) * (1 - ease(1.6, 1.78, t)) : 0;
    const a = PI / 2 - s * 1.12 - this.steering;
    out.copy(WHEEL.at).addScaledVector(WHEEL.up, WHEEL.rim * sin(a)).addScaledVector(WHEEL.face, .035);
    out.x += WHEEL.rim * cos(a) + s * .015;
    out.y += .015;
    out.z -= .1;
    if (door) {
      const open = this.doors()[this.side > 0 ? 0 : 1] * OPEN;
      out.lerp(grip.set(this.side * (.86 + .62 * sin(open)), 1.1, 1 - .62 * cos(open)), door);
    }
    this.truck!.group.localToWorld(out);
    return min(1, (outer ? max(door, ease(1.6, 1.85, t)) : ease(.75, 1.15, t)) / share);
  }
  foot(side: "left" | "right", out: Vector3) {
    const t = this.time, inner = (side === "left") !== this.side > 0, s = side === "left" ? 1 : -1, share = this.weight();
    if (!share) return 0;
    // The foot next to the car goes first.
    const k = inner ? ease(.35, .85, t) : ease(.85, 1.3, t), from = this.side * (inner ? STEP.x - .12 : STEP.x + .1);
    this.local(MathUtils.lerp(from, SEAT.x + s * .12, k), MathUtils.lerp(this.step + .1, .745, k) + .2 * sin(PI * k), MathUtils.lerp(STEP.z + (inner ? .06 : -.06), .86, k * k), out);
    return 1 / share;
  }

  /** Behind the truck and a little higher than behind a walker. The mouse looks round, the road brings the view back. */
  camera = (camera: Camera, target: Vector3, dt: number, pivot: Object3D) => {
    if (!this.truck) return;
    const { group } = this.truck, near = this.walk ? 0 : ease(.2, BOARDING, this.time);
    const yaw = angles.setFromQuaternion(group.getWorldQuaternion(tilt), "YXZ").y, last = this.turned;
    if (last) {
      this.idle = abs(wrap(pivot.rotation.y - last.pivot)) > 1e-4 ? 0 : this.idle + dt;
      pivot.rotation.y += wrap(yaw - last.yaw) * near;
      const back = this.speed > 2 && useRide.getState().phase === "drive" ? ease(.9, 2, this.idle) : 0;
      pivot.rotation.y += wrap(yaw - pivot.rotation.y) * (1 - Math.exp(-2 * back * dt));
    }
    this.turned = { yaw, pivot: pivot.rotation.y };
    arm.subVectors(camera.position, target).multiplyScalar(1 + .45 * near);
    arm.y += .45 * near;
    target.lerp(group.localToWorld(v.set(0, 1.75, .1)), near);
    camera.position.copy(target).add(arm);
  };

  /** Turns the wheels, the doors and the steering wheel of a drawn truck. */
  dress(truck: Vehicle, parts: Record<string, Object3D>) {
    const mine = truck === this.truck, [left, right] = mine ? this.doors() : [0, 0];
    if (truck.drive) truck.drive.wheels.forEach(({ y, spin, steer }, i) => {
      const wheel = parts[TRUCK.wheels[i][0]];
      wheel.position.y = y;
      wheel.rotation.set(spin, steer, 0, "YXZ");
    });
    parts["door-l"].rotation.y = -left * OPEN;
    parts["door-r"].rotation.y = right * OPEN;
    if (mine) parts.steer.quaternion.setFromAxisAngle(WHEEL.face, this.steering);
  }
}

const v = new Vector3(), grip = new Vector3(), arm = new Vector3(), origin = new Vector3();
const frame = new Quaternion(), tilt = new Quaternion(), flat = new Quaternion(), angles = new Euler(0, 0, 0, "YXZ");
let heading = 0;

export const ride = new Ride();
