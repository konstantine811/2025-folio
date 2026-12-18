import { MathUtils, Matrix4, Quaternion, Vector3, type Object3D } from "three";
import { placeElbow, rotateBoneWorld, setBoneWorldQuaternion, shoulderSwing } from "../character-animation/ik-utils";
import { RELOAD, RIFLE_POINTS } from "./rifle-config";
import { reloadWrist } from "./rifle-reload";
import { HAND_TO_BARREL, type RifleGrip } from "./rifle-grip";

const UP = new Vector3(0, 1, 0);
const BRACED_YAW = MathUtils.degToRad(49);
const MAX_TWIST = MathUtils.degToRad(55);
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
const unbarrel = new Quaternion();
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
  if (r >= 1 || along * weight <= 0) return;
  const push = (1 / Math.max(r, 0.2) - 1) * along * weight * scale;
  point.add(local.set(dx * BODY.rx, dy * BODY.ry, 0).multiplyScalar(push).applyQuaternion(barrel));
}

/** Swing the animated bend plane with the new reach, then solve the elbow
 * and wrist positions independently. Neither joint changes bone length.
 * A reload can follow a prescribed path while the clip turns the wrist. */
function placeArm(arm: Arm, goal: Vector3, weight: number, orientation?: Quaternion, rotationWeight = weight) {
  if (weight <= 0) return;
  arm.hand.getWorldPosition(hand);
  reach.lerpVectors(hand, goal, weight);
  arm.hand.getWorldQuaternion(rotation).slerp(orientation ?? turn.copy(barrel).multiply(arm.rotation), rotationWeight);

  placeElbow(arm.arm, arm.fore, arm.hand, arm.upper, arm.lower, reach);
  arm.fore.getWorldPosition(elbow);
  to.subVectors(reach, elbow).normalize();
  // A palm-up pose can contain almost half a turn of roll at the wrist
  // in the FBX. Roll the forearm with the hand to avoid pinching the skin.
  // Both rigs have the wrist on the forearm's local +Y axis.
  turn.setFromUnitVectors(from.copy(UP).applyQuaternion(rotation), to).multiply(rotation);
  if (rotationWeight < 1) {
    arm.fore.getWorldQuaternion(swing);
    from.copy(UP).applyQuaternion(swing);
    swing.premultiply(aimRotation.setFromUnitVectors(from, to));
    turn.slerp(swing, 1 - rotationWeight);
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
    * (1 - MathUtils.smoothstep(reloadPhase, RELOAD.underGuard, RELOAD.brace)) : 1 - reload;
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
    const stance = MathUtils.clamp(Math.atan2(from.z, from.x) - BRACED_YAW, -MAX_TWIST, MAX_TWIST);
    rotation.identity().slerp(turn, 0.86).multiply(turn.setFromAxisAngle(UP, stance));
    rotateBoneWorld(chest, turn.identity().slerp(rotation, aim * armed));
  }

  // Away from the sights the clips drive the carry angle and the reload.
  right.hand.getWorldPosition(rightWrist);
  right.hand.getWorldQuaternion(barrel).multiply(HAND_TO_BARREL);
  if (target && aim) {
    // The arm bone starts inside the shoulder. Seat the butt against the
    // front of the turned shoulder, in aiming axes even at steep pitches.
    // The bore runs 37 mm above the centre of the butt plate on rifle.glb.
    right.arm.getWorldPosition(shoulder);
    aimRotation.setFromRotationMatrix(basis.lookAt(target, shoulder, UP));
    const depth = Math.min(0.30 * right.upper, 0.07 * scale);
    pivot.set(-depth, 0.03 * scale, depth).applyQuaternion(aimRotation).add(shoulder);
    // Converge from the shifted bore, including on nearby targets.
    aimRotation.setFromRotationMatrix(basis.lookAt(target, pivot, UP));
    barrel.slerp(aimRotation, aim);
    to.subVectors(right.wrist, RIFLE_POINTS.stock).multiplyScalar(scale).applyQuaternion(aimRotation).add(pivot);
    rightWrist.lerp(to, aim);
  }
  leftWrist.subVectors(left.wrist, right.wrist).multiplyScalar(scale).applyQuaternion(barrel).add(rightWrist);

  // Let the support shoulder follow the handguard when the elbow reaches
  // its limit. Pulling the rifle back here buries the butt in the other arm.
  left.arm.getWorldPosition(shoulder);
  reach.subVectors(leftWrist, shoulder);
  const limit = left.upper + left.lower - 0.002;
  if (aim > 0 && left.shoulder && reach.lengthSq() > limit * limit &&
      shoulderSwing(left.shoulder.getWorldPosition(pivot), shoulder, leftWrist, limit, swing)) {
    rotateBoneWorld(left.shoulder, turn.identity().slerp(swing, aim * armed));
    reach.subVectors(leftWrist, left.arm.getWorldPosition(shoulder));
  }
  // Fallback for carried poses and rigs with insufficient clavicle travel.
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
  let magazineGrip = 0;
  leftRotation.copy(barrel).multiply(left.rotation);
  if (exchange) {
    const transit = reloadWrist(grip, body, barrel, rightWrist, reloadPhase, reload, leftWrist, leftRotation);
    clearRifle(leftWrist, grip, reload);
    contact = 1 - reload * MathUtils.smoothstep(reloadPhase, RELOAD.lock, RELOAD.bolt)
      * (1 - MathUtils.smoothstep(reloadPhase, RELOAD.boltRelease, RELOAD.underGuard));
    // Release the old magazine, then close the fingers around the spare.
    openFingers = 0.55 * armed * reload * MathUtils.smoothstep(reloadPhase, RELOAD.drop - 0.01, RELOAD.drop + 0.025)
      * (1 - MathUtils.smoothstep(reloadPhase, RELOAD.pocket - 0.035, RELOAD.pocket));
    magazineGrip = armed * reload * MathUtils.smoothstep(reloadPhase, 0.065, 0.102)
      * (1 - MathUtils.smoothstep(reloadPhase, RELOAD.lock + 0.028, RELOAD.bolt));
    const relaxed = 0.18 * magazineGrip;
    openFingers = Math.max(openFingers, MathUtils.lerp(relaxed, 0.5 * armed, transit));
  }
  placeArm(left, leftWrist, exchange ? armed : armed * contact, leftRotation, armed * contact);
  for (const finger of right.fingers) finger.bone.quaternion.slerp(finger.rotation, armed);
  for (const { bone, rotation } of left.fingers) {
    bone.quaternion.slerp(rotation, armed * contact);
    if (magazineGrip && grip.magazine.thumb && /thumb1$/i.test(bone.name)) {
      bone.quaternion.slerp(grip.magazine.thumb, magazineGrip);
    }
    if (openFingers && !/thumb/i.test(bone.name)) bone.quaternion.slerp(OPEN_HAND, openFingers);
  }
}
