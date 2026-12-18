import { MathUtils, Quaternion, Vector3, type Object3D } from "three";
import { RELOAD, RIFLE_POINTS } from "./rifle-config";
import type { RifleGrip } from "./rifle-grip";
import type { MagazineKit } from "./rifle-model";

const { smoothstep } = MathUtils;
const pocketTilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.47);
const open = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.24);
const point = new Vector3(), pocket = new Vector3(), offset = new Vector3();
const orientation = new Quaternion(), pocketRotation = new Quaternion();

// The pocket moves with the pelvis, but keeps the actor's vertical axis when
// the hips roll during a stride. All local distances are in rifle metres.
function pocketFrame(grip: RifleGrip, body: Quaternion, center: Vector3, rotation: Quaternion) {
  center.set(0.179, 0.017, 0.068).multiplyScalar(grip.scale).applyQuaternion(body);
  if (grip.hips) center.add(grip.hips.getWorldPosition(offset));
  rotation.copy(body).multiply(pocketTilt);
}

/** Solve for the left wrist using the same socket in both directions.
 * Pull clear before dropping, reach the hip, lift out, then rock into place.
 * The clip owns the elbow pole and the motion of the bolt afterwards.
 * Returns how far the hand is between the handguard and the magazine (0..1). */
export function reloadWrist(
  grip: RifleGrip, body: Quaternion, barrel: Quaternion, right: Vector3,
  phase: number, blend: number, wrist: Vector3, rotation: Quaternion,
) {
  const { scale, magazine } = grip;
  const contact = smoothstep(phase, 0.015, 0.137) * blend;
  if (!contact) return 0;
  const pull = smoothstep(phase, RELOAD.unlock, RELOAD.drop) * (1 - smoothstep(phase, RELOAD.align, RELOAD.lock));
  const reach = smoothstep(phase, RELOAD.drop, RELOAD.pocket);
  const returnToGun = smoothstep(phase, RELOAD.lift, RELOAD.align);
  const hip = reach * (1 - returnToGun);

  point.subVectors(RIFLE_POINTS.magazine, grip.right.wrist);
  point.addScaledVector(offset.set(0.018, -0.108, 0.035), pull).multiplyScalar(scale).applyQuaternion(barrel).add(right);
  orientation.identity().slerp(open, pull).premultiply(barrel);
  pocketFrame(grip, body, pocket, pocketRotation);
  const lift = smoothstep(phase, RELOAD.pocket, RELOAD.lift);
  pocket.add(offset.set(0.012 * lift, 0.14 * lift, 0).multiplyScalar(scale).applyQuaternion(pocketRotation));
  point.lerp(pocket, hip);
  orientation.slerp(pocketRotation, hip);
  // Sweep around the body instead of cutting straight through the torso.
  const arc = 4 * hip * (1 - hip);
  point.add(offset.set(0.065, 0.01, 0.046).multiplyScalar(scale * arc).applyQuaternion(body));
  point.add(offset.copy(magazine.wrist).multiplyScalar(scale).applyQuaternion(orientation));
  wrist.lerp(point, contact);
  rotation.slerp(orientation.multiply(magazine.rotation), contact);
  // A closed hand dragged straight back from the handguard would pass
  // through the magazine. Let go, swing out to the side and come back in.
  const transit = 4 * contact * (1 - contact);
  wrist.add(offset.set(0.07, -0.03, 0).multiplyScalar(scale * transit).applyQuaternion(barrel));
  return transit;
}

const inverse = new Quaternion(), world = new Quaternion();

// Keep these objects under the rifle so the Studio visibility toggle also
// hides the pouch and the discarded magazine when inspecting the fingers.
function setWorldPose(node: Object3D, position: Vector3, rotation: Quaternion) {
  const parent = node.parent!;
  parent.worldToLocal(node.position.copy(position));
  parent.getWorldQuaternion(inverse).invert();
  node.quaternion.copy(inverse).multiply(rotation);
}

/** After hand and shared-grip edits, keep the loose magazine in the palm.
 * Its endpoints belong to the receiver even if the arm reaches its limit. */
export function poseMagazine(kit: MagazineKit, grip: RifleGrip, root: Object3D, phase: number) {
  const { pocket: pouch, cover, spare, magazine: mag } = kit;
  pocketFrame(grip, root.getWorldQuaternion(world), point, orientation);
  setWorldPose(pouch, point, orientation);
  // Fold the sleeve down for the draw. Keep the reserve out of sight
  // between reloads, including when the animation loops in the editor.
  const opened = smoothstep(phase, RELOAD.drop, RELOAD.pocket - 0.01)
    * (1 - smoothstep(phase, RELOAD.lift, RELOAD.align + 0.045));
  cover.scale.y = 1 - 0.98 * opened;
  spare.visible = opened > 0 && phase < RELOAD.pocket;
  const seated = phase <= RELOAD.unlock || phase >= RELOAD.lock;
  mag.visible = seated || phase < RELOAD.drop || phase >= RELOAD.pocket;
  mag.position.copy(RIFLE_POINTS.magazine);
  mag.quaternion.identity();
  if (seated || (!mag.visible && phase !== RELOAD.drop) || !mag.parent) return;
  const hand = grip.left.hand;
  hand.getWorldQuaternion(world).multiply(inverse.copy(grip.magazine.rotation).invert());
  hand.getWorldPosition(point).sub(offset.copy(grip.magazine.wrist).multiplyScalar(grip.scale).applyQuaternion(world));
  mag.parent.worldToLocal(point);
  mag.parent.getWorldQuaternion(inverse).invert();
  const weight = smoothstep(phase, RELOAD.unlock, RELOAD.unlock + 0.01)
    * (1 - smoothstep(phase, RELOAD.lock - 0.01, RELOAD.lock));
  mag.position.lerp(point, weight);
  mag.quaternion.slerp(world.premultiply(inverse), weight);
  // A user-authored wrist offset can put the hand slightly away from the
  // pocket. Start the draw at the reserve's exact pose even in that case.
  if (phase >= RELOAD.pocket && phase < RELOAD.pocket + 0.01) {
    const remaining = 1 - smoothstep(phase, RELOAD.pocket, RELOAD.pocket + 0.01);
    mag.position.lerp(pouch.position, remaining);
    mag.quaternion.slerp(pouch.quaternion, remaining);
  }
}

/** The old magazine leaves the hand with a downward flick and keeps
 * moving in world space, independently of subsequent character movement. */
export function releaseMagazine(mag: Object3D, root: Object3D) {
  const facing = root.getWorldQuaternion(new Quaternion());
  return {
    position: mag.getWorldPosition(new Vector3()),
    rotation: mag.getWorldQuaternion(new Quaternion()).normalize(),
    scale: mag.getWorldScale(new Vector3()).x,
    velocity: new Vector3(0.72, -1.35, 0.85).applyQuaternion(facing),
    spin: new Vector3(-4.8, 2.2, 6.2).applyQuaternion(facing),
  };
}

export type MagazineDrop = ReturnType<typeof releaseMagazine>;

/** Studio playback can jump to any time. Use the launch pose at the
 * release key, a ballistic arc, and a flat floor instead of a live body. */
export function previewDrop(node: Object3D, drop: MagazineDrop, seconds: number) {
  const { position, rotation, velocity, spin, scale } = drop;
  const floor = 0.016 * scale;
  const g = 9.81;
  const impact = (velocity.y + Math.sqrt(velocity.y ** 2 + 2 * g * Math.max(0, position.y - floor))) / g;
  const t = Math.min(impact, seconds);
  point.copy(position).addScaledVector(velocity, t);
  point.y -= 0.5 * g * t * t;
  world.setFromAxisAngle(offset.copy(spin).normalize(), spin.length() * t).multiply(rotation);
  // Settle on the broad side, keeping the heading reached during the fall.
  offset.set(1, 0, 0).applyQuaternion(world);
  orientation.setFromUnitVectors(offset, pocket.set(0, Math.sign(offset.y) || 1, 0)).multiply(world);
  world.slerp(orientation, smoothstep(t, impact - 0.092, impact));
  setWorldPose(node, point, world);
  return seconds >= impact;
}
