import { MathUtils, Quaternion, Vector3, type Object3D } from "three";
import { DUMMY, isPeaceful, type DummySettings } from "./dummy-settings";
import type { DummyRig } from "./dummy-rig";
import { EnemyFall, type Link, type Physics } from "./enemy-fall";
import type { Terrain } from "./enemy-navigation";
import { DROPPED_PROP_GROUPS, RAGDOLL_GROUPS } from "../physics-layers";
import { rotateBoneWorld } from "../../../character-controller/character-animation/ik-utils";
import type { BladeBlow } from "../../../character-controller/rifle/rifle-targets";
import { ThrownPose } from "./blade-stagger";
import { FireStagger, shotSide, Volley } from "./death-take";
import { catchingSteps } from "./injured-motion";
import { flightShare, LAUNCH, RISE } from "./knockdown";

/** A mind that walks the body while it is on its feet. */
export type Guide = {
  readonly position: Vector3;
  readonly yaw: number;
  /** In a leap. The body cannot step back until it lands. */
  readonly airborne: boolean;
  /** Over the backs of others, whose limbs must not throw it off. */
  readonly climbing?: boolean;
  /** Think and move. */
  step(dt: number): void;
  /** The body has lost its stride: wait at this spot. */
  hold(feet: Vector3, yaw: number): void;
  /** Copy the enemy's pose to the rig, at the root of the rig. */
  pose(): void;
};

/** The colliders of `EnemyFall` add up to this weight. */
const BUILT_MASS = 79;
const GRAVITY = 1.85;
/** Hips and chest are three times as strong: they carry the head and the arms. */
const TURN_RATE = 14, TURN_GAIN = 24, TURN_LIMIT = 270;
/** Speed the push kick gives a body of usual weight. It throws an enemy at full power. */
const FULL_KICK = 230 / 80;
/** Newton-seconds per kilogram that tip over a body of average balance. */
const FOOTING = 4.2;

type Muscle = {
  link: Link;
  leg: boolean;
  /** Where the recorded pose wants this part, as a turn from the first pose. */
  turn: Quaternion;
  at: Vector3;
  /** 1 firm, 0 limp. A blow numbs the struck part first. */
  tone: number;
  /** How fast the recorded pose itself moves and turns. */
  flow: Vector3;
  spin: Vector3;
  before: Quaternion;
  now: Quaternion;
};
type Mode = "stand" | "down" | "rise";

const Y = new Vector3(0, 1, 0);
const want = new Vector3(), move = new Vector3(), axis = new Vector3(), v = new Vector3();
const error = new Quaternion(), q = new Quaternion(), twist = new Quaternion(), turnNow = new Quaternion();
/** Radians the trunk bends and turns under a firm hand. */
const BOW = 0.34, WRING = 0.6;
/** How far a hip or the back may swing sideways. */
const CONE = 0.6;
/** A rotation as an axis times its angle, the short way round. */
function turnBetween(r: Quaternion, out: Vector3) {
  const sign = r.w < 0 ? -1 : 1, sine = Math.hypot(r.x, r.y, r.z);
  return out.set(r.x, r.y, r.z).multiplyScalar(sine > 1e-6 ? sign * 2 * Math.atan2(sine, sign * r.w) / sine : 0);
}

/**
 * A body whose muscles never switch off. The limbs of `EnemyFall` stay in the
 * physics world all the time and pull towards a recorded pose with limited
 * strength, so a blow bends exactly the part it lands on, travels up the
 * joints and is caught by the legs. Too much of it and the muscles let go.
 */
export class LiveBody extends EnemyFall {
  mode: Mode = "stand";
  /** The spot under the hips the body wants to stand on. */
  readonly feet: Vector3;
  yaw: number;
  /** Footing left, 0–1. */
  poise = 1;
  private readonly muscles: Muscle[];
  private readonly home: Vector3;
  private readonly firstYaw: number;
  private readonly rest: { joint: Object3D; rotation: Quaternion }[];
  private readonly hipsRest: Vector3;
  private readonly hipsBefore = new Vector3();
  private readonly hipsNow = new Vector3();
  private grip = 1;
  private clock = Math.random() * 6;
  private since = Infinity;
  private lying = 0;
  private side: keyof typeof RISE = "back";
  private rising = 0;
  private lead = 0;
  private stepping?: ReturnType<typeof catchingSteps> & { dir: Vector3; time: number };
  private readonly thrown = new ThrownPose();
  /** Rounds in a row: the recorded death, up to the fall. */
  private readonly fire = new FireStagger();
  private readonly volley: Volley;
  /** The blade stops in the body this long after contact, for so long. */
  private stopIn = 0;
  private stopFor = 0;
  private readonly spot = new Vector3();
  /** Speed the recent blows have given the body, fading in about half a second. */
  private readonly drift = new Vector3();
  /** Speed of the guide, and the part of it the limbs already have. */
  private readonly carry = new Vector3();
  private readonly carried = new Vector3();
  private driveSteps = 0;
  /** Metres it has been leaned on since its last step. */
  private yielding = 0;
  /** The trunk gives way under a hand: where to and how far (0–1), and how much it turns. */
  private readonly bow = new Vector3();
  private readonly bowTo = new Vector3();
  private wring = 0;
  private wringTo = 0;
  private touched = 0;
  private readonly trunk: Object3D[];
  /** 1 while nothing disturbs a guided body: it then shows the exact pose. */
  private calm = 0;
  private among = 0;
  private passing = false;

  constructor(physics: Physics, private readonly rig: DummyRig, private readonly settings: DummySettings, home: Vector3, yaw: number, private readonly guide?: Guide) {
    rig.root.position.copy(home);
    rig.root.rotation.set(0, yaw, 0);
    rig.sample(0);
    rig.root.updateMatrixWorld(true);
    super(physics, { model: rig.root, kind: "dummy", point: home, dir: new Vector3(), velocity: new Vector3(), bias: 0, loose: !!guide });
    // A heavier or steadier body than usual takes more rounds before it goes down.
    this.volley = new Volley(isPeaceful(settings.role) ? "guard" : settings.role as "guard",
      Math.max(1, Math.round(3 * settings.mass / DUMMY.mass * (0.4 + 1.2 * settings.balance) / Math.max(0.1, settings.force))));
    this.fire.prepare(rig.root);
    this.home = home.clone();
    this.feet = home.clone();
    this.yaw = this.firstYaw = yaw;
    const moved = new Set<Object3D>();
    rig.model.traverse(node => { if (/^mixamorig/.test(node.name)) moved.add(node); });
    this.rest = Array.from(moved, joint => ({ joint, rotation: joint.quaternion.clone() }));
    this.hipsRest = rig.hips.position.clone();
    this.trunk = ["Spine", "Spine1", "Spine2"].map(name => rig.model.getObjectByName("mixamorig" + name)!);
    this.muscles = this.links.map(link => ({
      link, leg: /Leg|Foot/.test(link.bone.name), turn: new Quaternion(), at: link.pivot.clone(), tone: 1, flow: new Vector3(), spin: new Vector3(),
      before: new Quaternion(), now: new Quaternion(),
    }));
    this.weigh();
    this.record();
    this.record();
  }

  get standing() { return this.mode === "stand"; }
  /** Still close to the floor: lying, or on hands and knees on the way up. */
  get low() { return this.mode === "down" || (this.mode === "rise" && this.hips.y - this.feet.y < 0.72 * this.hipsHeight); }
  get hips() { return this.hipsNow; }
  get centre() { return this.links[1].bone; }

  private weigh() {
    const share = this.settings.mass / BUILT_MASS;
    for (const [i, body] of this.bodies.entries()) {
      for (const [j, desc] of this.links[i].colliders.entries()) body.collider(j).setMass(desc.mass * share);
    }
  }

  /** Back to the marker in one piece, after a fall out of the level. */
  private respawn() {
    this.removeBodies();
    this.activate();
    this.weigh();
    this.feet.copy(this.home);
    this.yaw = this.firstYaw;
    this.mode = "stand";
    this.grip = this.poise = 1;
    this.stepping = undefined;
    this.fire.reset();
    this.letGo();
    this.guide?.hold(this.feet, this.yaw);
    for (const muscle of this.muscles) muscle.tone = 1;
    this.record();
    this.record();
  }

  private muscleOf(bone: Object3D | undefined, point: Vector3) {
    for (let node: Object3D | null | undefined = bone; node; node = node.parent) {
      const found = this.muscles.find(m => m.link.bone === node);
      if (found) return found;
      // The head and the shoulders hang between two bodies.
      if (/Head/.test(node.name)) return this.muscles.find(m => /Neck$/.test(m.link.bone.name))!;
    }
    return this.muscles.reduce((a, b) => {
      const pa = v.copy(this.bodies[a.link.index].translation()).distanceToSquared(point);
      return v.copy(this.bodies[b.link.index].translation()).distanceToSquared(point) < pa ? b : a;
    });
  }

  /** A blade: the muscles give way along the cut, and time stands still for a moment. */
  cut(dir: Vector3, blow: BladeBlow) {
    this.fire.reset();
    if (this.mode === "stand" && !this.guide?.airborne) this.thrown.start(dir, this.yaw, blow);
    this.stopIn = 0.045;
    this.stopFor = blow.stop;
  }

  /** A round of `damage`. Several in a row throw the body into the recorded reel. */
  riddle(dir: Vector3, damage: number) {
    if (this.mode !== "stand") return;
    const { fire, volley } = this, side = shotSide(this.yaw, dir);
    const floored = volley.floors(damage);
    if (!fire.active && !floored && !volley.land(damage, !!this.guide?.airborne || this.carry.lengthSq() > 6)) return;
    if (!fire.active) {
      this.thrown.reset();
      this.stepping = undefined;
      this.drift.setScalar(0);
    }
    fire.feed(side, true, volley.endless);
    if (floored) fire.fell(side, true);
  }

  /** Land `impulse` newton-seconds along `dir`. True when it knocks the body over. */
  strike(bone: Object3D | undefined, point: Vector3, dir: Vector3, impulse: number) {
    const push = impulse * this.settings.force;
    if (!(push > 0)) return false;
    const { mass, balance } = this.settings;
    const struck = this.muscleOf(bone, point);
    let left = push;
    let speed = 5.5;
    for (let part: Link | undefined = struck.link; part && left > 0; part = part.parent) {
      const body = this.bodies[part.index];
      // Hand a share on to the hips, or the back folds over planted legs.
      const j = Math.min(part.parent ? left * (part === struck.link ? 1 : 0.6) : left, body.mass() * speed);
      left -= j;
      speed = 3;
      // Off the centre line it also twists: a shot shoulder turns the chest.
      const pivot = move.copy(body.translation());
      want.copy(point).sub(pivot).clampLength(0, part === struck.link ? 0.19 : 0.32).add(pivot);
      body.applyImpulseAtPoint(v.copy(dir).multiplyScalar(j), want, true);
    }
    if (left > 0) this.shove(dir, left / mass, 1);

    // The hit part goes numb, its neighbours less so.
    const numb = MathUtils.clamp(push / (0.8 * mass), 0.12, 0.93);
    for (const muscle of this.muscles) {
      const near = muscle === struck ? 1 : muscle.link.parent === struck.link || struck.link.parent === muscle.link ? 0.7 : 0.3;
      muscle.tone = Math.min(muscle.tone, 1 - numb * near);
    }
    if (push < 4) return false;
    this.since = 0;
    const name = struck.link.bone.name;
    const weak = /Neck/.test(name) ? 1.45 : struck.leg ? 1.3 : 1;
    this.poise = Math.max(0, this.poise - push * weak / (mass * FOOTING * (0.4 + 1.2 * balance)));
    if (this.mode === "down") {
      // Driven into the floor, the body folds around the blow: the head, the
      // arms and the legs jump, and it needs its time to come round again.
      if (dir.y < -0.5) {
        const jump = Math.min(5.5, push / mass * 1.8);
        for (const { link } of this.muscles) {
          if (link === struck.link || link.index < 2) continue;
          const body = this.bodies[link.index];
          const end = /Neck|ForeArm|Leg$|Foot/.test(link.bone.name) ? 1 : 0.5;
          body.applyImpulse(v.set(0, body.mass() * jump * end, 0), true);
        }
        this.lying = Math.min(this.lying, -0.4);
      }
      return false;
    }
    // Out of footing under fire: the recording goes on until the body falls.
    if (!this.poise && this.fire.active) return this.fire.dying || this.fire.die(shotSide(this.yaw, dir), true);
    if (!this.poise || (this.mode === "rise" && push > 0.5 * mass)) {
      this.topple(dir, push / mass);
      return true;
    }
    // Small blows add up: a burst makes it give ground like one heavy cut.
    if (this.fire.active) return false;
    this.drift.addScaledVector(dir, push / mass);
    if (this.mode === "stand" && !this.guide?.airborne && this.stepBack(this.drift)) this.drift.multiplyScalar(0.25);
    return false;
  }

  /** A hand or a shoulder leans on this very spot at `speed`: the part gives way, the rest
   * follows through the joints, and once that is not enough the body takes a step. */
  leanOn(bone: Object3D | undefined, point: Vector3, dir: Vector3, speed: number, dt: number, step?: number) {
    if (this.mode !== "stand" || this.fire.active) return;
    const muscle = this.muscleOf(bone, point);
    for (const other of this.muscles) {
      const soft = other === muscle ? 0.4 : other.link.parent === muscle.link || muscle.link.parent === other.link ? 0.65 : 1;
      other.tone = Math.min(other.tone, soft);
    }
    let share = 1;
    for (let part: Link | undefined = muscle.link; part; part = part.parent) {
      const body = this.bodies[part.index];
      const at = v.copy(point).sub(move.copy(body.translation())).clampLength(0, 0.25);
      const short = share * speed - axis.copy(body.angvel()).cross(at).add(want.copy(body.linvel())).dot(dir);
      if (short > 0) body.applyImpulseAtPoint(axis.copy(dir).multiplyScalar(body.mass() * Math.min(short, 24 * dt) * share), at.add(move), true);
      share *= 0.55;
    }
    this.since = 0;
    // The trunk bends away from the touch, and turns when that is off its middle.
    const much = Math.min(1, 0.3 + 0.6 * speed), chest = move.copy(this.bodies[1].translation());
    this.touched = 0.12;
    this.bowTo.copy(dir).setY(0).normalize();
    this.wringTo = much * MathUtils.clamp(((point.z - chest.z) * this.bowTo.x - (point.x - chest.x) * this.bowTo.z) / 0.16, -1, 1);
    this.bowTo.multiplyScalar(much);
    this.yielding = Math.min(0.3, this.yielding + speed * dt);
    // A blocked sprint commits the feet on contact, even for a single physics
    // frame. Do not restart a step while the runner is still touching us.
    if ((!step && this.yielding < 0.16) || this.stepping || this.guide?.airborne) return;
    this.yielding = 0;
    this.stepBack(want.copy(dir).setY(0).setLength(0.75 + 0.3 * Math.min(2, speed)), step);
  }

  /** At ease in the recorded pose: nothing would change if the physics were gone. */
  get atEase() { return this.mode === "stand" && !this.stepping && !this.fire.active && this.calm === 1 && this.bow.lengthSq() < 1e-4; }
  /** Starts in the pose of its guide. */
  settle() { this.calm = 1; }

  /** A boot or the heaviest cut lifts the body off its feet. False when it is too heavy or steady for that. */
  throwOff(dir: Vector3, impulse: number) {
    const { force, mass, balance } = this.settings;
    const power = Math.min(1.7, impulse * force / mass / FULL_KICK * (1.25 - 0.5 * balance));
    if (power < 0.45 || !this.standing) return false;
    this.topple(dir, 0);
    this.grip = 0.1;
    this.poise = this.since = 0;
    want.copy(dir).setY(0).normalize().multiplyScalar(LAUNCH.back * power).setY(LAUNCH.up * power);
    for (const [i, body] of this.bodies.entries()) {
      body.setLinvel(v.copy(want).multiplyScalar(flightShare(i, this.links[i].bone.name)).addScaledVector(move.copy(body.linvel()), 0.58), true);
    }
    return true;
  }

  /** The whole body at once. `lean` favours the upper half. */
  private shove(dir: Vector3, speed: number, lean: number) {
    for (const { link, leg } of this.muscles) {
      const body = this.bodies[link.index];
      const share = leg ? 1 - 0.6 * lean : 1;
      body.applyImpulse(v.copy(dir).multiplyScalar(body.mass() * speed * share), true);
    }
  }

  /** The limbs keep the speed they have, but nobody walks them any more. */
  private letGo() {
    this.carry.setScalar(0);
    this.carried.setScalar(0);
  }

  private topple(dir: Vector3, speed: number) {
    this.letGo();
    this.thrown.reset();
    this.fire.reset();
    this.volley.clear();
    this.mode = "down";
    this.lying = 0;
    this.stepping = undefined;
    this.grip = Math.min(this.grip, 0.4);
    // The stand no longer carries the weight, so the legs are left behind.
    this.shove(dir, Math.min(6, speed * 0.42), 1);
  }

  /** Catch the balance with steps along the blow. */
  private stepBack(push: Vector3, step?: number) {
    const speed = push.length();
    if (speed < 0.5) return false;
    if (this.stepping && this.stepping.time < 0.2) return true;
    const distance = step ?? Math.min(1.3, 0.42 * speed ** 1.3);
    move.copy(push).setY(0);
    if (move.lengthSq() < 0.01) return false;
    const heading = move.normalize().clone();
    this.pose();
    // A second push finds the feet where the first one has put them.
    this.stepping?.pose(this.stepping.time);
    this.stepping = { ...catchingSteps(this.rig.root, heading, distance), dir: heading, time: 0 };
    return true;
  }

  /** Put the recorded pose on the bones, at the place the body wants. */
  private pose() {
    const { root } = this.rig;
    this.fire.restore();
    root.position.copy(this.feet);
    root.rotation.set(0, this.yaw, 0);
    if (this.mode === "rise") {
      const { from, to } = RISE[this.side];
      this.rig.sample(this.clock, { side: this.side, at: Math.min(to, from + this.rising),
        weight: 1 - MathUtils.smoothstep(this.rising, to - from - 0.75, to - from) });
    } else if (this.guide && !this.stepping) this.guide.pose();
    else this.rig.sample(this.clock);
    if (this.fire.active) this.fire.apply(root);
    root.updateMatrixWorld(true);
    const bent = this.bow.length();
    if (bent < 0.01 && Math.abs(this.wring) < 0.01) return;
    axis.set(this.bow.z, 0, -this.bow.x).normalize();
    for (const bone of this.trunk) {
      if (bent >= 0.01) rotateBoneWorld(bone, q.setFromAxisAngle(axis, BOW * bent / 3));
      rotateBoneWorld(bone, q.setFromAxisAngle(Y, WRING * this.wring / 3));
    }
    root.updateMatrixWorld(true);
  }

  /** While it climbs over others, and until they have made room for it, their limbs pass each other. */
  private press(dt: number) {
    const near = !!this.guide?.climbing && this.mode === "stand";
    if (near) this.among = 0.6;
    else if (this.among > 0) this.among -= dt;
    if (this.passing === this.among > 0) return;
    this.passing = !this.passing;
    for (const body of this.bodies) for (let i = 0; i < body.numColliders(); i++) {
      body.collider(i).setCollisionGroups(this.passing ? DROPPED_PROP_GROUPS : RAGDOLL_GROUPS);
    }
  }

  /** Once per frame, before the limbs are drawn. */
  think(dt: number, terrain: Pick<Terrain, "ground" | "step">) {
    const pelvis = this.bodies[0], hips = this.spot.copy(pelvis.translation());
    if (hips.y < this.home.y - 25) return this.respawn();
    if (this.stopIn > 0 && (this.stopIn -= dt) <= 0) this.hold(this.stopFor);
    if (this.hanging(dt)) return;
    this.press(dt);
    this.clock += dt;
    this.since += dt;
    this.yielding = Math.max(0, this.yielding - 0.12 * dt);
    if ((this.touched -= dt) < 0 || this.mode !== "stand") {
      this.bowTo.setScalar(0);
      this.wringTo = 0;
    }
    const give = 1 - Math.exp(-(this.touched > 0 ? 13 : 5) * dt);
    this.bow.lerp(this.bowTo, give);
    this.wring += (this.wringTo - this.wring) * give;
    this.drift.multiplyScalar(Math.exp(-2.6 * dt));
    this.calm = MathUtils.clamp(this.calm + dt * (this.leading && this.since > 0.75 ? 2.4 : -30), 0, 1);
    if (this.since > 0.6 && this.mode !== "down") this.poise = Math.min(1, this.poise + dt * 0.35);
    for (const muscle of this.muscles) muscle.tone = Math.min(1, muscle.tone + dt * 2.3 * this.settings.muscle ** 0.5);

    if (this.mode === "down") {
      this.lying += dt;
      this.grip = Math.max(0, this.grip - dt * 5);
      const quiet = v.copy(pelvis.linvel()).lengthSq() < 0.08 && v.copy(this.bodies[1].linvel()).lengthSq() < 0.08;
      const { rise } = this.settings;
      if (rise && this.lying > 0.7 && (quiet ? this.lying > rise : this.lying > rise + 5)) this.getUp(hips, terrain);
      if (this.mode === "down") return;
    } else if (this.mode === "rise") {
      this.grip = Math.min(1, this.grip + dt * 1.6);
      // Gather the limbs first, then follow the recording.
      this.lead += dt;
      if (this.lead > 0.35) this.rising += dt;
      if (this.rising >= RISE[this.side].to - RISE[this.side].from) this.mode = "stand";
    } else {
      this.grip = Math.min(1, this.grip + dt * 3);
      const upright = v.copy(Y).applyQuaternion(q.copy(this.bodies[1].rotation()));
      // A guide or a recorded reel may lean far. Only a body that strays from that pose is falling.
      const led = !!this.guide || this.fire.active;
      const lean = led ? upright.dot(move.copy(Y).applyQuaternion(this.muscles[1].turn)) : upright.y;
      const floor = terrain.ground(hips.x, hips.z, this.feet.y + 0.6, 1.4);
      const goal = led ? this.muscles[0].at : this.feet;
      const slip = Math.hypot(hips.x - goal.x, hips.z - goal.z);
      const sunk = led ? hips.y < goal.y - 0.45 * this.hipsHeight : hips.y - this.feet.y < 0.55 * this.hipsHeight;
      if (!this.guide && floor && Math.abs(floor.y - this.feet.y) < 0.4) this.feet.y = floor.y;
      // In flight there is no footing to lose, and the limbs may trail a little further.
      const aloft = !!this.guide?.airborne;
      if ((!floor && !aloft) || slip > (aloft ? 1.3 : 0.62) || lean < 0.5 || sunk) {
        this.topple(v.copy(pelvis.linvel()).normalize().clone(), 0);
        return;
      }
    }

    this.volley.relax(dt, this.fire.active);
    if (this.fire.active && this.guide?.airborne && !this.fire.dying) this.fire.float(dt);
    else if (this.fire.active) {
      const clear = this.fire.advance(dt, { position: this.feet, yaw: this.yaw }, { advance: (_, x, z, out) => terrain.step(this.feet, x, z, out) });
      if ((this.fire.dying || this.fire.falling) && (this.fire.toppled || !clear)) return this.topple(v.copy(pelvis.linvel()).normalize().clone(), 0);
    }
    const step = this.stepping;
    if (this.guide) this.follow(this.guide, dt, terrain);
    if (step) {
      const before = step.travel(step.time);
      step.time += dt;
      const gain = step.travel(step.time) - before;
      if (gain > 0 && terrain.step(this.feet, step.dir.x * gain, step.dir.z * gain, v)) this.feet.copy(v);
    }
    this.pose();
    let soles: Vector3[] | undefined;
    if (this.thrown.active) {
      this.thrown.step(dt);
      if (this.mode === "stand") soles = this.thrown.lay(this.rig.root, this.hipsHeight, true, () => {});
    }
    if (step) {
      step.pose(step.time, soles);
      this.rig.root.updateMatrixWorld(true);
      if (step.time >= step.seconds) this.stepping = undefined;
    }
    const lead = this.firm && dt > 0;
    this.driveSteps = Math.max(2, Math.round(dt / this.world.timestep));
    for (const { link, turn, at, flow, spin } of this.muscles) {
      flow.copy(at);
      q.copy(turn).invert();
      link.bone.getWorldQuaternion(turn).multiply(error.copy(link.initial).invert());
      at.setFromMatrixPosition(link.bone.matrixWorld);
      if (!lead) {
        flow.setScalar(0);
        spin.setScalar(0);
        continue;
      }
      flow.subVectors(at, flow).divideScalar(dt).sub(this.carry).clampLength(0, 14);
      turnBetween(q.premultiply(turn), spin).divideScalar(dt).clampLength(0, 26);
    }
  }

  /** Walking with the guide, rather than catching a balance or getting up. */
  private get leading() { return !!this.guide && this.mode === "stand" && !this.stepping && (!this.fire.active || this.guide.airborne); }

  /** Legs that carry the body somewhere follow their motion closely. */
  private get firm() { return this.leading || !!this.stepping || this.fire.active; }

  private follow(guide: Guide, dt: number, terrain: Pick<Terrain, "step">) {
    if (this.leading) {
      guide.step(dt);
      this.carry.subVectors(guide.position, this.feet).divideScalar(Math.max(dt, 0.001));
      this.feet.copy(guide.position);
      this.yaw = guide.yaw;
    } else {
      // A runner that loses its stride still slides on for a moment.
      this.carry.setY(0).multiplyScalar(Math.exp(-7 * dt));
      if (this.stepping && this.carry.lengthSq() > 0.01 &&
          terrain.step(this.feet, this.carry.x * dt, this.carry.z * dt, v)) this.feet.copy(v);
      guide.hold(this.feet, this.yaw);
    }
  }

  /** Keep a loose joint where its hinge and a cone around it would. */
  private confine({ link }: Muscle) {
    const { range, parent } = link;
    if (!range || !parent) return;
    const body = this.bodies[link.index], above = this.bodies[parent.index];
    const base = q.copy(above.rotation());
    error.copy(base).invert().multiply(turnNow.copy(body.rotation()));
    if (error.w < 0) error.set(-error.x, -error.y, -error.z, -error.w);
    const pitch = 2 * Math.atan2(v.set(error.x, error.y, error.z).dot(range.axis), error.w);
    twist.setFromAxisAngle(range.axis, -pitch);
    turnBetween(error.multiply(twist), move);
    const swing = move.length();
    want.copy(range.axis).multiplyScalar(MathUtils.clamp(pitch, range.low, range.high) - pitch);
    if (swing > CONE) want.addScaledVector(move, CONE / swing - 1);
    const excess = want.length();
    if (excess < 0.01) return;
    want.divideScalar(excess).applyQuaternion(base);
    const spin = v.copy(body.angvel()), aboveSpin = move.copy(above.angvel());
    const push = Math.min(12, excess * 14) - (spin.dot(want) - aboveSpin.dot(want));
    if (push <= 0) return;
    body.setAngvel(spin.addScaledVector(want, 0.75 * push), true);
    above.setAngvel(aboveSpin.addScaledVector(want, -0.25 * push), true);
  }

  private get hipsHeight() { return this.links[0].pivot.y - this.home.y; }

  private getUp(hips: Vector3, terrain: Pick<Terrain, "ground">) {
    const floor = terrain.ground(hips.x, hips.z, hips.y + 0.4, 1.6);
    if (!floor) return;
    // The chest turned by the body's rotation, from the first pose.
    const front = axis.set(Math.sin(this.firstYaw), 0, Math.cos(this.firstYaw)).applyQuaternion(q.copy(this.bodies[1].rotation()));
    this.side = front.y > 0 ? "back" : "front";
    const crown = v.copy(this.bodies[2].translation()).sub(hips).multiplyScalar(RISE[this.side].head);
    if (Math.hypot(crown.x, crown.z) > 0.05) this.yaw = Math.atan2(crown.x, crown.z);
    this.mode = "rise";
    this.rising = this.lead = this.grip = 0;
    this.poise = 0.5;
    this.feet.set(hips.x, floor.y, hips.z);
    // Stand where the recording ends if it starts at these hips.
    this.pose();
    const start = v.setFromMatrixPosition(this.rig.hips.matrixWorld);
    this.feet.x += hips.x - start.x;
    this.feet.z += hips.z - start.z;
  }

  /** Before every physics step: the pull of the muscles. */
  pull(dt: number) {
    if (this.frozen) return;
    const strength = this.settings.muscle;
    const limp = this.grip < 0.02, lead = this.firm;
    // A slow render can leave Rapier catching up with many steps on one
    // animation sample. Extrapolate for one normal frame (at least two
    // ticks), then hold the pose so a stale stride cannot topple the pack.
    if (this.leading && this.driveSteps-- === 0) {
      this.carry.setScalar(0);
      for (const { flow, spin } of this.muscles) {
        flow.setScalar(0);
        spin.setScalar(0);
      }
    }
    // Take the whole body along with the guide, as if the ground moved.
    if (this.guide && this.mode === "stand") {
      want.subVectors(this.carry, this.carried);
      if (want.lengthSq() > 1e-8) for (const body of this.bodies) body.setLinvel(v.copy(body.linvel()).add(want), true);
      this.carried.copy(this.carry);
    }
    let legs = 0;
    for (const { leg, tone } of this.muscles) if (leg) legs += tone / 6;
    for (const muscle of this.muscles) {
      const body = this.bodies[muscle.link.index];
      if (this.guide && this.grip < 0.9) this.confine(muscle);
      // Bodies that carry no tension are plain ragdoll limbs and may sleep.
      if (limp) {
        if (body.gravityScale() !== GRAVITY) body.setGravityScale(GRAVITY, true);
        continue;
      }
      const hold = this.grip * muscle.tone;
      const carried = Math.min(hold, this.grip * (0.35 + 0.65 * legs));
      body.setGravityScale(GRAVITY * (1 - carried), true);

      error.copy(muscle.turn).multiply(q.copy(body.rotation()).invert());
      if (error.w < 0) error.set(-error.x, -error.y, -error.z, -error.w);
      const sine = Math.hypot(error.x, error.y, error.z);
      const angle = 2 * Math.atan2(sine, error.w);
      want.set(error.x, error.y, error.z).multiplyScalar(sine > 1e-6 ? Math.min(15, angle * (lead ? 22 : TURN_RATE)) / sine : 0).add(muscle.spin);
      const spin = v.copy(body.angvel());
      move.subVectors(want, spin).multiplyScalar(Math.min(1, (lead ? 2.2 : 1) * TURN_GAIN * strength * hold * dt))
        .clampLength(0, (lead ? 3 : 1) * TURN_LIMIT * (muscle.link.index < 2 ? 3 : 1) * strength * hold * dt);
      body.setAngvel(spin.add(move), true);

      const pelvis = muscle.link.index === 0, foot = /Foot$/.test(muscle.link.bone.name);
      if (!pelvis && !foot) continue;
      const pace = pelvis ? hold * legs : hold;
      want.copy(muscle.at).sub(v.copy(body.translation())).multiplyScalar(pelvis ? 9 : 16).clampLength(0, pelvis ? 3.4 : 5).add(this.carried).add(muscle.flow);
      const speed = v.copy(body.linvel());
      move.subVectors(want, speed).multiplyScalar(Math.min(1, 26 * pace * dt)).clampLength(0, (pelvis ? lead ? 420 : 62 : lead ? 420 : 190) * pace * dt);
      body.setLinvel(speed.add(move), true);
    }
  }

  /** After every physics step: remember two poses to draw between them. */
  record() {
    this.hipsBefore.copy(this.hipsNow);
    this.hipsNow.copy(this.bodies[0].translation());
    for (const muscle of this.muscles) {
      muscle.before.copy(muscle.now);
      muscle.now.copy(this.bodies[muscle.link.index].rotation());
    }
  }

  /** Show the bodies on the skeleton, `alpha` of the way through the latest step. */
  draw(alpha: number) {
    const { root } = this.rig;
    for (const { joint, rotation } of this.rest) joint.quaternion.copy(rotation);
    this.rig.hips.position.copy(this.hipsRest);
    root.rotation.set(0, this.firstYaw, 0);
    root.position.lerpVectors(this.hipsBefore, this.hipsNow, alpha);
    const calm = MathUtils.smoothstep(this.calm, 0, 1);
    if (calm) root.position.lerp(this.muscles[0].at, calm);
    root.position.sub(this.offset);
    for (const { link, before, now, turn } of this.muscles) {
      q.slerpQuaternions(before, now, alpha);
      this.bend(link, calm ? q.slerp(turn, calm) : q);
    }
    root.updateMatrixWorld(true);
  }

  update() { /* driven by think, pull, record and draw */ }
}
