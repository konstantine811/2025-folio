import { MathUtils, Quaternion, Vector3, type Object3D } from "three";
import { placeElbow, rotateBoneWorld, setBoneWorldQuaternion } from "../../../character-controller/character-animation/ik-utils";
import { IMPACT_FRAME } from "./stalker-motion";
import type { PlayerSight } from "./level-combat";

type Torso = NonNullable<PlayerSight["upperBody"]>;
type Attack = keyof typeof IMPACT_FRAME;
const { smoothstep } = MathUtils;
const shoulder = new Vector3(), elbow = new Vector3(), wrist = new Vector3(), goal = new Vector3();
const forward = new Vector3(), across = new Vector3(), from = new Vector3(), to = new Vector3();
const point = new Vector3(), delta = new Vector3(), pole = new Vector3();
const rotation = new Quaternion(), palm = new Quaternion(), identity = new Quaternion();

/** Fit the animated hand to the near side of the torso. Each digit curls
 * differently, so a knuckle can be further forward than the tip. The last
 * helper joint on this GLB extends about 3 cm beyond the visible nail. */
class Claw {
  private readonly upper: Object3D;
  private readonly fore: Object3D;
  private readonly hand: Object3D;
  private readonly middle: Object3D;
  private readonly probes: { bone: Object3D; pad: number }[];
  private readonly saved: { bone: Object3D; pose: Quaternion }[];
  private adjusted = false;

  constructor(model: Object3D, private readonly side: "Right" | "Left", private readonly leading: boolean) {
    const bone = (name: string) => model.getObjectByName("mixamorig" + side + name)!;
    this.upper = bone("Arm");
    this.fore = bone("ForeArm");
    this.hand = bone("Hand");
    this.middle = bone("HandMiddle4");
    this.saved = [this.upper, this.fore, this.hand].map(bone => ({ bone, pose: new Quaternion() }));
    this.probes = [{ bone: this.hand, pad: 0.07 }];
    for (const digit of ["Thumb", "Index", "Middle", "Ring", "Pinky"]) {
      [0.045, 0.03, 0.018, -0.03].forEach((pad, i) => {
        this.probes.push({ bone: bone("Hand" + digit + (i + 1)), pad });
      });
    }
  }

  restore() {
    if (!this.adjusted) return;
    for (const { bone, pose } of this.saved) bone.quaternion.copy(pose);
    this.adjusted = false;
  }

  fit(attack: Attack, weight: number, approach: number, chest: Vector3, radius: number, contact: Vector3) {
    const both = attack !== "Claw";
    const sign = this.side === "Right" ? -1 : 1;
    const striking = both || this.leading;
    const guide = striking ? weight : 0;
    this.upper.getWorldPosition(shoulder);
    this.fore.getWorldPosition(elbow);
    this.hand.getWorldPosition(wrist);
    this.hand.updateWorldMatrix(false, true);
    for (const { bone, pose } of this.saved) pose.copy(bone.quaternion);
    this.adjusted = true;

    // Turn the nails slightly down for the landing, across for the slash.
    // The free hand and the withdrawal only get collision clearance.
    goal.copy(wrist);
    if (guide > 0) {
      from.setFromMatrixPosition(this.middle.matrixWorld).sub(wrist).normalize();
      const extension = smoothstep(chest.distanceTo(shoulder), 0.95, 1.45);
      to.copy(forward).addScaledVector(across, both ? -sign * 0.42 : -sign * (1.25 - 0.78 * extension));
      to.y = -MathUtils.clamp(shoulder.y - chest.y + 0.08, 0.16, 0.64);
      rotation.setFromUnitVectors(from, to.normalize()).slerp(identity, 1 - guide);
      rotateBoneWorld(this.hand, rotation);
      delta.setFromMatrixPosition(this.middle.matrixWorld).sub(chest);
      goal.addScaledVector(across, ((both ? sign * 0.115 : 0) - delta.dot(across)) * guide);
      goal.y += (0.03 - delta.y) * guide;
    }

    // Project the whole hand onto a plane tangent to the chest. Fade this
    // constraint off at the silhouette so the follow-through can pass beside it.
    let lead = -Infinity, sideGap = Infinity;
    const shift = from.subVectors(goal, wrist);
    for (const { bone, pad } of this.probes) {
      delta.setFromMatrixPosition(bone.matrixWorld).add(shift).sub(chest);
      const reach = delta.dot(forward) + pad;
      if (reach > lead) {
        lead = reach;
        point.copy(delta).addScaledVector(forward, pad);
      }
      sideGap = Math.min(sideGap, Math.abs(delta.dot(across)) - pad);
    }
    const clearance = 1 - smoothstep(sideGap, radius + 0.1, radius + 0.4);
    const correction = (-radius - lead) * (lead > -radius ? clearance : guide) - approach * guide;
    goal.addScaledVector(forward, correction);
    if (goal.distanceToSquared(wrist) < 1e-9 && !guide) return false;

    // Preserve the hand's world orientation while bending the two arm links.
    this.hand.getWorldQuaternion(palm);
    const wanted = delta.copy(goal);
    pole.copy(across).multiplyScalar(sign).setY(both ? 0.32 : 0.5);
    placeElbow(this.upper, this.fore, this.hand, shoulder.distanceTo(elbow), elbow.distanceTo(wrist), goal, pole, guide);
    this.fore.getWorldPosition(elbow);
    this.hand.getWorldPosition(from).sub(elbow).normalize();
    to.subVectors(goal, elbow).normalize();
    rotateBoneWorld(this.fore, rotation.setFromUnitVectors(from, to));
    setBoneWorldQuaternion(this.hand, palm);

    // Account for the reach clamp. A stretched arm that still falls short
    // cannot cause damage, even inside the broad attack cone.
    point.addScaledVector(forward, correction).add(goal).sub(wanted);
    if (!striking || Math.abs(point.dot(forward) + radius) > 0.045 ||
        Math.abs(point.dot(across)) > radius + 0.04 || Math.abs(point.y) > 0.24) return false;
    contact.addVectors(chest, point);
    return true;
  }
}

/** Joints that carry the jaws to the neck, from the bottom up, and how far each may bend. */
const NECK: [string, number][] = [["Spine", 0.5], ["Spine1", 0.4], ["Spine2", 0.35], ["Neck", 0.45]];
/** The mouth between the head joint and the crown, ahead of that line, in shares of its length. */
const MOUTH = { up: 0.3, ahead: 0.42 };

/** Bends the back and the neck until the mouth is on the throat of the prey. */
class Jaws {
  private readonly joints: { bone: Object3D; limit: number; pose: Quaternion }[];
  private readonly head: Object3D;
  private readonly crown: Object3D;
  private readonly facing = new Quaternion();
  private readonly tilt = new Quaternion();
  private adjusted = false;

  constructor(model: Object3D) {
    const bone = (name: string) => model.getObjectByName("mixamorig" + name)!;
    this.joints = NECK.map(([name, limit]) => ({ bone: bone(name), limit, pose: new Quaternion() }));
    this.head = bone("Head");
    this.crown = bone("HeadTop_End");
  }

  restore() {
    if (!this.adjusted) return;
    for (const { bone, pose } of this.joints) bone.quaternion.copy(pose);
    this.adjusted = false;
  }

  /** Where the teeth are now. */
  mouth(out: Vector3) {
    this.head.getWorldPosition(out);
    this.crown.getWorldPosition(delta).sub(out);
    const length = delta.length();
    // Ahead of the face: square to the line through the skull, towards the prey.
    pole.copy(forward).addScaledVector(delta, -forward.dot(delta) / (length * length)).normalize();
    return out.addScaledVector(delta, MOUTH.up).addScaledVector(pole, MOUTH.ahead * length);
  }

  fit(weight: number, throat: Vector3) {
    for (const { bone, pose } of this.joints) pose.copy(bone.quaternion);
    this.adjusted = true;
    if (weight <= 0) return;
    for (let pass = 0; pass < 3; pass++) for (const { bone, limit, pose } of this.joints) {
      bone.getWorldPosition(from);
      this.mouth(to).sub(from).normalize();
      goal.copy(throat).sub(from).normalize();
      rotateBoneWorld(bone, rotation.setFromUnitVectors(to, goal));
      // No joint folds further than a back can.
      const angle = pose.angleTo(bone.quaternion);
      if (angle > limit) bone.quaternion.copy(this.tilt.copy(pose).slerp(bone.quaternion, limit / angle));
    }
    if (weight < 1) for (const { bone, pose } of this.joints) bone.quaternion.copy(this.facing.copy(pose).slerp(bone.quaternion, weight));
  }
}

export class StalkerContact {
  private readonly jaws?: Jaws;
  private readonly right: Claw;
  private readonly left: Claw;
  private readonly contact = new Vector3();
  private readonly throat = new Vector3();

  constructor(private readonly model: Object3D, lead: "Right" | "Left" = "Right") {
    if (model.getObjectByName("mixamorigHeadTop_End")) this.jaws = new Jaws(model);
    this.right = new Claw(model, "Right", lead === "Right");
    this.left = new Claw(model, "Left", lead === "Left");
  }

  restore() {
    this.right.restore();
    this.left.restore();
    this.jaws?.restore();
  }

  fit(attack: Attack, frame: number, { chest, head }: Torso, impact = IMPACT_FRAME[attack]) {
    this.model.getWorldDirection(forward);
    across.set(forward.z, 0, -forward.x);
    delta.subVectors(chest, this.model.getWorldPosition(point));
    const depth = delta.dot(forward);
    if (depth < 0.35 || depth > 2.2 || Math.abs(delta.dot(across)) > 1.4) return null;
    const offset = frame - impact;
    if (attack === "Bite") {
      // The teeth stay in while the head tears, then let go.
      const hold = smoothstep(offset, -9, 0) * (1 - smoothstep(offset, 20, 38))
        * (1 - smoothstep(Math.abs(delta.dot(across)), 0.3, 0.65)) * (1 - smoothstep(depth, 1.6, 2));
      // The side of the neck, on the near side.
      this.throat.lerpVectors(chest, head, 0.62).addScaledVector(across, 0.07).addScaledVector(forward, -0.05);
      this.jaws?.fit(hold, this.throat);
      delta.subVectors(chest, this.model.getWorldPosition(point));
    }
    const weight = smoothstep(offset, -6, 0) * (1 - smoothstep(offset, 0, 7))
      * (1 - smoothstep(Math.abs(delta.dot(across)), 0.3, 0.65))
      * (1 - smoothstep(depth, 1.85, 2.15))
      * smoothstep(delta.y, 0.6, 1.1) * (1 - smoothstep(delta.y, 2.15, 2.6));
    // Keep some travel in the last few frames, even at point-blank range.
    const approach = 0.12 * (1 - smoothstep(offset, -3, 0));
    // Spine2 sits just behind the chest centre on both meshes. Allow for
    // facing the hunter versus being struck in the back.
    const lean = MathUtils.clamp(delta.subVectors(chest, head).dot(forward) * 0.5, -0.04, 0.04);
    const radius = MathUtils.clamp(chest.distanceTo(head) * 0.46, 0.155, 0.205) + lean;
    const right = this.right.fit(attack, weight, approach, chest, radius, this.contact);
    const left = this.left.fit(attack, weight, approach, chest, radius, this.contact);
    return right || left ? this.contact : null;
  }
}
