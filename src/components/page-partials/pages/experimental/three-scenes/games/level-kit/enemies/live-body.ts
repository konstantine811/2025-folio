import { MathUtils, Quaternion, Vector3, type Object3D } from "three";
import type { DummySettings } from "./dummy-settings";
import { RISE, type DummyRig } from "./dummy-rig";
import { EnemyFall, type Link, type Physics } from "./enemy-fall";
import type { Terrain } from "./enemy-navigation";
import { staggerMotion } from "./injured-motion";

/** The colliders of `EnemyFall` add up to this weight. */
const BUILT_MASS = 79;
const GRAVITY = 1.85;
/** Hips and chest are three times as strong: they carry the head and the arms. */
const TURN_RATE = 14, TURN_GAIN = 24, TURN_LIMIT = 270;
const STEP_TIME = 0.94;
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
  before: Quaternion;
  now: Quaternion;
};
type Mode = "stand" | "down" | "rise";

const Y = new Vector3(0, 1, 0);
const want = new Vector3(), move = new Vector3(), axis = new Vector3(), v = new Vector3();
const error = new Quaternion(), q = new Quaternion();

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
  private stepping?: { dir: Vector3; distance: number; time: number; pose: (t: number) => void };
  private readonly spot = new Vector3();
  /** Speed the recent blows have given the body, fading in about half a second. */
  private readonly drift = new Vector3();

  constructor(physics: Physics, private readonly rig: DummyRig, private readonly settings: DummySettings, home: Vector3, yaw: number) {
    rig.root.position.copy(home);
    rig.root.rotation.y = yaw;
    rig.sample(0);
    rig.root.updateMatrixWorld(true);
    super(physics, { model: rig.root, kind: "dummy", point: home, dir: new Vector3(), velocity: new Vector3(), bias: 0 });
    this.home = home.clone();
    this.feet = home.clone();
    this.yaw = this.firstYaw = yaw;
    const moved = new Set<Object3D>();
    rig.model.traverse(node => { if (/^mixamorig/.test(node.name)) moved.add(node); });
    this.rest = Array.from(moved, joint => ({ joint, rotation: joint.quaternion.clone() }));
    this.hipsRest = rig.hips.position.clone();
    this.muscles = this.links.map(link => ({
      link, leg: /Leg|Foot/.test(link.bone.name), turn: new Quaternion(), at: link.pivot.clone(), tone: 1,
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
    if (!this.poise || (this.mode === "rise" && push > 0.5 * mass)) {
      this.topple(dir, push / mass);
      return true;
    }
    // Small blows add up: a burst makes it give ground like one heavy cut.
    this.drift.addScaledVector(dir, push / mass);
    if (this.mode === "stand" && this.stepBack(this.drift)) this.drift.multiplyScalar(0.25);
    return false;
  }

  /** The whole body at once. `lean` favours the upper half. */
  private shove(dir: Vector3, speed: number, lean: number) {
    for (const { link, leg } of this.muscles) {
      const body = this.bodies[link.index];
      const share = leg ? 1 - 0.6 * lean : 1;
      body.applyImpulse(v.copy(dir).multiplyScalar(body.mass() * speed * share), true);
    }
  }

  private topple(dir: Vector3, speed: number) {
    this.mode = "down";
    this.lying = 0;
    this.stepping = undefined;
    this.grip = Math.min(this.grip, 0.4);
    // The stand no longer carries the weight, so the legs are left behind.
    this.shove(dir, Math.min(6, speed * 0.42), 1);
  }

  /** Catch the balance with steps along the blow. */
  private stepBack(push: Vector3) {
    const speed = push.length();
    if (speed < 0.5) return false;
    const distance = Math.min(1.9, 0.42 * speed ** 1.3);
    const now = this.stepping;
    const left = now ? now.distance * (1 - travel(now.time)) : 0;
    if (now && (now.time < 0.3 || left > distance)) {
      now.distance += Math.max(0, distance - left);
      return true;
    }
    move.copy(push).setY(0);
    if (move.lengthSq() < 0.01) return false;
    this.pose();
    const heading = move.normalize().clone();
    this.stepping = { dir: heading, distance, time: 0, pose: staggerMotion(this.rig.root, heading, 0.3) };
    return true;
  }

  /** Put the recorded pose on the bones, at the place the body wants. */
  private pose() {
    const { root } = this.rig;
    root.position.copy(this.feet);
    root.rotation.y = this.yaw;
    if (this.mode === "rise") {
      const { from, to } = RISE[this.side];
      this.rig.sample(this.clock, { side: this.side, at: Math.min(to, from + this.rising),
        weight: 1 - MathUtils.smoothstep(this.rising, to - from - 0.75, to - from) });
    } else this.rig.sample(this.clock);
    root.updateMatrixWorld(true);
  }

  /** Once per frame, before the limbs are drawn. */
  think(dt: number, terrain: Pick<Terrain, "ground" | "step">) {
    const pelvis = this.bodies[0], hips = this.spot.copy(pelvis.translation());
    if (hips.y < this.home.y - 25) return this.respawn();
    this.clock += dt;
    this.since += dt;
    this.drift.multiplyScalar(Math.exp(-2.6 * dt));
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
      const lean = v.copy(Y).applyQuaternion(q.copy(this.bodies[1].rotation())).y;
      const floor = terrain.ground(hips.x, hips.z, this.feet.y + 0.6, 1.4);
      const slip = Math.hypot(hips.x - this.feet.x, hips.z - this.feet.z);
      if (floor && Math.abs(floor.y - this.feet.y) < 0.4) this.feet.y = floor.y;
      if (!floor || slip > 0.62 || lean < 0.5 || hips.y - this.feet.y < 0.55 * this.hipsHeight) {
        this.topple(v.copy(pelvis.linvel()).normalize().clone(), 0);
        return;
      }
    }

    const step = this.stepping;
    if (step) {
      const before = travel(step.time);
      step.time += dt;
      const gain = (travel(step.time) - before) * step.distance;
      if (gain > 0 && terrain.step(this.feet, step.dir.x * gain, step.dir.z * gain, v)) this.feet.copy(v);
    }
    this.pose();
    if (step) {
      step.pose(Math.min(step.time, STEP_TIME));
      this.rig.root.updateMatrixWorld(true);
      if (step.time >= STEP_TIME) this.stepping = undefined;
    }
    for (const { link, turn, at } of this.muscles) {
      link.bone.getWorldQuaternion(turn).multiply(q.copy(link.initial).invert());
      at.setFromMatrixPosition(link.bone.matrixWorld);
    }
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
    const strength = this.settings.muscle;
    const limp = this.grip < 0.02;
    let legs = 0;
    for (const { leg, tone } of this.muscles) if (leg) legs += tone / 6;
    for (const muscle of this.muscles) {
      const body = this.bodies[muscle.link.index];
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
      want.set(error.x, error.y, error.z).multiplyScalar(sine > 1e-6 ? Math.min(15, angle * TURN_RATE) / sine : 0);
      const spin = v.copy(body.angvel());
      move.subVectors(want, spin).multiplyScalar(Math.min(1, TURN_GAIN * strength * hold * dt))
        .clampLength(0, TURN_LIMIT * (muscle.link.index < 2 ? 3 : 1) * strength * hold * dt);
      body.setAngvel(spin.add(move), true);

      const pelvis = muscle.link.index === 0, foot = /Foot$/.test(muscle.link.bone.name);
      if (!pelvis && !foot) continue;
      const pace = pelvis ? hold * legs : hold;
      want.copy(muscle.at).sub(v.copy(body.translation())).multiplyScalar(pelvis ? 9 : 16).clampLength(0, pelvis ? 3.4 : 5);
      const speed = v.copy(body.linvel());
      move.subVectors(want, speed).multiplyScalar(Math.min(1, 26 * pace * dt)).clampLength(0, (pelvis ? 62 : 190) * pace * dt);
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
    root.rotation.y = this.firstYaw;
    root.position.lerpVectors(this.hipsBefore, this.hipsNow, alpha).sub(this.offset);
    for (const { link, before, now } of this.muscles) this.bend(link, q.slerpQuaternions(before, now, alpha));
    root.updateMatrixWorld(true);
  }

  update() { /* driven by think, pull, record and draw */ }
}

/** Share of a catching step covered after `t` seconds. */
const travel = (t: number) => 1 - Math.max(0, 1 - t / 0.46) ** 2;
