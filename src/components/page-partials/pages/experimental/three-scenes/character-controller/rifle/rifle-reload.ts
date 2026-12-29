import { MathUtils, Quaternion, Vector3, type Object3D } from "three";
import { RELOAD, RIFLE_POINTS } from "./rifle-config";
import type { RifleGrip } from "./rifle-grip";
import type { MagazineKit } from "./rifle-model";

const { smoothstep } = MathUtils;
const pocketTilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.2);
const open = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.24);
const point = new Vector3(), pocket = new Vector3(), offset = new Vector3();
const FORWARD = new Vector3(0, 0, 1), SIDE = new Vector3(1, 0, 0), layDown = new Quaternion();
const orientation = new Quaternion(), pocketRotation = new Quaternion();

// The hand meets the spare magazine at this point on the left hip; the pouch hangs
// below it from the belt. It moves with the pelvis, but keeps
// the actor's vertical axis when the hips roll during a stride. All local distances are in rifle metres.
function pocketFrame(grip: RifleGrip, body: Quaternion, center: Vector3, rotation: Quaternion) {
  // On the ground the belt lies down with the body: the pouch opens towards the head
  // and turns its face up and out, where the hand comes from.
  const { lying } = grip;
  center.set(0.19, 0.017 + 0.028 * lying, 0.03 - 0.03 * lying).multiplyScalar(grip.scale).applyQuaternion(body);
  if (grip.hips) center.add(grip.hips.getWorldPosition(offset));
  rotation.copy(body);
  if (lying) rotation.multiply(layDown.setFromAxisAngle(FORWARD, 0.8 * lying)).multiply(layDown.setFromAxisAngle(SIDE, Math.PI / 2 * lying));
  rotation.multiply(pocketTilt);
}

/** Guide the palm around the receiver in the weapon frame. The clip still
 * supplies the elbow pole, wrist roll and finger motion over the action.
 * The pilot's longer hand needs the same extra side clearance as its grip. */
function overReceiver(grip: RifleGrip, phase: number, out: Vector3) {
  const { left, magazine } = grip;
  const { lock, bolt, boltRelease, underGuard, brace } = RELOAD;
  const outside = left.wrist.x + 0.104;
  const top = 0.312 + (left.wrist.x - 0.065) * 0.25;
  // Release below the receiver, then reach across only once above it.
  const letGo = smoothstep(phase, lock, lock + 0.016);
  const up = smoothstep(phase, lock + 0.023, bolt - 0.016);
  const across = smoothstep(phase, bolt - 0.028, bolt + 0.005)
    * (1 - smoothstep(phase, boltRelease - 0.018, boltRelease + 0.03));
  // Retract to the left, descend, then wrap up around the fore-end.
  const down = smoothstep(phase, boltRelease + 0.026, underGuard);
  const under = smoothstep(phase, underGuard - 0.014, brace - 0.02);
  const seated = smoothstep(phase, brace - 0.024, brace);
  out.addVectors(RIFLE_POINTS.magazine, magazine.wrist);
  out.x = MathUtils.lerp(out.x, outside, smoothstep(phase, lock, lock + 0.041));
  out.x = MathUtils.lerp(out.x - 0.115 * across, left.wrist.x, under);
  out.y = MathUtils.lerp(out.y - 0.021 * letGo, top, up) - 0.025 * across;
  out.y = MathUtils.lerp(out.y, 0.071, down);
  out.y = MathUtils.lerp(out.y, left.wrist.y, seated);
  out.z = MathUtils.lerp(out.z, -0.062, up);
  out.z -= 0.074 * smoothstep(phase, bolt, boltRelease - 0.024);
  out.z = MathUtils.lerp(out.z, left.wrist.z, smoothstep(phase, boltRelease - 0.024, underGuard));
}

/** Solve for the left wrist using the same socket in both directions.
 * Pull clear before dropping, reach the hip, lift out, then rock into place.
 * Return a finger release weight for the transition between holds. */
export function reloadWrist(
  grip: RifleGrip, body: Quaternion, barrel: Quaternion, right: Vector3,
  phase: number, blend: number, wrist: Vector3, rotation: Quaternion,
) {
  const { scale, magazine } = grip;
  if (phase >= RELOAD.brace) return 0;
  if (phase > RELOAD.lock) {
    overReceiver(grip, phase, point);
    point.sub(grip.right.wrist).multiplyScalar(scale).applyQuaternion(barrel).add(right);
    wrist.lerp(point, blend);
    rotation.slerp(orientation.copy(barrel).multiply(magazine.rotation),
      blend * (1 - smoothstep(phase, RELOAD.lock, RELOAD.bolt)));
    const release = smoothstep(phase, RELOAD.lock, RELOAD.lock + 0.012)
      * (1 - smoothstep(phase, RELOAD.lock + 0.023, RELOAD.bolt));
    return blend * (release + smoothstep(phase, RELOAD.boltRelease, RELOAD.underGuard))
      * (1 - smoothstep(phase, RELOAD.underGuard + 0.01, RELOAD.brace));
  }
  const contact = smoothstep(phase, 0.036, 0.137) * blend;
  const lower = blend * smoothstep(phase, 0.012, 0.052) * (1 - smoothstep(phase, 0.056, 0.137));
  if (!contact && !lower) return 0;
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
  // Past a lying shoulder the way is wider.
  const { lying } = grip;
  point.add(offset.set(0.065 + 0.085 * lying, 0.01 + 0.03 * lying, 0.046 * (1 - lying)).multiplyScalar(scale * arc).applyQuaternion(body));
  point.add(offset.copy(magazine.wrist).multiplyScalar(scale).applyQuaternion(orientation));
  wrist.lerp(point, contact);
  rotation.slerp(orientation.multiply(magazine.rotation), contact);
  // A closed hand dragged straight back from the handguard would pass
  // through the magazine. Let go, swing out to the side and come back in.
  const transit = 4 * contact * (1 - contact);
  wrist.add(offset.set(0.105 * transit, -0.03 * transit - 0.081 * lower, -0.022 * transit).multiplyScalar(scale).applyQuaternion(barrel));
  return transit;
}

const palmDown = new Quaternion().setFromAxisAngle(FORWARD, 0.4).multiply(new Quaternion().setFromAxisAngle(SIDE, Math.PI));
/** From the magazine over the bolt and back under the fore-end. A standing body takes
 * this turn of the wrist from the clip, which does not fit one that lies down. */
export function boltHand(grip: RifleGrip, barrel: Quaternion, phase: number, weight: number, rotation: Quaternion) {
  const { lock, bolt, boltRelease, underGuard, brace } = RELOAD;
  if (!weight || phase <= lock || phase >= brace) return;
  const { magazine, left } = grip;
  orientation.copy(magazine.rotation);
  orientation.slerp(pocketRotation.copy(palmDown).multiply(left.rotation),
    smoothstep(phase, lock + 0.02, bolt) * (1 - smoothstep(phase, boltRelease - 0.01, boltRelease + 0.05)));
  orientation.slerp(left.rotation, smoothstep(phase, underGuard - 0.03, brace - 0.01));
  rotation.slerp(orientation.premultiply(barrel), weight);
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
    // The pouch hangs on the pelvis and the magazine on the gun.
    pouch.getWorldPosition(point);
    pouch.getWorldQuaternion(orientation);
    mag.position.lerp(mag.parent.worldToLocal(point), remaining);
    mag.quaternion.slerp(orientation.premultiply(mag.parent.getWorldQuaternion(inverse).invert()), remaining);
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
