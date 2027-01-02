import type { DynamicRayCastVehicleController, QueryFilterFlags, RigidBody, World } from "@dimforge/rapier3d-compat";
import { Euler, MathUtils, Quaternion, Vector3 } from "three";

/** The sand-coloured 4x4 in metres, as scripts/redwall-truck.py builds it: the origin is on the ground, +Z is the front, +X the driver's side. */
export const TRUCK = {
  url: "/3d-models/redwall/truck.glb",
  mass: 1900,
  /** Low, so that a fast bend makes it slide and not roll over. */
  balance: [0, .5, .2], inertia: [3600, 3900, 1100],
  hull: [{ half: [.96, .36, 2.42], at: [0, .92, 0] }, { half: [.84, .5, 1.62], at: [0, 1.74, -.72] }],
  radius: .43,
  wheels: [["wheel-fl", .84, 1.767], ["wheel-fr", -.84, 1.767], ["wheel-rl", .84, -1.264], ["wheel-rr", -.84, -1.264]] as [string, number, number][],
  hub: .435, rest: .36, travel: .24,
  top: 17, back: 5,
} as const;

/** What the driver asks for: -1…1 and 0…1. */
export type Pedals = { gas: number; turn: number; brake: boolean };
const PARKED: Pedals = { gas: 0, turn: 0, brake: true };
/** ShapeType.HeightField, without the engine itself: snow and sand. */
export const HEIGHTFIELD = 7;
const DOWN = { x: 0, y: -1, z: 0 }, AXLE = { x: -1, y: 0, z: 0 };
const q = new Quaternion(), up = new Vector3(), yaw = new Euler(0, 0, 0, "YXZ");

/** Springs, engine and brakes on a Rapier body. Call `step` before every step of the world. */
export class TruckDrive {
  private car: DynamicRayCastVehicleController;
  private steer = 0;
  private rolled = 0;
  /** Metres per second along the nose. */
  speed = 0;
  /** Of every wheel: how far under the body its hub hangs, its turn about the axle, and if it stands on something. */
  wheels = TRUCK.wheels.map(() => ({ y: TRUCK.hub as number, spin: 0, steer: 0, ground: false }));

  constructor(private world: World, private body: RigidBody) {
    const car = this.car = world.createVehicleController(body);
    car.indexUpAxis = 1;
    car.setIndexForwardAxis = 2;
    TRUCK.wheels.forEach(([, x, z], i) => {
      // At rest the spring carries a quarter of the weight and the hub is where the model has it.
      car.addWheel({ x, y: TRUCK.hub + TRUCK.rest - .09, z }, DOWN, AXLE, TRUCK.rest, TRUCK.radius);
      car.setWheelSuspensionStiffness(i, 27);
      car.setWheelSuspensionCompression(i, 3.2);
      car.setWheelSuspensionRelaxation(i, 4.6);
      car.setWheelMaxSuspensionTravel(i, TRUCK.travel);
      car.setWheelMaxSuspensionForce(i, 40000);
      car.setWheelFrictionSlip(i, 1.5);
      car.setWheelSideFrictionStiffness(i, .85);
    });
  }

  step(dt: number, pedals = PARKED, flags?: QueryFilterFlags, groups?: number) {
    const { car, body, speed } = this, v = Math.abs(speed), rolling = pedals.gas * speed < -.6;
    // At speed the wheels turn less and slower: the tail stays behind.
    const lock = MathUtils.lerp(.58, .11, MathUtils.smoothstep(v, 2, 16));
    this.steer += MathUtils.clamp(pedals.turn * lock - this.steer, -1.7 * dt, 1.7 * dt);
    const room = speed * pedals.gas > 0 ? 1 - Math.min(1, v / (pedals.gas > 0 ? TRUCK.top : TRUCK.back)) ** 2 : 1;
    const engine = rolling || pedals.brake ? 0 : pedals.gas * 1750 * room;
    // Left alone it does not creep down a slope.
    const brake = pedals.brake ? 60 : rolling ? 42 : pedals.gas ? 0 : MathUtils.lerp(34, 5, MathUtils.smoothstep(v, .3, 1.8));
    for (let i = 0; i < 4; i++) {
      if (i < 2) car.setWheelSteering(i, this.steer);
      car.setWheelEngineForce(i, engine);
      // The hand brake holds the rear wheels: with the wheel turned they come round.
      car.setWheelBrake(i, pedals.brake && i < 2 && v > 4 ? brake * .35 : brake);
      car.setWheelFrictionSlip(i, pedals.brake && i > 1 && v > 4 ? .75 : 1.5);
    }
    if (pedals.gas || pedals.turn || v > .05) body.wakeUp();
    car.updateVehicle(dt, flags, groups);
    this.speed = car.currentVehicleSpeed();
    this.wheels.forEach((wheel, i) => {
      const length = car.wheelIsInContact(i) ? car.wheelSuspensionLength(i) ?? TRUCK.rest : TRUCK.rest;
      wheel.y = TRUCK.hub + TRUCK.rest - .09 - length;
      wheel.spin = car.wheelRotation(i) ?? 0;
      wheel.steer = i < 2 ? this.steer : 0;
      wheel.ground = car.wheelIsInContact(i);
    });
    // On its side and still for two seconds: back on the wheels.
    const { x, y, z, w } = body.rotation();
    up.set(0, 1, 0).applyQuaternion(q.set(x, y, z, w));
    this.rolled = up.y < .45 && v < 1.5 ? this.rolled + dt : 0;
    if (this.rolled > 2) this.right();
  }

  right() {
    const { x, y, z, w } = this.body.rotation(), at = this.body.translation();
    this.rolled = 0;
    yaw.setFromQuaternion(q.set(x, y, z, w));
    this.body.setRotation(q.setFromEuler(yaw.set(0, yaw.y, 0)), true);
    this.body.setTranslation({ x: at.x, y: at.y + 1, z: at.z }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  dispose() {
    this.world.removeVehicleController(this.car);
  }
}
