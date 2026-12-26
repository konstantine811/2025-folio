import { MathUtils, Quaternion, Vector3, type Object3D } from "three";
import { setBoneWorldQuaternion } from "../../../character-controller/character-animation/ik-utils";
import type { BladeBlow } from "../../../character-controller/rifle/rifle-targets";
import type { EnemyAgent } from "./enemy-actor";
import type { Terrain } from "./enemy-navigation";
import { catchingSteps } from "./injured-motion";
import curves from "./stagger-curves.json";

type Clip = "side" | "back" | "fold";
/** Recorded frame (30 Hz) at which the body is thrown furthest, and the way
 * the head goes there, as a yaw from the character's own forward. */
const PEAK: Record<Clip, { frame: number; yaw: number }> = {
  side: { frame: 9, yaw: -Math.PI / 2 },
  back: { frame: 14, yaw: Math.PI },
  fold: { frame: 12, yaw: 0 },
};
/** The body is in its struck pose this soon after contact. The rest is recovery. */
const SNAP = 0.05;
/** Share of the throw that shows at once. It deepens a little while time stands still. */
const STRUCK = 0.8;
const RATE = 1.12;

const UP = new Vector3(0, 1, 0);
const v = new Vector3(), w = new Vector3();
const q = new Quaternion(), turn = new Quaternion(), basis = new Quaternion(), inverse = new Quaternion();
const yawOf = (d: Vector3) => Math.atan2(d.x, d.z);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** `power` overrides the share of the recorded throw, for blows lighter than a blade. */
export type Blow = BladeBlow & { power?: number };

/** The recordings a blow plays: which, how much of each, and turned by how much. */
type Layer = { clip: Clip; weight: number; yaw: number; mirror: boolean };

/** The throw of the upper body, layered over any standing Mixamo pose. */
export class ThrownPose {
  private layers: Layer[] = [];
  private age = Infinity;
  private stop = 0;
  private facing = 0;
  private readonly joints = curves.joints.map(name => ({
    name: "mixamorig" + name, arm: /Arm/.test(name), last: new Quaternion(), from: new Quaternion(),
  }));
  private readonly shift = new Vector3();
  private readonly fromShift = new Vector3();

  get active() { return this.age < this.seconds; }
  /** Time stands still for both fighters. */
  get holding() { return this.age < this.stop; }
  /** Time for the enemy's own pose: it drops what it was doing at once, then hangs frozen. */
  beat(dt: number) { return this.age <= SNAP ? dt * 2.6 : this.holding ? 0 : dt; }
  get sinceStop() { return Math.max(0, this.age - this.stop); }
  private get seconds() {
    return this.layers.length ? this.stop + Math.max(...this.layers.map(({ clip }) => (curves[clip].length - 1 - PEAK[clip].frame) / 30 / RATE)) : 0;
  }

  /** `dir` is where the blade drives the body, `facing` the yaw of the body. */
  start(dir: Vector3, facing: number, { side, force, stop, power: share }: Blow) {
    for (const joint of this.joints) joint.from.copy(joint.last);
    this.fromShift.copy(this.shift);
    this.facing = facing;
    const way = wrap(yawOf(dir) - facing);
    const power = share ?? MathUtils.clamp(0.72 + 0.28 * force, 0.8, 1.15);
    // Struck from behind it folds over its own feet, otherwise it opens up.
    const behind = Math.abs(way) < 1.05;
    const main: Clip = behind ? "fold" : "back";
    const layer = (clip: Clip, weight: number, goal: number, mirror = false): Layer =>
      ({ clip, weight: weight * power, mirror, yaw: wrap(goal - (mirror ? -1 : 1) * PEAK[clip].yaw) });
    // The edge drags the shoulders along with it. The impulse leads the cut by
    // a third of a turn, the drag itself goes further to that side.
    const drag = side ? wrap(way + 0.62 * side) : 0;
    const mirror = Math.sin(drag) > 0;
    this.layers = side ? [layer("side", 0.95, drag, mirror), layer(main, 0.5, way)] : [layer(main, 1, way)];
    this.stop = Math.max(stop, SNAP);
    this.age = 0;
  }

  step(dt: number) { this.age += dt; }

  private frame(clip: Clip) {
    const { frame: peak } = PEAK[clip];
    if (this.age < SNAP) return STRUCK * peak * Math.sin(this.age / SNAP * Math.PI / 2);
    if (this.holding) return peak * MathUtils.mapLinear(this.age, SNAP, Math.max(this.stop, SNAP + 0.001), STRUCK, 1);
    return peak + this.sinceStop * 30 * RATE;
  }

  /** Throw the body above its legs. Returns where the ankles were, for the
   * steps that catch it. `save` is called on every joint before it changes. */
  lay(model: Object3D, hipsHeight: number, arms: boolean, save: (bone: Object3D) => void) {
    const hips = model.getObjectByName("mixamorigHips")!;
    const legs = ["Left", "Right"].map(side => {
      const [thigh, knee, ankle] = ["UpLeg", "Leg", "Foot"].map(name => model.getObjectByName("mixamorig" + side + name)!);
      for (const bone of [thigh, knee, ankle]) save(bone);
      return { thigh, turn: thigh.getWorldQuaternion(new Quaternion()), sole: ankle.getWorldPosition(new Vector3()) };
    });
    const shift = this.apply(model, hipsHeight, arms, save);
    hips.position.copy(hips.parent!.worldToLocal(hips.getWorldPosition(v).add(shift)));
    hips.updateWorldMatrix(false, true);
    // The pelvis turns over the legs, the legs stay under it.
    for (const { thigh, turn: own } of legs) setBoneWorldQuaternion(thigh, own);
    return legs.map(leg => leg.sole);
  }

  /** Add the throw to the pose. */
  private apply(model: Object3D, hipsHeight: number, arms: boolean, save: (bone: Object3D) => void) {
    const blend = MathUtils.smoothstep(this.age, 0, SNAP);
    const samples = this.layers.map(layer => {
      const frames = curves[layer.clip], at = Math.min(this.frame(layer.clip), frames.length - 1.001);
      const i = Math.floor(at);
      return { layer, a: frames[i], b: frames[i + 1], t: at - i, out: 1 - MathUtils.smoothstep(at / (frames.length - 1), 0.7, 1) };
    });
    this.shift.setScalar(0);
    for (const { layer, a, b, t, out } of samples) {
      v.set(a[0], a[1], a[2]).lerp(w.set(b[0], b[1], b[2]), t);
      if (layer.mirror) v.x *= -1;
      this.shift.addScaledVector(v.applyAxisAngle(UP, this.facing + layer.yaw), layer.weight * out * hipsHeight);
    }
    this.shift.lerp(this.fromShift, 1 - blend);
    const own = this.joints.map(({ name, arm }) => {
      const bone = arm && !arms ? undefined : model.getObjectByName(name);
      return bone && { bone, world: bone.getWorldQuaternion(new Quaternion()) };
    });
    for (const [j, joint] of this.joints.entries()) {
      const found = own[j];
      if (!found) continue;
      joint.last.identity();
      for (const { layer, a, b, t, out } of samples) {
        // The other side of the body shows the mirrored recording.
        const source = layer.mirror && joint.arm ? j < 8 ? j + 2 : j - 2 : j;
        turn.fromArray(a, 3 + source * 4).slerp(q.fromArray(b, 3 + source * 4), t).normalize();
        if (layer.mirror) turn.set(turn.x, -turn.y, -turn.z, turn.w);
        basis.setFromAxisAngle(UP, this.facing + layer.yaw);
        turn.premultiply(basis).multiply(inverse.copy(basis).invert());
        joint.last.premultiply(q.identity().slerp(turn, Math.min(1, layer.weight * out)));
      }
      joint.last.slerp(joint.from, 1 - blend);
      save(found.bone);
      setBoneWorldQuaternion(found.bone, found.world.premultiply(joint.last));
    }
    return this.shift;
  }

  reset() {
    this.age = Infinity;
    this.layers = [];
    this.shift.setScalar(0);
    for (const joint of this.joints) joint.last.identity();
  }
}

/**
 * What a blade does to an enemy that stays on its feet. Both fighters freeze
 * on contact with the body already thrown along the cut, then the enemy is
 * driven back and catches itself with real steps. It cannot act meanwhile.
 */
export class BladeStagger {
  private readonly pose = new ThrownPose();
  private steps?: ReturnType<typeof catchingSteps>;
  private readonly heading = new Vector3();
  private readonly next = new Vector3();
  private readonly saved = new Map<Object3D, Quaternion>();
  private hips?: Object3D;
  private readonly seat = new Vector3();
  private arms = true;
  private height = 1;

  get active() { return this.pose.active; }
  /** Old enough for the next round of a burst to throw the body again. */
  get spent() { return this.pose.sinceStop > 0.26; }
  beat(dt: number) { return this.pose.beat(dt); }

  /** `arms`: nothing in the hands, so they fly out with the blow. */
  start(model: Object3D, yaw: number, dir: Vector3, blow: Blow, arms: boolean) {
    this.heading.copy(dir).setY(0).normalize();
    if (!this.heading.lengthSq()) return;
    this.arms = arms;
    // The feet start from where they are on screen now.
    model.updateWorldMatrix(true, true);
    this.steps = catchingSteps(model, this.heading, 0.26 + 0.3 * blow.force);
    this.hips = model.getObjectByName("mixamorigHips")!;
    this.height = this.hips.getWorldPosition(v).y - model.getWorldPosition(w).y;
    this.pose.start(this.heading, yaw, blow);
  }

  /** Driven back over open ground. */
  advance(dt: number, brain: EnemyAgent, terrain: Pick<Terrain, "advance">) {
    const { steps, pose } = this;
    if (!steps) return;
    const before = steps.travel(pose.sinceStop);
    pose.step(dt);
    const gain = steps.travel(pose.sinceStop) - before;
    if (gain > 0 && terrain.advance(brain, this.heading.x * gain, this.heading.z * gain, this.next)) brain.position.copy(this.next);
  }

  /** Over the enemy's own standing pose, with the model at its new place. */
  apply(model: Object3D) {
    const { steps, hips } = this;
    if (!steps || !hips) return;
    model.updateWorldMatrix(true, true);
    const save = (bone: Object3D) => { if (!this.saved.has(bone)) this.saved.set(bone, bone.quaternion.clone()); };
    this.seat.copy(hips.position);
    steps.pose(this.pose.sinceStop, this.pose.lay(model, this.height, this.arms, save));
  }

  /** Before the enemy poses itself again. */
  restore() {
    if (!this.saved.size) return;
    for (const [bone, rotation] of this.saved) bone.quaternion.copy(rotation);
    this.saved.clear();
    this.hips?.position.copy(this.seat);
  }

  reset() {
    this.restore();
    this.pose.reset();
    this.steps = undefined;
  }
}
