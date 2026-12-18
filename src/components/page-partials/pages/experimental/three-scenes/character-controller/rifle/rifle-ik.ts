import { MathUtils, Matrix4, Quaternion, Vector3, type Object3D } from "three";
import { placeElbow, rotateBoneWorld, setBoneWorldQuaternion } from "../character-animation/ik-utils";
import { RELOAD, RIFLE_POINTS } from "./rifle-config";
import { reloadWrist } from "./rifle-reload";
import { HAND_TO_BARREL, type RifleGrip } from "./rifle-grip";

const UP = new Vector3(0, 1, 0);
const OPEN_HAND = new Quaternion();
const basis = new Matrix4();
const barrel = new Quaternion();
const aimRotation = new Quaternion();
const body = new Quaternion();
const pivot = new Vector3();
const rightWrist = new Vector3();
const leftWrist = new Vector3();
const leftRotation = new Quaternion();
const forward = new Vector3();
const shoulder = new Vector3();
const elbow = new Vector3();
const hand = new Vector3();
const reach = new Vector3();
const from = new Vector3();
const to = new Vector3();
const turn = new Quaternion();
const rotation = new Quaternion();
const swing = new Quaternion();
const local = new Vector3();
const side = new Vector3();
const unbarrel = new Quaternion();
const detour = new Vector3();
// Receiver, handguard and stock as an ellipse round the bore, in rifle metres:
// the metal is ±0.02 wide and 0.14–0.25 high, plus the thickness of a palm.
const BODY = { x: 0.0015, y: 0.195, rx: 0.045, ry: 0.075, back: -0.44, front: 0.34 };

type Arm = RifleGrip["right"];

/** Push a wrist out of the weapon, radially from the bore. A blend between
 * two holds then goes round the receiver instead of through it. */
function clearRifle(point: Vector3, grip: RifleGrip, weight: number) {
  const { right, scale } = grip;
  local.subVectors(point, rightWrist).applyQuaternion(unbarrel.copy(barrel).invert()).divideScalar(scale).add(right.wrist);
  const along = MathUtils.smoothstep(local.z, BODY.back - 0.05, BODY.back)
    * (1 - MathUtils.smoothstep(local.z, BODY.front, BODY.front + 0.05));
  const dx = (local.x - BODY.x) / BODY.rx, dy = (local.y - BODY.y) / BODY.ry;
  const r = Math.hypot(dx, dy);
  if (r >= 1 || along * weight <= 0) return false;
  const push = (1 / Math.max(r, 0.2) - 1) * along * weight * scale;
  point.add(local.set(dx * BODY.rx, dy * BODY.ry, 0).multiplyScalar(push).applyQuaternion(barrel));
  return true;
}

/** Swing the animated bend plane with the new reach, then solve the elbow
 * and wrist positions independently. Neither joint changes bone length.
 * With `around`, the path takes `detour` (rifle metres, weapon axes) and the
 * wrist stays outside the weapon, also while the clip owns the hand. */
function placeArm(arm: Arm, goal: Vector3, weight: number, orientation?: Quaternion, around?: RifleGrip, keep = 0) {
  if (weight <= 0 && !around) return;
  arm.hand.getWorldPosition(hand);
  reach.lerpVectors(hand, goal, weight);
  if (around) {
    reach.add(side.copy(detour).multiplyScalar(around.scale).applyQuaternion(barrel));
    if (!clearRifle(reach, around, keep) && weight <= 0) return;
  }
  arm.hand.getWorldQuaternion(rotation).slerp(orientation ?? turn.copy(barrel).multiply(arm.rotation), weight);

  placeElbow(arm.arm, arm.fore, arm.hand, arm.upper, arm.lower, reach);
  arm.fore.getWorldPosition(elbow);
  to.subVectors(reach, elbow).normalize();
  // A palm-up pose can contain almost half a turn of roll at the wrist
  // in the FBX. Roll the forearm with the hand to avoid pinching the skin.
  // Both rigs have the wrist on the forearm's local +Y axis.
  turn.setFromUnitVectors(from.copy(UP).applyQuaternion(rotation), to).multiply(rotation);
  if (weight < 1) {
    arm.fore.getWorldQuaternion(swing);
    from.copy(UP).applyQuaternion(swing);
    swing.premultiply(aimRotation.setFromUnitVectors(from, to));
    turn.slerp(swing, 1 - weight);
  }
  setBoneWorldQuaternion(arm.fore, turn);
  setBoneWorldQuaternion(arm.hand, rotation);
}

/** The left hand can release the weapon during reload. The right stays
 * seated, and both poses are expressed in the same moving rifle frame. */
export function solveRifleGrip(
  root: Object3D, grip: RifleGrip, target: Vector3 | null, aim: number, armed: number, reload: number,
  reloadPhase?: number,
) {
  const { right, left, scale, chest } = grip;
  const exchange = reloadPhase !== undefined && grip.hips && reload > 0;
  const hold = exchange ? 1 - reload * MathUtils.smoothstep(reloadPhase, 0.03, 0.12)
    * (1 - MathUtils.smoothstep(reloadPhase, 0.71, 0.81)) : 1 - reload;
  root.getWorldQuaternion(body);
  if (target && aim && chest) {
    // Share the turn with the torso. The arms take the remaining elevation.
    chest.getWorldPosition(pivot);
    aimRotation.setFromRotationMatrix(basis.lookAt(target, pivot, UP));
    const inverse = swing.copy(body).invert();
    turn.copy(aimRotation).multiply(inverse);
    // The walk and run clips square the shoulders. Keep the support
    // shoulder forward as in the braced idle, leaving room for both elbows.
    left.arm.getWorldPosition(from).sub(right.arm.getWorldPosition(to)).applyQuaternion(inverse);
    const stance = MathUtils.clamp(Math.atan2(from.z, from.x) - Math.PI * 0.26, -0.96, 0.96);
    rotation.identity().slerp(turn, 0.76).multiply(turn.setFromAxisAngle(UP, stance));
    rotateBoneWorld(chest, turn.identity().slerp(rotation, aim * armed));
  }

  // Away from the sights the clips drive the carry angle and the reload.
  right.hand.getWorldPosition(rightWrist);
  right.hand.getWorldQuaternion(barrel).multiply(HAND_TO_BARREL);
  if (target && aim) {
    // Put the stock at the firing shoulder. Aim along the actual bore, so
    // the offset third-person camera converges even on a nearby object.
    right.arm.getWorldPosition(shoulder);
    aimRotation.setFromRotationMatrix(basis.lookAt(target, shoulder, UP)); pivot.set(-0.045, 0.03, 0.073).multiplyScalar(scale).applyQuaternion(aimRotation).add(shoulder);
    aimRotation.setFromRotationMatrix(basis.lookAt(target, pivot, UP));
    barrel.slerp(aimRotation, aim);
    to.subVectors(right.wrist, RIFLE_POINTS.stock).multiplyScalar(scale).applyQuaternion(aimRotation).add(pivot);
    rightWrist.lerp(to, aim);
  }
  leftWrist.subVectors(left.wrist, right.wrist).multiplyScalar(scale).applyQuaternion(barrel).add(rightWrist);

  // A short support arm must not leave the handguard. Slide the whole
  // weapon back on the barrel axis, preserving the point of aim.
  left.arm.getWorldPosition(shoulder);
  reach.subVectors(leftWrist, shoulder);
  const limit = left.upper + left.lower - 0.002;
  if (hold > 0 && reach.lengthSq() > limit * limit) {
    forward.set(0, 0, 1).applyQuaternion(barrel);
    const along = reach.dot(forward);
    const excess = reach.lengthSq() - limit * limit;
    if (along > 0 && along * along >= excess) {
      const back = (along - Math.sqrt(along * along - excess)) * hold;
      rightWrist.addScaledVector(forward, -back);
      leftWrist.addScaledVector(forward, -back);
    }
  }
  placeArm(right, rightWrist, armed);
  let contact = hold;
  let openFingers = 0;
  let transit = 0;
  leftRotation.copy(barrel).multiply(left.rotation);
  if (exchange && reloadPhase < RELOAD.bolt) {
    transit = reloadWrist(grip, body, barrel, rightWrist, reloadPhase, reload, leftWrist, leftRotation);
    contact = 1 - reload * MathUtils.smoothstep(reloadPhase, RELOAD.lock, RELOAD.bolt);
    // Release the old magazine, then close the fingers around the spare.
    openFingers = 0.55 * armed * reload * MathUtils.smoothstep(reloadPhase, RELOAD.drop - 0.01, RELOAD.drop + 0.025)
      * (1 - MathUtils.smoothstep(reloadPhase, RELOAD.pocket - 0.035, RELOAD.pocket));
  }
  // Between a hold and the clip's own hand the straight line crosses the
  // receiver. Bow it out to the support side: level on the way up to the
  // bolt, low on the way back so the hand comes under the handguard.
  const bow = exchange ? 4 * contact * (1 - contact) : 0;
  if (reloadPhase !== undefined && reloadPhase < RELOAD.bolt) detour.set(0.08 * bow, 0, 0);
  else detour.set(0.09 * bow, -0.04 * bow, 0);
  openFingers = Math.max(openFingers, 0.5 * armed * transit);
  placeArm(left, leftWrist, armed * contact, leftRotation, exchange ? grip : undefined, reload);
  for (const finger of right.fingers) finger.bone.quaternion.slerp(finger.rotation, armed);
  for (const { bone, rotation } of left.fingers) {
    bone.quaternion.slerp(rotation, armed * contact);
    if (openFingers && !/thumb/i.test(bone.name)) bone.quaternion.slerp(OPEN_HAND, openFingers);
  }
}
