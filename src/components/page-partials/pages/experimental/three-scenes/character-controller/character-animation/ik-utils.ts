import { Object3D, Quaternion, Vector3 } from "three";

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
