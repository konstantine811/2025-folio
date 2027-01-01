import { MathUtils, Quaternion, Vector3, type Object3D } from "three";
import { placeElbow, rotateBoneWorld, setBoneWorldQuaternion, solveTwoBone } from "./ik-utils";

const { smoothstep, damp, lerp, clamp } = MathUtils;
const UP = new Vector3(0, 1, 0);
const f = new Vector3(), l = new Vector3(), at = new Vector3(), v = new Vector3(), w = new Vector3(), pole = new Vector3(), goal = new Vector3(), head = new Vector3();
const q = new Quaternion(), turn = new Quaternion();
const SIDES = ["left", "right"] as const;

const bonesOf = (root: Object3D) => {
  const get = (name: string) => root.getObjectByName("mixamorig" + name);
  const limb = (...names: string[]) => names.map(get);
  const hips = get("Hips"), headBone = get("Head"), neck = get("Neck"), spine = limb("Spine", "Spine1", "Spine2");
  const arms = { left: limb("LeftArm", "LeftForeArm", "LeftHand"), right: limb("RightArm", "RightForeArm", "RightHand") };
  const legs = { left: limb("LeftUpLeg", "LeftLeg", "LeftFoot"), right: limb("RightUpLeg", "RightLeg", "RightFoot") };
  const all = [hips, headBone, neck, ...spine, ...arms.left, ...arms.right, ...legs.left, ...legs.right];
  if (all.some(b => !b)) return;
  return { hips, head: headBone, neck, spine, arms, legs, all } as {
    hips: Object3D; head: Object3D; neck: Object3D; spine: Object3D[]; all: Object3D[];
    arms: Record<"left" | "right", Object3D[]>; legs: Record<"left" | "right", Object3D[]>;
  };
};
type Bones = NonNullable<ReturnType<typeof bonesOf>>;

/** What a layer changed, so the next frame starts from the animation again. */
class Kept {
  private readonly saved: { bone: Object3D; turn: Quaternion; at: Vector3 }[] = [];
  take(bones: Object3D[]) { for (const bone of bones) this.saved.push({ bone, turn: bone.quaternion.clone(), at: bone.position.clone() }); }
  restore() {
    for (let i = this.saved.length - 1; i >= 0; i--) {
      const { bone, turn, at } = this.saved[i];
      bone.quaternion.copy(turn);
      bone.position.copy(at);
    }
    this.saved.length = 0;
  }
}

function plant(root: Object3D, leg: Object3D[], to: Vector3) {
  const [hip, knee, ankle] = leg;
  // The knee keeps to its side and never bends back.
  pole.copy(ankle.getWorldPosition(v)).add(hip.getWorldPosition(w)).multiplyScalar(-.5).add(knee.getWorldPosition(w))
    .addScaledVector(root.getWorldDirection(v), .12).normalize();
  solveTwoBone(hip, knee, ankle, to, pole);
  solveTwoBone(hip, knee, ankle, to, pole);
}

export type StormAir = {
  /** 0…1, after shelter. */
  wind: number; gust: number;
  /** The way the wind blows. */
  x: number; z: number;
};
export type StormPose = {
  moving: boolean;
  /** Leans too, but the arms work. */
  running: boolean;
  /** The plain walk with empty hands plays: its steps may be shortened. */
  walking: boolean;
  /** Arms with nothing else to do. */
  free: { left: boolean; right: boolean };
  /** False in the air, on a climb or lying down. */
  enabled: boolean;
};

/** Share of the usual walk left against the full wind, across it and with it behind. */
const AGAINST = .38, ACROSS = .68, BEHIND = .92;
/** A step against the wind, as a share of a calm one. */
const SHORT = .6;

/**
 * Walking through a storm: short heavy steps, the whole body leaning into the
 * wind, a forearm before the face and the other hand on the chest. Gusts almost
 * stop the hero, in a lull they straighten up. The pace and the pose share one state.
 */
export class StormWalk {
  /** The wind the body feels, smoothed. */
  strength = 0;
  /** What the loop's own travel is multiplied by, so planted feet stay put. */
  stride = 1;
  private gust = 0;
  private air: StormAir = { wind: 0, gust: 0, x: 0, z: 1 };
  /** Metres between the feet along the walk, 0…1: both down at 1. */
  private apart = 0;
  private reach = .2;
  private lean = 0;
  private side = 0;
  private walk = 0;
  private shield = { left: 0, right: 0 };
  private hug = { left: 0, right: 0 };
  private upwind: "left" | "right" = "left";
  private clock = 0;
  private owner?: Object3D;
  private bones?: Bones;
  private readonly steps = new Kept();
  private readonly body = new Kept();

  /** The storm decides the walk: no recorded starts against it. */
  get heavy() { return this.strength > .25; }
  /** 1 straight into the wind, −1 with it behind. */
  private against(yaw: number) { return -(Math.sin(yaw) * this.air.x + Math.cos(yaw) * this.air.z); }

  feel(air: StormAir, dt: number) {
    this.air = air;
    this.clock += dt;
    this.strength = damp(this.strength, air.wind, 3, dt);
    this.gust = damp(this.gust, air.gust, 4, dt);
  }

  /** Share of the usual speed in this direction. Only the walk gives in: a run stays a run. */
  pace(yaw: number, run: boolean) {
    const { strength } = this;
    if (run || strength < .01) return 1;
    const a = this.against(yaw), left = a > 0 ? lerp(ACROSS, AGAINST, a) : lerp(ACROSS, BEHIND, -a);
    // Every step is a push and a stop.
    const step = 1 + .34 * strength * clamp(a + .4, 0, 1) * (1 - 2 * this.apart ** 2);
    return Math.max(.16, (1 - Math.min(1, strength * (.62 + .55 * this.gust)) * (1 - left)) * step);
  }

  restore() {
    this.body.restore();
    this.steps.restore();
  }
  reset() {
    this.restore();
    this.strength = this.lean = this.side = this.walk = this.apart = 0;
    this.stride = 1;
    this.shield = { left: 0, right: 0 };
    this.hug = { left: 0, right: 0 };
  }

  private rig(root: Object3D) {
    if (this.owner !== root) {
      this.reset();
      this.owner = root;
      this.bones = bonesOf(root);
    }
    root.getWorldQuaternion(q);
    f.set(0, 0, 1).applyQuaternion(q).setY(0).normalize();
    l.set(f.z, 0, -f.x);
    root.getWorldPosition(at);
    return this.bones;
  }

  /** Right after the walk and before the feet meet the ground. */
  step(root: Object3D, dt: number, { walking, moving, enabled }: StormPose) {
    const bones = this.rig(root);
    if (!bones) return;
    const a = clamp(this.against(Math.atan2(f.x, f.z)) + .55, 0, 1);
    this.walk = damp(this.walk, walking && moving && enabled ? this.strength * a : 0, 7, dt);
    const k = this.stride = 1 - (1 - SHORT) * smoothstep(this.walk, 0, .7);
    const [lf, rf] = SIDES.map(side => bones.legs[side][2].getWorldPosition(side === "left" ? v : w).sub(at).dot(f));
    const gap = Math.abs(lf - rf);
    this.reach = Math.max(gap, this.reach - dt * .05, .15);
    this.apart = damp(this.apart, moving ? gap / this.reach : 1, 18, dt);
    if (k > .995) return;
    const legs = [...bones.legs.left, ...bones.legs.right];
    this.steps.take(legs);
    for (const side of SIDES) {
      const leg = bones.legs[side];
      leg[2].getWorldPosition(goal);
      goal.addScaledVector(f, -v.subVectors(goal, at).dot(f) * (1 - k));
      // Feet apart for balance.
      goal.addScaledVector(l, (side === "left" ? 1 : -1) * .028 * this.walk);
      plant(root, leg, goal);
    }
  }

  /** Over the finished pose, before the hands find walls. */
  apply(root: Object3D, dt: number, { moving, running, free, enabled }: StormPose) {
    const bones = this.rig(root);
    if (!bones || dt <= 0) return;
    const { strength, gust } = this, power = enabled ? strength : 0;
    const a = -(f.x * this.air.x + f.z * this.air.z), c = l.x * this.air.x + l.z * this.air.z;
    const go = running ? .5 : moving ? 1 : .55, hit = .72 + .4 * gust;
    const wobble = Math.sin(this.clock * 2.7) * .5 + Math.sin(this.clock * 4.9 + 1) * .3;
    this.lean = damp(this.lean, power * go * hit * (a > 0 ? .1 + .3 * a : .1 + .12 * a) + power * .02 * wobble, 4.5, dt);
    this.side = damp(this.side, -power * hit * c * (.1 + .07 * go) + power * .018 * wobble, 4, dt);
    // The arm that meets the wind first covers the face.
    if (Math.abs(c) > .35) this.upwind = c < 0 ? "left" : "right";
    const cover = power * smoothstep(a, -.1, .5) * clamp(.55 + .75 * gust, 0, 1);
    const front = free[this.upwind] ? this.upwind : this.upwind === "left" ? "right" : "left";
    for (const side of SIDES) {
      const may = enabled && !running && free[side] ? 1 : 0;
      this.shield[side] = damp(this.shield[side], side === front ? may * smoothstep(cover, .12, .62) : 0, may ? 3.4 : 9, dt);
      this.hug[side] = damp(this.hug[side], side !== front ? may * smoothstep(power, .15, .6) * smoothstep(a, -.55, -.25) * .86 : 0, may ? 3 : 9, dt);
    }
    if (Math.abs(this.lean) + Math.abs(this.side) + this.shield.left + this.shield.right + this.hug.left + this.hug.right < .004) return;
    this.body.take(bones.all);

    const feet = SIDES.map(side => bones.legs[side][2].getWorldPosition(new Vector3()));
    const { hips } = bones, high = hips.getWorldPosition(v).y - at.y;
    // The weight hangs ahead of the feet. They stay where they are.
    hips.getWorldPosition(goal);
    goal.addScaledVector(f, Math.sin(this.lean) * high * .5).addScaledVector(l, Math.sin(this.side) * high * .5);
    goal.y -= high * ((1 - Math.cos(this.lean)) * .6 + .055 * power * (moving ? 1 : .7));
    hips.parent!.worldToLocal(goal);
    hips.position.copy(goal);
    rotateBoneWorld(hips, turn.setFromAxisAngle(l, this.lean * .8));
    rotateBoneWorld(hips, turn.setFromAxisAngle(f, -this.side));
    SIDES.forEach((side, i) => plant(root, bones.legs[side], feet[i]));
    // The back rounds, the chin goes to the chest, the eyes stay on the way.
    const hunch = power * (.1 + .2 * clamp(a + .2, 0, 1)) * hit;
    for (const bone of bones.spine) rotateBoneWorld(bone, turn.setFromAxisAngle(l, hunch / 3));
    rotateBoneWorld(bones.neck, turn.setFromAxisAngle(l, -.3 * (this.lean + hunch)));
    rotateBoneWorld(bones.head, turn.setFromAxisAngle(l, -.3 * (this.lean + hunch) + .05 * power * gust));
    // Away from the side it comes from.
    rotateBoneWorld(bones.head, turn.setFromAxisAngle(UP, clamp(c, -1, 1) * .3 * power));

    bones.head.getWorldPosition(head);
    for (const side of SIDES) {
      const s = smoothstep(this.shield[side], 0, 1), h = smoothstep(this.hug[side], 0, 1);
      if (s + h < .003) continue;
      const [arm, fore, hand] = bones.arms[side], sign = side === "left" ? 1 : -1;
      const before = [arm, fore].map(b => b.quaternion.clone()), flat = hand.quaternion.clone();
      const upper = arm.getWorldPosition(v).distanceTo(fore.getWorldPosition(w)), lower = w.distanceTo(hand.getWorldPosition(goal));
      if (s > h) {
        // The wrist passes the brow on the far side, so the sleeve covers the eyes.
        goal.copy(head).addScaledVector(f, .25 - .03 * gust).addScaledVector(l, -sign * .07);
        goal.y += .07 + .012 * wobble;
        pole.copy(l).multiplyScalar(sign * .9).addScaledVector(f, .45).addScaledVector(UP, -.25);
      } else {
        // A fist holds the collar together.
        bones.spine[2].getWorldPosition(goal);
        goal.addScaledVector(f, .22).addScaledVector(l, sign * .02 + .008 * wobble);
        goal.y += .07;
        pole.copy(l).multiplyScalar(sign * .7).addScaledVector(UP, -.8);
      }
      placeElbow(arm, fore, hand, upper, lower, goal, pole);
      fore.getWorldPosition(w);
      hand.getWorldPosition(v).sub(w).normalize();
      rotateBoneWorld(fore, turn.setFromUnitVectors(v, goal.sub(w).normalize()));
      const weight = Math.max(s, h);
      [arm, fore].forEach((bone, i) => bone.quaternion.copy(before[i].slerp(bone.quaternion, weight)));
      hand.quaternion.copy(flat);
      arm.updateWorldMatrix(false, true);
      if (s > h) {
        // The palm follows the forearm with the back of the hand to the wind.
        fore.getWorldQuaternion(q);
        setBoneWorldQuaternion(hand, hand.getWorldQuaternion(turn).slerp(q, .75 * s));
      }
    }
  }
}
