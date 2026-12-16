import { Euler, Quaternion, Vector3, type Object3D } from "three";
import { rotateBoneWorld, setBoneWorldQuaternion } from "../../../character-controller/character-animation/ik-utils";

const wristPose = new Quaternion().setFromEuler(new Euler(1.41, -.035, .58, "ZYX"));
const lean = new Quaternion().setFromEuler(new Euler(.105, .085, 0));
const glance = new Quaternion().setFromEuler(new Euler(.23, -.31, 0));
const curl = {
  Index: [-.045, .07, .06],
  Middle: [.78, 1.20, .62],
  Ring: [.91, 1.26, .65],
  Pinky: [.98, 1.26, .69],
};

const track = (bone: Object3D) => ({ bone, base: new Quaternion() });

// Both terminals solve the shoulder and elbow backwards from a fingertip.
export class ArmIK {
  private readonly arm;
  private readonly elbow;
  private readonly hand;
  readonly chain;
  private shoulder = new Vector3();
  private wrist = new Vector3();
  private bend = new Vector3();
  private axis = new Vector3();
  private a = new Vector3();
  private b = new Vector3();
  private q = new Quaternion();

  constructor(model: Object3D, side: "Left" | "Right") {
    const bone = (name: string) => model.getObjectByName("mixamorig" + side + name)!;
    this.arm = bone("Arm");
    this.elbow = bone("ForeArm");
    this.hand = bone("Hand");
    this.chain = [this.arm, this.elbow, this.hand].map(track);
  }

  private aim(bone: Object3D, child: Object3D, target: Vector3) {
    const origin = bone.getWorldPosition(this.axis);
    const from = child.getWorldPosition(this.a).sub(origin).normalize();
    const to = this.b.copy(target).sub(origin).normalize();
    rotateBoneWorld(bone, this.q.setFromUnitVectors(from, to));
  }

  place(tip: Vector3, target: Vector3, pose: Quaternion, pole: Vector3, lift: number) {
    const wrist = this.hand.getWorldPosition(this.wrist);
    const turn = this.hand.getWorldQuaternion(this.q).invert().premultiply(pose);
    this.a.subVectors(tip, wrist).applyQuaternion(turn);
    wrist.copy(target).sub(this.a);

    // Analytic shoulder/elbow solution in the plane through the wrist and
    // the outward, downward elbow pole. Never stretch or translate the bones.
    const shoulder = this.arm.getWorldPosition(this.shoulder);
    const joint = this.elbow.getWorldPosition(this.bend);
    const upper = shoulder.distanceTo(joint);
    const lower = joint.distanceTo(this.hand.getWorldPosition(this.b));
    const axis = this.axis.subVectors(wrist, shoulder);
    const d = Math.min(axis.length(), upper + lower - .001);
    axis.normalize();
    const along = (upper * upper - lower * lower + d * d) / (2 * d);
    joint.copy(pole);
    joint.addScaledVector(axis, -joint.dot(axis)).normalize()
      .multiplyScalar(Math.sqrt(Math.max(0, upper * upper - along * along)))
      .addScaledVector(axis, along).add(shoulder);
    this.aim(this.arm, this.elbow, joint);
    this.aim(this.elbow, this.hand, wrist);
    setBoneWorldQuaternion(this.hand, pose);
    for (const { bone, base } of this.chain) bone.quaternion.slerp(base, 1 - lift);
  }
}

const pole = new Vector3(-.52, -1, -.15);

// The mixer owns the rest of the body, including the breathing/weight shift.
export class ReaderArm {
  private readonly spine;
  private readonly neck;
  private readonly arm;
  private readonly tip;
  private readonly fingers;
  private readonly saved;
  private applied = false;
  private a = new Vector3();
  private target = new Vector3();
  private q = new Quaternion();

  constructor(model: Object3D) {
    const bone = (name: string) => model.getObjectByName("mixamorig" + name)!;
    this.spine = bone("Spine1");
    this.neck = bone("Neck");
    this.arm = new ArmIK(model, "Right");
    this.tip = bone("RightHandIndex3");
    this.fingers = Object.entries(curl).flatMap(([name, angles]) => angles.map((angle, i) => ({
      bone: bone("RightHand" + name + (i + 1)),
      pose: new Quaternion().setFromEuler(new Euler(angle, 0, 0)),
    })));
    this.saved = [...this.arm.chain, track(this.spine), track(this.neck), ...this.fingers.map(joint => track(joint.bone))];
  }

  restore() {
    if (!this.applied) return;
    for (const { bone, base } of this.saved) bone.quaternion.copy(base);
    this.applied = false;
  }

  private fingertip() {
    return this.tip.localToWorld(this.a.set(.003, .0294, -.0015));
  }

  reach(pad: Vector3, lift: number, press: number) {
    if (lift === 0) return false;
    for (const { bone, base } of this.saved) base.copy(bone.quaternion);
    this.applied = true;
    rotateBoneWorld(this.spine, this.q.identity().slerp(lean, lift));
    rotateBoneWorld(this.neck, this.q.identity().slerp(glance, lift));
    for (const { bone, pose } of this.fingers) bone.quaternion.slerp(pose, lift);
    this.target.copy(pad).z -= .07 * (1 - press);
    this.arm.place(this.fingertip(), this.target, wristPose, pole, lift);
    return this.fingertip().distanceToSquared(pad) < .004 ** 2;
  }
}
