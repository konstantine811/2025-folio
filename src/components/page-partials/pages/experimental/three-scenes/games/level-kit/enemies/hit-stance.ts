import { Quaternion, Vector3, type Object3D } from "three";
import { placeElbow, rotateBoneWorld, setBoneWorldQuaternion } from "../../../character-controller/character-animation/ik-utils";

const start = new Vector3(), middle = new Vector3(), from = new Vector3(), to = new Vector3();
const turn = new Quaternion(), goal = new Vector3(), pole = new Vector3();

function leg(model: Object3D, side: string) {
  const find = (name: string) => model.getObjectByName("mixamorig" + side + name);
  const thigh = find("UpLeg"), knee = find("Leg"), foot = find("Foot"), toe = find("ToeBase");
  if (!thigh || !knee || !foot) return;
  const ankle = new Vector3(), orientation = new Quaternion();
  const base = [thigh, knee, foot].map(bone => ({ bone, rotation: new Quaternion() }));
  return {
    save() {
      for (const { bone, rotation } of base) rotation.copy(bone.quaternion);
      foot.getWorldPosition(ankle);
      foot.getWorldQuaternion(orientation);
    },
    bend() {
      // Keep the current bend plane. An almost straight leg needs an
      // explicit knee direction, supplied by the toes of that same foot.
      thigh.getWorldPosition(start);
      knee.getWorldPosition(middle);
      foot.getWorldPosition(from);
      const upper = start.distanceTo(middle), lower = middle.distanceTo(from);
      to.subVectors(from, start);
      pole.subVectors(middle, start).projectOnPlane(to);
      if (pole.lengthSq() < 0.0004) {
        if (toe) toe.getWorldPosition(pole).sub(from);
        else model.getWorldDirection(pole);
      }
      // The same two-link reach circle that places elbows also places knees.
      placeElbow(thigh, knee, foot, upper, lower, goal.copy(ankle), pole);
      knee.getWorldPosition(middle);
      foot.getWorldPosition(from).sub(middle).normalize();
      to.subVectors(ankle, middle).normalize();
      rotateBoneWorld(knee, turn.setFromUnitVectors(from, to));
      setBoneWorldQuaternion(foot, orientation);
    },
    restore() {
      for (const { bone, rotation } of base) bone.quaternion.copy(rotation);
    },
  };
}

/** Compress the stance after the torso recoils, without moving the
 * collision capsule or overwriting the locomotion solver's next sample. */
export function hitStance(model: Object3D) {
  const hips = model.getObjectByName("mixamorigHips");
  const left = leg(model, "Left"), right = leg(model, "Right");
  if (!hips || !left || !right) return;
  const base = new Vector3();
  let applied = false;
  return {
    model,
    apply(shift: Vector3) {
      base.copy(hips.position);
      left.save();
      right.save();
      hips.getWorldPosition(goal).add(shift);
      hips.parent?.worldToLocal(goal);
      hips.position.copy(goal);
      left.bend();
      right.bend();
      applied = true;
    },
    restore() {
      if (!applied) return;
      hips.position.copy(base);
      left.restore();
      right.restore();
      applied = false;
    },
  };
}
