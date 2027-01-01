import { MathUtils, Quaternion, Vector3, type Object3D } from "three";
import { placeElbow, rotateBoneWorld, setBoneWorldQuaternion } from "../../../character-controller/character-animation/ik-utils";
import type { Pivot, StalkerMotion } from "./stalker-brain";

const up = new Vector3(0, 1, 0);
const { smoothstep } = MathUtils;

/** Layer two steps on a standing pose: the robot's wide, crouched idle, or a person at ease.
 * The brain rotates the model, so each planted foot must counter-rotate around its origin.
 * `size`: how far the body sways and the feet lift, `arms`: how far the elbows open. */
export function robotTurn(model: Object3D, { size: build = 1, arms = 1 } = {}) {
  const bone = (name: string) => model.getObjectByName("mixamorig" + name)!;
  const hips = bone("Hips"), spine = bone("Spine"), neck = bone("Neck");
  const legs = ["Left", "Right"].map((side, i) => ({
    sign: i ? -1 : 1,
    thigh: bone(side + "UpLeg"), shin: bone(side + "Leg"), foot: bone(side + "Foot"), arm: bone(side + "Arm"),
    target: new Vector3(), flat: new Quaternion(),
  }));
  const joints = [spine, neck, ...legs.flatMap(l => [l.thigh, l.shin, l.foot, l.arm])];
  const rest = joints.map(() => new Quaternion());
  const position = new Vector3(), origin = new Vector3(), right = new Vector3(), forward = new Vector3();
  const hip = new Vector3(), knee = new Vector3(), ankle = new Vector3(), aim = new Vector3();
  const goal = new Vector3(), unit = new Vector3(), sole = new Quaternion(), q = new Quaternion();
  let adjusted = false, hasFooting = false;

  function restore() {
    if (!adjusted) return;
    hips.position.copy(position);
    joints.forEach((joint, i) => joint.quaternion.copy(rest[i]));
    adjusted = false;
  }

  // Carry the crouched knee bend into the step, then restore the sole's
  // world orientation. placeElbow clamps its target to the leg's reach.
  function plant({ thigh, shin, foot }: typeof legs[number]) {
    thigh.getWorldPosition(hip);
    shin.getWorldPosition(knee);
    foot.getWorldPosition(ankle);
    placeElbow(thigh, shin, foot, hip.distanceTo(knee), knee.distanceTo(ankle), goal);
    shin.getWorldPosition(knee);
    foot.getWorldPosition(ankle).sub(knee).normalize();
    rotateBoneWorld(shin, q.setFromUnitVectors(ankle, aim.subVectors(goal, knee).normalize()));
    setBoneWorldQuaternion(foot, sole);
  }

  function pose(motion: StalkerMotion | "Die", time: number, pivot?: Pivot | null) {
    const turning = motion === "Idle" && pivot;
    hasFooting = !!turning || (hasFooting && motion === "Sprint" && time < 0.25);
    if (!hasFooting) return;
    // Paused mixer tracks can skip identical keys on the next sample.
    position.copy(hips.position);
    joints.forEach((joint, i) => rest[i].copy(joint.quaternion));
    adjusted = true;
    if (!turning) {
      // The run opens with the left foot swinging and the right pushing.
      // Release each contact as that foot lifts into the narrower stride.
      for (const leg of legs) {
        const release = leg.sign > 0 ? smoothstep(time, 0, 0.1) : smoothstep(time, 0.09, 0.25);
        if (release >= 1) continue;
        leg.foot.getWorldPosition(goal).lerp(leg.target, 1 - release);
        leg.foot.getWorldQuaternion(sole).slerp(leg.flat, 1 - release);
        if (leg.sign > 0) goal.y += 0.07 * Math.sin(Math.PI * release);
        plant(leg);
      }
      return;
    }
    const { phase, angle, yaw } = turning;
    const side = Math.sign(angle);
    const weight = Math.sin(phase * 2 * Math.PI);
    const size = Math.min(1, Math.abs(angle) / (Math.PI / 2));
    model.getWorldPosition(origin);
    right.set(1, 0, 0).applyQuaternion(model.getWorldQuaternion(q));
    // Save where both feet will land, including when a slow frame skips
    // the final contact pose and goes straight into the first stride.
    q.setFromAxisAngle(up, angle - yaw);
    for (const leg of legs) {
      leg.foot.getWorldPosition(leg.target).sub(origin).applyQuaternion(q).add(origin);
      leg.foot.getWorldQuaternion(leg.flat).premultiply(q);
    }

    // Load the supporting leg and look into the turn before the pelvis follows.
    hips.parent!.getWorldScale(unit);
    hips.position.x -= side * 0.105 * weight * size * build / unit.x;
    hips.position.y -= 0.055 * weight * weight * build / unit.y;
    const lead = angle * smoothstep(phase, 0, 0.65) - yaw;
    rotateBoneWorld(spine, q.setFromAxisAngle(up, 0.6 * lead));
    rotateBoneWorld(neck, q.setFromAxisAngle(up, 0.4 * lead));
    model.getWorldDirection(forward).applyAxisAngle(up, 0.6 * lead);
    // Open both elbows for balance and keep the long claws clear of the knees.
    const reach = arms * Math.sin(phase * Math.PI);
    for (const leg of legs) {
      const { sign, arm } = leg;
      rotateBoneWorld(arm, q.setFromAxisAngle(forward, sign * 0.22 * reach));
      rotateBoneWorld(arm, q.setFromAxisAngle(right, -0.32 * reach - sign * side * weight * size * arms * 0.05));
      // Open the inside foot, transfer weight, then bring the other round.
      // Lift before swinging and settle after contact to keep the sole still.
      const t = (sign === side ? phase : phase - 0.5) * 2;
      const lift = Math.sin(Math.PI * MathUtils.clamp((t - 0.1) / 0.85, 0, 1));
      q.setFromAxisAngle(up, angle * (smoothstep(t, 0.22, 0.83) - 1));
      goal.subVectors(leg.target, origin).applyQuaternion(q).add(origin);
      goal.y += (0.07 + 0.09 * size) * build * lift * lift;
      sole.multiplyQuaternions(q, leg.flat);
      plant(leg);
    }
  }
  return { restore, pose };
}
