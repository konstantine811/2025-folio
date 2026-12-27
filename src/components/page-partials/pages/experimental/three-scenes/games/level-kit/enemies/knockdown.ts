import { MathUtils, Quaternion, Vector3, type Group, type Interpolant, type Mesh, type Object3D } from "three";
import { adaptMixamoClip } from "../../../character-controller/character-animation/adapt-mixamo-clip";
import { placeElbow, rotateBoneWorld } from "../../../character-controller/character-animation/ik-utils";
import type { EnemyAgent } from "./enemy-actor";
import { EnemyFall, type JointMotion, type Physics } from "./enemy-fall";
import type { EnemyKind } from "./enemy-kinds";
import type { Limb } from "./enemy-limbs";
import type { Terrain } from "./enemy-navigation";

const PACK = "/3d-models/animations-pack/Not So Scary Zombie Pack/";
export const RISE_URLS = ["zombie stand up", "zombie stand up (3)"].map(name => encodeURI(PACK + name + ".fbx"));
/** The part of each recording between lying and standing, in seconds. `head`
 * says where the crown points at the start, along the clip's own facing. */
export const RISE = {
  back: { clip: 0, from: 0.3, to: 2.75, head: -1 },
  front: { clip: 1, from: 1.2, to: 3.1, head: 1 },
} as const;
type Side = keyof typeof RISE;

/** Metres per second a boot gives a body of usual weight: back and off the ground. */
export const LAUNCH = { back: 6.2, up: 3.3 };
/** The boot meets the belly: the hips lead, the head and the feet trail. */
export const flightShare = (index: number, bone: string) => index === 0 ? 1.12 : index === 1 ? 1.04 : /Leg|Foot/.test(bone) ? 0.86 : 0.94;
/** An enemy in a fight hurries a little to its feet. */
const RISE_RATE = 1.1, LIE = 0.35, GATHER = 0.32, SETTLE = 0.3;

const UP = new Vector3(0, 1, 0);
const v = new Vector3(), w = new Vector3(), q = new Quaternion(), turn = new Quaternion();

/** The ragdoll of a living body, thrown by a blow. */
class Thrown extends EnemyFall {
  launch(velocity: Vector3) {
    for (const [i, body] of this.bodies.entries()) {
      body.setLinvel(v.copy(velocity).multiplyScalar(flightShare(i, this.links[i].bone.name)).add(body.linvel()), true);
    }
  }
  get speed() { return this.bodies.length ? new Vector3().copy(this.bodies[0].linvel()) : undefined; }
  get quiet() {
    return this.settled() || this.bodies.slice(0, 2).every(body => v.copy(body.linvel()).lengthSq() < 0.12);
  }
  jolt(point: Vector3, dir: Vector3, speed: number) {
    let nearest = this.bodies[0];
    for (const body of this.bodies) {
      if (v.copy(body.translation()).distanceToSquared(point) < w.copy(nearest.translation()).distanceToSquared(point)) nearest = body;
    }
    nearest?.applyImpulse(v.copy(dir).multiplyScalar(nearest.mass() * speed), true);
  }
}

/** Rotations of a rise for any Mixamo body, with the travel of the hips. */
function riseMotion(model: Object3D, sources: Group[], standing: number) {
  const hips = model.getObjectByName("mixamorigHips")!;
  let asset = hips;
  while (asset.parent && asset.parent !== model) asset = asset.parent;
  const clips = sources.map((source, i) => adaptMixamoClip({ name: RISE_URLS[i], target: asset, source, skipMissingBones: true }));
  const joints = clips[0].tracks.filter(t => t.name.endsWith(".quaternion")).map(({ name }) => ({
    joint: model.getObjectByName(name.split(".")[0])!,
    curves: clips.map(clip => (clip.tracks.find(t => t.name === name) as unknown as { createInterpolant(): Interpolant } | undefined)?.createInterpolant()),
  }));
  const paths = sources.map(source => (source.animations[0].tracks.find(t => /Hips\.position$/i.test(t.name)) as unknown as { createInterpolant(): Interpolant }).createInterpolant());
  const ends = Object.values(RISE).map(({ clip, to }) => new Vector3().fromArray(paths[clip].evaluate(to) as unknown as number[]));
  return {
    joints,
    /** Where the hips are, from the spot the body will stand on. */
    travel(side: Side, time: number, out: Vector3) {
      const { clip } = RISE[side], end = ends[clip];
      out.fromArray(paths[clip].evaluate(time) as unknown as number[]);
      return out.set(out.x - end.x, out.y, out.z - end.z).multiplyScalar(standing / end.y);
    },
    turn: (i: number, side: Side, time: number, out: Quaternion) => {
      const curve = joints[i].curves[RISE[side].clip];
      return curve ? out.fromArray(curve.evaluate(time) as unknown as number[]) : undefined;
    },
  };
}

/**
 * A heavy blow throws a living enemy off its feet: a real ragdoll flies,
 * tumbles and slides to rest, then the enemy gets up where it landed.
 */
export class Knockdown {
  private fall?: Thrown;
  private motion?: ReturnType<typeof riseMotion>;
  private age = 0;
  private lying = 0;
  private rising = -1;
  private gather = GATHER;
  private side: Side = "back";
  /** Fades the last pose of the rise into the enemy's own. */
  private fade = 0;
  private readonly hips: Object3D;
  private readonly body: { joint: Object3D; own: Quaternion; from: Quaternion }[] = [];
  private readonly ownHips = new Vector3();
  private readonly fromHips = new Vector3();
  private readonly spot = new Vector3();
  private readonly eye = new Vector3();
  private readonly standing: number;
  /** Arms and legs, with the height at which the hand or the ankle touches the floor. */
  private readonly limbs: { bones: [Object3D, Object3D, Object3D]; leg: boolean; touch: number }[];
  private blended = false;
  readonly torso: { center: Object3D; ends: Object3D[] };

  constructor(private readonly physics: Physics, private readonly model: Object3D, private readonly kind: EnemyKind,
    private readonly sources: Group[]) {
    const bone = (name: string) => model.getObjectByName("mixamorig" + name)!;
    this.hips = bone("Hips");
    this.torso = { center: bone("Spine1"), ends: [this.hips, bone("Spine2")] };
    model.updateWorldMatrix(true, true);
    this.standing = this.hips.getWorldPosition(new Vector3()).y - model.getWorldPosition(v).y;
    this.limbs = ["Left", "Right"].flatMap(side => [["UpLeg", "Leg", "Foot"], ["Arm", "ForeArm", "Hand"]].map((names, arm) => {
      const bones = names.map(name => bone(side + name)) as [Object3D, Object3D, Object3D];
      return { bones, leg: !arm, touch: arm ? 0.06 : bones[2].getWorldPosition(w).y - v.y };
    }));
    this.hips.traverse(joint => {
      if (!(joint as Mesh).isMesh) this.body.push({ joint, own: new Quaternion(), from: new Quaternion() });
    });
  }

  get active() { return !!this.fall || this.rising >= 0; }
  /** Close enough to the floor for a blade to strike down at it. */
  get low() { return this.fall ? this.age > 0.45 : this.rising >= 0 && this.rising < 0.9; }

  start(dir: Vector3, options: { velocity?: Vector3; missing?: ReadonlySet<Limb>; power?: number; bias?: number; stop?: number; reel?: { motion: JointMotion; reset(): void } } = {}) {
    if (this.active) return;
    this.restore();
    this.fade = 0;
    this.keep();
    this.model.updateWorldMatrix(true, true);
    const point = this.torso.center.getWorldPosition(new Vector3());
    const heading = dir.clone().setY(0).normalize();
    this.fall = new Thrown(this.physics, {
      model: this.model, kind: this.kind, missing: options.missing, point, dir: heading,
      velocity: options.velocity ?? new Vector3(), bias: options.bias ?? MathUtils.randFloatSpread(1.6),
    });
    const power = options.power ?? 1;
    // A body that loses its balance goes on with the motion of its limbs. A blow launches it.
    if (options.reel) {
      this.fall.drive(options.reel.motion);
      // Remember the enemy's own pose below the reel, and keep showing the body as it is.
      for (const { joint, from } of this.body) from.copy(joint.quaternion);
      this.fromHips.copy(this.hips.position);
      options.reel.reset();
      this.keep();
      for (const { joint, from } of this.body) joint.quaternion.copy(from);
      this.hips.position.copy(this.fromHips);
    } else this.fall.launch(heading.multiplyScalar(LAUNCH.back * power).setY(LAUNCH.up * power));
    this.fall.hold(options.stop);
    this.age = this.lying = 0;
    this.rising = -1;
  }

  private keep() {
    for (const { joint, own } of this.body) own.copy(joint.quaternion);
    this.ownHips.copy(this.hips.position);
  }

  /** A blow on the body while it lies there. */
  nudge(point: Vector3, dir: Vector3, speed: number) {
    this.fall?.jolt(point, dir, speed);
  }

  /** True while the enemy is off its feet. Moves `brain` along with the body. */
  step(dt: number, brain: Pick<EnemyAgent, "position" | "yaw" | "home">, terrain: Pick<Terrain, "ground" | "clear">) {
    if (this.fall) this.tumble(dt, brain, terrain, this.fall);
    else if (this.rising >= 0) this.rise(dt, brain);
    return this.active;
  }

  private tumble(dt: number, brain: Pick<EnemyAgent, "position" | "yaw" | "home">, terrain: Pick<Terrain, "ground" | "clear">, fall: Thrown) {
    this.age += dt;
    fall.update(dt);
    const hips = this.hips.getWorldPosition(this.spot);
    // Out of the level: back to its post.
    if (hips.y < brain.home.y - 25 || this.age > 6) {
      brain.position.copy(brain.home);
      this.model.visible = true;
      this.blended = true;
      this.release(true);
      return;
    }
    const floor = terrain.ground(hips.x, hips.z, hips.y + 0.4, 2.2);
    brain.position.set(hips.x, floor?.y ?? hips.y - 0.2, hips.z);
    this.lying = fall.quiet ? this.lying + dt : 0;
    if (!floor || (this.lying < LIE && this.age < 3.2)) return;
    this.reroot(brain, floor.y);
    // The rise travels a little. Not to the far side of a wall.
    this.hips.getWorldPosition(this.eye).y = floor.y + 0.5;
    if (!terrain.clear(this.eye, this.spot.copy(brain.position).setY(this.eye.y))) brain.position.set(this.eye.x, floor.y, this.eye.z);
    // Too close to a wall to stand up straight: shuffle away from it.
    for (let i = 0; i < 5; i++) {
      w.setScalar(0);
      for (let k = 0; k < 8; k++) {
        v.set(Math.sin(k * Math.PI / 4), 0, Math.cos(k * Math.PI / 4));
        if (!terrain.clear(this.spot.copy(brain.position).setY(floor.y + 0.95), this.eye.copy(this.spot).addScaledVector(v, 0.42))) w.sub(v);
      }
      if (w.lengthSq() < 0.01) break;
      brain.position.addScaledVector(w.normalize(), 0.11);
    }
    this.reroot(brain, floor.y, true);
    // The further the hips are from where the recording has them, the longer it takes to crawl there.
    const start = this.motion!.travel(this.side, RISE[this.side].from, v).applyAxisAngle(UP, brain.yaw).add(brain.position);
    this.gather = GATHER + 0.4 * start.distanceTo(this.hips.getWorldPosition(w));
    this.rising = 0;
  }

  /** The same pose of the limbs, seen from a root that stands on the ground. */
  private reroot(brain: Pick<EnemyAgent, "position" | "yaw">, floor: number, placed = false) {
    const { hips, model, body } = this;
    this.motion ??= riseMotion(model, this.sources, this.standing);
    const chest = this.torso.ends[1].getWorldPosition(new Vector3()), pelvis = hips.getWorldPosition(new Vector3());
    const left = model.getObjectByName("mixamorigLeftUpLeg")!.getWorldPosition(new Vector3());
    const right = model.getObjectByName("mixamorigRightUpLeg")!.getWorldPosition(new Vector3());
    const spine = chest.sub(pelvis);
    const front = left.sub(right).cross(spine);
    this.side = front.y > 0 ? "back" : "front";
    const crown = spine.multiplyScalar(RISE[this.side].head);
    if (Math.hypot(crown.x, crown.z) > 0.05) brain.yaw = Math.atan2(crown.x, crown.z);
    // Stand where the recording ends if it starts at these hips.
    if (!placed) {
      const start = this.motion.travel(this.side, RISE[this.side].from, v).applyAxisAngle(UP, brain.yaw);
      brain.position.set(pelvis.x - start.x, floor, pelvis.z - start.z);
    }
    const facing = hips.getWorldQuaternion(new Quaternion());
    this.stand(brain);
    hips.position.copy(hips.parent!.worldToLocal(pelvis));
    hips.quaternion.copy(hips.parent!.getWorldQuaternion(q).invert().multiply(facing));
    for (const { joint, from } of body) from.copy(joint.quaternion);
    this.fromHips.copy(hips.position);
    this.fall?.dispose();
    this.fall = undefined;
  }

  /** Put the root of the model on the brain's spot. */
  private stand({ position, yaw }: Pick<EnemyAgent, "position" | "yaw">) {
    const { model } = this;
    model.position.copy(position);
    model.parent?.worldToLocal(model.position);
    model.rotation.set(0, yaw, 0);
    model.updateWorldMatrix(true, true);
  }

  private rise(dt: number, brain: Pick<EnemyAgent, "position" | "yaw">) {
    const { from, to } = RISE[this.side];
    this.rising += dt;
    const gather = MathUtils.smoothstep(this.rising, 0, this.gather);
    const time = Math.min(to, from + Math.max(0, this.rising - 0.12) * RISE_RATE);
    this.stand(brain);
    const { motion, hips } = this;
    for (const { joint, from: start } of this.body) joint.quaternion.copy(start);
    for (const [i, { joint }] of motion!.joints.entries()) {
      const goal = motion!.turn(i, this.side, time, turn);
      if (goal) joint.quaternion.slerp(goal, gather);
    }
    motion!.travel(this.side, time, v).applyAxisAngle(UP, brain.yaw).add(brain.position);
    hips.position.lerpVectors(this.fromHips, hips.parent!.worldToLocal(v), gather);
    this.model.updateMatrixWorld(true);
    this.ground(brain.position.y);
    if (time < to) return;
    // Hand the pose back: the enemy's own motion takes over from here.
    for (const { joint, from: last } of this.body) last.copy(joint.quaternion);
    this.fromHips.copy(hips.position);
    this.rising = -1;
    this.fade = 1;
    this.blended = true;
  }

  /** Legs of another length than the recorded ones still end on their soles,
   * and no hand passes through the floor while the limbs gather. */
  private ground(floor: number) {
    const { hips, limbs } = this;
    const at = hips.getWorldPosition(v), upright = MathUtils.smoothstep((at.y - floor) / this.standing, 0.4, 0.75);
    let gap = Infinity;
    for (const { bones, leg, touch } of limbs) if (leg) gap = Math.min(gap, bones[2].getWorldPosition(w).y - floor - touch);
    if (upright && gap > 0) {
      at.y -= gap * upright;
      hips.position.copy(hips.parent!.worldToLocal(at));
      hips.updateMatrixWorld(true);
    }
    for (const { bones: [root, middle, end], leg, touch } of limbs) {
      const low = floor + (leg ? Math.min(touch, 0.08 + upright) : touch);
      const goal = end.getWorldPosition(this.spot);
      if (goal.y >= low) continue;
      goal.y = low;
      const elbow = middle.getWorldPosition(v), upper = root.getWorldPosition(w).distanceTo(elbow);
      placeElbow(root, middle, end, upper, elbow.distanceTo(end.getWorldPosition(w)), goal);
      // The second link then points at the goal.
      const from = end.getWorldPosition(v).sub(middle.getWorldPosition(w)).normalize();
      rotateBoneWorld(middle, q.setFromUnitVectors(from, goal.sub(w).normalize()));
    }
  }

  /** Before the enemy poses itself: back to the exact pose its mixer left,
   * which skips the tracks that did not change. */
  restore() {
    if (!this.blended) return;
    this.blended = false;
    for (const { joint, own } of this.body) joint.quaternion.copy(own);
    this.hips.position.copy(this.ownHips);
  }

  /** After the enemy posed itself: ease out of the rise. */
  blend(dt: number) {
    if (!this.fade) return;
    this.fade = Math.max(0, this.fade - dt / SETTLE);
    const weight = MathUtils.smoothstep(this.fade, 0, 1);
    this.blended = true;
    for (const { joint, own, from } of this.body) {
      own.copy(joint.quaternion);
      joint.quaternion.slerp(from, weight);
    }
    this.ownHips.copy(this.hips.position);
    this.hips.position.lerp(this.fromHips, weight);
  }

  /** Speed of the flight, for the ragdoll of a body killed in the air. */
  get velocity() { return this.fall?.speed; }

  /** Leave the body as it lies: it is dead, or crawls on from here. */
  collapse(brain: Pick<EnemyAgent, "position" | "yaw">) {
    if (this.fall) this.reroot(brain, brain.position.y);
    this.release();
  }

  release(back = false) {
    if (back) this.restore();
    this.fall?.dispose();
    this.fall = undefined;
    this.rising = -1;
    this.fade = 0;
    this.blended = false;
  }
}
