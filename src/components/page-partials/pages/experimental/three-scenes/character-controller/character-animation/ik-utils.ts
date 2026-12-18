import { MathUtils, Object3D, Quaternion, Vector3 } from "three";

/** Shared bone helpers for the IK solvers (foot IK, hand-held aim). */

const vA = new Vector3();
const vB = new Vector3();
const vC = new Vector3();
const vT = new Vector3();
const vAxis = new Vector3();
const vTmp = new Vector3();
const qTmp = new Quaternion();
const qParent = new Quaternion();
const qWorld = new Quaternion();
const qFootWorld = new Quaternion();

/** Rotate a bone by a world-space rotation, keeping its children attached. */
export function rotateBoneWorld(bone: Object3D, rotation: Quaternion) {
  bone.getWorldQuaternion(qWorld);
  qWorld.premultiply(rotation);
  bone.parent!.getWorldQuaternion(qParent);
  bone.quaternion.copy(qParent.invert().multiply(qWorld));
  bone.updateWorldMatrix(false, true);
}

export function setBoneWorldQuaternion(bone: Object3D, world: Quaternion) {
  bone.parent!.getWorldQuaternion(qParent);
  bone.quaternion.copy(qParent.invert().multiply(world));
  bone.updateWorldMatrix(false, true);
}

const MAX_SHOULDER_SWING = MathUtils.degToRad(25);

/** When the elbow alone cannot reach, turn the clavicle just far enough
 * to put the wrist on the arm's reach sphere. Both grip passes use this. */
export function shoulderSwing(anchor: Vector3, start: Vector3, goal: Vector3, limit: number, out: Quaternion) {
  const from = vA.subVectors(start, anchor);
  const to = vB.subVectors(goal, anchor);
  const radius = from.length(), distance = to.length();
  if (distance > radius + limit || radius * distance < 1e-10) return false;
  const cos = (radius ** 2 + distance ** 2 - limit ** 2) / (2 * radius * distance);
  const angle = from.angleTo(to) - Math.acos(MathUtils.clamp(cos, -1, 1));
  if (angle > MAX_SHOULDER_SWING) return false;
  vAxis.crossVectors(from, to);
  if (vAxis.lengthSq() < 1e-14) return false;
  out.setFromAxisAngle(vAxis.normalize(), angle);
  return true;
}

/**
 * Position the elbow on the two-link reach circle, carrying the existing
 * bend plane along with the wrist. The caller then fits the forearm roll.
 * The requested goal is clamped in place to the arm's reachable radius.
 */
export function placeElbow(
  arm: Object3D, fore: Object3D, wrist: Object3D, upper: number, lower: number, goal: Vector3,
  elbowDirection?: Vector3, weight = 1,
) {
  const shoulder = arm.getWorldPosition(vA);
  const elbow = fore.getWorldPosition(vB);
  const hand = wrist.getWorldPosition(vC);
  const reach = goal.sub(shoulder);
  const distance = Math.min(upper + lower - 0.0001, Math.max(Math.abs(upper - lower) + 0.0001, reach.length()));
  reach.normalize();
  const from = vTmp.subVectors(hand, shoulder).normalize();
  const pole = vAxis.subVectors(elbow, shoulder).projectOnPlane(from);
  if (pole.lengthSq() < 1e-10) pole.set(0, -1, 0).projectOnPlane(from);
  if (pole.lengthSq() < 1e-10) pole.set(0, 0, -1).projectOnPlane(from);
  pole.normalize().applyQuaternion(qTmp.setFromUnitVectors(from, reach));
  // A close-range reach can fold the animated elbow back into the body.
  // Blend towards an outward pole while keeping it on the reach circle.
  if (elbowDirection && weight > 0) {
    vT.copy(elbowDirection).projectOnPlane(reach);
    if (vT.lengthSq() > 1e-8) pole.lerp(vT.normalize(), weight).normalize();
  }
  const along = (upper ** 2 - lower ** 2 + distance ** 2) / (2 * distance);
  const bend = Math.sqrt(Math.max(0, upper ** 2 - along ** 2));
  from.subVectors(elbow, shoulder).normalize();
  const to = vT.copy(reach).multiplyScalar(along).addScaledVector(pole, bend).normalize();
  goal.multiplyScalar(distance).add(shoulder);
  rotateBoneWorld(arm, qTmp.setFromUnitVectors(from, to));
}

/**
 * Analytic two-bone IK: move `foot` to `target` by bending hip + knee (or
 * shoulder + elbow). `pole` is the direction the knee/elbow must point (forward, a bit outward). The
 * bend axis comes from it — never from the leg itself: a nearly straight leg
 * gives a random axis and the knees caved in / crossed.
 */
export function solveTwoBone(up: Object3D, knee: Object3D, foot: Object3D, target: Vector3, pole: Vector3) {
  foot.getWorldQuaternion(qFootWorld);
  if (target.distanceToSquared(foot.getWorldPosition(vC)) < 1e-8) return;

  const H = up.getWorldPosition(vA);
  const K = knee.getWorldPosition(vB);
  const F = foot.getWorldPosition(vC);
  const a = H.distanceTo(K);
  const b = K.distanceTo(F);
  const d = Math.min(Math.max(H.distanceTo(target), Math.abs(a - b) + 1e-3), a + b - 1e-3);

  // 1) knee: change the interior angle to reach distance d
  const current = vTmp.copy(H).sub(K).angleTo(vT.copy(F).sub(K));
  const desired = Math.acos(Math.min(1, Math.max(-1, (a * a + b * b - d * d) / (2 * a * b))));
  // bend plane contains the hip→target line and the pole
  vAxis.copy(target).sub(H).cross(pole);
  if (vAxis.lengthSq() < 1e-8) vAxis.copy(K).sub(H).cross(vT.copy(F).sub(K));
  if (vAxis.lengthSq() < 1e-8) return;
  vAxis.normalize();
  const delta = current - desired;
  if (Math.abs(delta) < 1e-4) return;
  // Deterministic direction (no per-frame sign test → no flicker): with
  // axis = (target − hip) × pole, rotating the shin by −delta bends the knee
  // toward the pole when delta > 0 and straightens it when delta < 0.
  qTmp.setFromAxisAngle(vAxis, -delta);
  rotateBoneWorld(knee, qTmp);

  // 2) hip: swing the whole leg so the foot points at the target
  up.getWorldPosition(H);
  foot.getWorldPosition(F);
  const from = vTmp.copy(F).sub(H).normalize();
  const to = vT.copy(target).sub(H).normalize();
  qTmp.setFromUnitVectors(from, to);
  rotateBoneWorld(up, qTmp);

  // 3) keep the animated foot orientation (flat sole)
  setBoneWorldQuaternion(foot, qFootWorld);
}
