import { MathUtils, Quaternion, Vector3, type Object3D } from "three";
import { RIFLE_POINTS } from "../rifle/rifle-config";
import { placeElbow, rotateBoneWorld, setBoneWorldQuaternion } from "./ik-utils";

const MAX_SHOULDER_SWING = MathUtils.degToRad(25);
const from = new Vector3(), to = new Vector3(), axis = new Vector3();
const turn = new Quaternion(), wristRotation = new Quaternion();

function armOf(bones: Map<string, Object3D>, side: "left" | "right") {
  const shoulder = bones.get(side + "shoulder");
  const arm = bones.get(side + "arm"), fore = bones.get(side + "forearm"), hand = bones.get(side + "hand");
  if (!arm || !fore || !hand) return;
  return {
    shoulder, arm, fore, hand, joints: shoulder ? [shoulder, arm, fore, hand] : [arm, fore, hand],
    anchor: new Vector3(), start: new Vector3(), offset: new Vector3(), goal: new Vector3(),
    swing: new Quaternion(), upper: 0, lower: 0, limit: 0,
  };
}
type Arm = NonNullable<ReturnType<typeof armOf>>;

function measure(a: Arm, pivot: Vector3) {
  a.arm.getWorldPosition(a.start);
  a.shoulder?.getWorldPosition(a.anchor);
  a.fore.getWorldPosition(from);
  a.hand.getWorldPosition(a.offset);
  // Measure after individual bone edits so their existing offsets survive.
  a.upper = from.distanceTo(a.start);
  a.lower = from.distanceTo(a.offset);
  a.limit = Math.max(a.start.distanceTo(a.offset), a.upper + a.lower - 0.001);
  a.offset.sub(pivot);
}

// Keep the shoulder still while the elbow can do the work. Beyond that,
// swing the clavicle just enough to put the target back within reach.
function reachable(a: Arm, pivot: Vector3, rotation: Quaternion) {
  a.goal.copy(a.offset).applyQuaternion(rotation).add(pivot);
  a.swing.identity();
  const d = a.goal.distanceTo(a.start);
  if (d <= a.limit) return d > Math.abs(a.upper - a.lower) + 0.0001;
  if (!a.shoulder) return false;
  from.subVectors(a.start, a.anchor);
  to.subVectors(a.goal, a.anchor);
  const radius = from.length(), distance = to.length();
  if (distance > radius + a.limit || radius * distance < 1e-10) return false;
  const cos = (radius ** 2 + distance ** 2 - a.limit ** 2) / (2 * radius * distance);
  const angle = from.angleTo(to) - Math.acos(MathUtils.clamp(cos, -1, 1));
  if (angle > MAX_SHOULDER_SWING) return false;
  axis.crossVectors(from, to);
  if (axis.lengthSq() < 1e-14) return false;
  a.swing.setFromAxisAngle(axis.normalize(), angle);
  return true;
}

function moveArm(a: Arm, rotation: Quaternion) {
  a.hand.getWorldQuaternion(wristRotation).premultiply(rotation);
  if (a.shoulder && a.swing.w !== 1) rotateBoneWorld(a.shoulder, a.swing);
  placeElbow(a.arm, a.fore, a.hand, a.upper, a.lower, a.goal);
  a.fore.getWorldPosition(axis);
  a.hand.getWorldPosition(from).sub(axis).normalize();
  to.subVectors(a.goal, axis).normalize();
  rotateBoneWorld(a.fore, turn.setFromUnitVectors(from, to));
  setBoneWorldQuaternion(a.hand, wristRotation);
}

/** Move the already posed grip as a rigid unit, including individual wrist
 * edits and the animated release of the support hand during a reload. */
export class GripMotion {
  private right: Arm | undefined;
  private left: Arm | undefined;
  private pivot = new Vector3();
  private target = new Vector3();
  private rotation = new Quaternion();
  private delta = new Quaternion();
  private shift = new Vector3();

  constructor(bones: Map<string, Object3D>) {
    this.right = armOf(bones, "right");
    this.left = armOf(bones, "left");
  }

  move(item: Object3D, rifle: boolean, local: Quaternion, mm: Vector3, remember: (node: Object3D) => void) {
    const right = this.right, left = rifle ? this.left : undefined;
    if (!right || (rifle && !left)) return 0;
    if (mm.lengthSq() === 0 && Math.abs(local.w) === 1) return 1;

    item.getWorldQuaternion(turn);
    this.shift.copy(mm).multiplyScalar(0.001).applyQuaternion(turn);
    this.delta.copy(turn).multiply(local).multiply(turn.invert()).normalize();
    if (rifle) item.localToWorld(this.pivot.copy(RIFLE_POINTS.grip));
    else item.getWorldPosition(this.pivot);
    measure(right, this.pivot);
    if (left) measure(left, this.pivot);

    // Constrain both wrists by the same fraction. Clamping them separately
    // would pull the support hand off the gun on a long reach.
    const fits = (t: number) => {
      this.rotation.identity().slerp(this.delta, t);
      this.target.copy(this.pivot).addScaledVector(this.shift, t);
      return reachable(right, this.target, this.rotation) && (!left || reachable(left, this.target, this.rotation));
    };
    let amount = 1;
    if (!fits(1)) {
      let lo = 0, hi = 1;
      for (let i = 0; i < 13; i++) {
        const t = (lo + hi) / 2;
        if (fits(t)) lo = t;
        else hi = t;
      }
      if (lo === 0 || !fits(lo)) return 0;
      amount = lo;
    }
    right.joints.forEach(remember);
    moveArm(right, this.rotation);
    if (left) {
      left.joints.forEach(remember);
      moveArm(left, this.rotation);
    }
    // The rifle already follows the right wrist. The torch is a separate
    // object in the scene, and its beam reads this transform in Play.
    if (!rifle) {
      remember(item);
      item.getWorldQuaternion(turn).premultiply(this.rotation);
      item.position.copy(this.target);
      if (item.parent) {
        item.parent.worldToLocal(item.position);
        turn.premultiply(item.parent.getWorldQuaternion(wristRotation).invert());
      }
      item.quaternion.copy(turn);
    }
    return amount;
  }
}
