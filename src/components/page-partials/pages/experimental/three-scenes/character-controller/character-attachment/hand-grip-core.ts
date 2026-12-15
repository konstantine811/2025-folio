import { MathUtils, Matrix4, Object3D, Quaternion, Vector3 } from "three";
import { rotateBoneWorld, setBoneWorldQuaternion, solveTwoBone } from "../character-animation/ik-utils";

/**
 * Hand-held item pose (no React): closes the right hand around a cylinder and,
 * when aiming, raises the arm so the item points at a world target — within
 * limits, so the arm never twists. Mixamo rigs; works with the 2-finger
 * variant (thumb + index chain carry the whole hand).
 *
 * Hand-bone frame (Mixamo): +Y runs along the fingers, +Z is the palm normal,
 * +X is the grip axis — what a fist holds points along it.
 */

const deg = MathUtils.degToRad;

export const AIM_LIMITS = {
  /** yaw toward the character's right side (the arm's side) */
  right: deg(65),
  /** yaw across the body */
  left: deg(35),
  up: deg(55),
  down: deg(50),
  /** past a limit by this much the aim starts easing back to straight ahead… */
  fadeStart: deg(20),
  /** …and by this much it is straight ahead (target behind the character) */
  fadeEnd: deg(90),
};

const CURL = [0.95, 1.05, 0.75]; // index 1-3 (rad): the fingers wrap the grip
const THUMB_CURL = [0.25, 0.5, 0.45]; // thumb 1-3 around the grip axis: over the fingers
const THUMB_ROLL = -0.1; // thumb base around the finger axis (− = toward the palm)
const SPINE_SHARE = 0.3; // part of the aim the chest takes

const norm = (name: string) => name.replace(/^mixamorig[:_]?/i, "").replace(/[:_]/g, "");

function findBone(root: Object3D, name: string): Object3D | null {
  let found: Object3D | null = null;
  root.traverse((o) => {
    if (!found && (o as { isBone?: boolean }).isBone && norm(o.name) === name) found = o;
  });
  return found;
}

type Rig = {
  spine: Object3D | null;
  arm: Object3D;
  fore: Object3D;
  hand: Object3D;
  index: Object3D[];
  thumb: Object3D[];
  /** every bone this solver writes, in that order */
  all: Object3D[];
  animated: Quaternion[];
  written: Quaternion[];
};

function buildRig(root: Object3D, side: "Right" | "Left"): Rig | null {
  const b = (n: string) => findBone(root, side + n);
  const arm = b("Arm");
  const fore = b("ForeArm");
  const hand = b("Hand");
  if (!arm || !fore || !hand) return null;
  const spine = findBone(root, "Spine2") ?? findBone(root, "Spine1");
  const index = ["HandIndex1", "HandIndex2", "HandIndex3"].map(b).filter(Boolean) as Object3D[];
  const thumb = ["HandThumb1", "HandThumb2", "HandThumb3"].map(b).filter(Boolean) as Object3D[];
  const all = [...(spine ? [spine] : []), arm, fore, hand, ...index, ...thumb];
  return {
    spine,
    arm,
    fore,
    hand,
    index,
    thumb,
    all,
    animated: all.map(() => new Quaternion()),
    written: all.map(() => new Quaternion(NaN, NaN, NaN, NaN)),
  };
}

export type GripPose = {
  /** grip center (world) */
  position: Vector3;
  /** item axis (world, unit): the beam goes this way */
  direction: Vector3;
  /** palm length (world m): scale the item to the hand with it */
  palm: number;
};

const vS = new Vector3();
const vD = new Vector3();
const vT = new Vector3();
const vP = new Vector3();
const vX = new Vector3();
const vY = new Vector3();
const vZ = new Vector3();
const vUp = new Vector3();
const vLeft = new Vector3();
const vFwd = new Vector3();
const qRoot = new Quaternion();
const qRootInv = new Quaternion();
const qA = new Quaternion();
const qB = new Quaternion();
const mBasis = new Matrix4();

export class HandGripSolver {
  private rig: Rig | null = null;
  private rigRoot: Object3D | null = null;
  private aimWeight = 0;
  private grip = 0;
  /** smoothed aim in character space (rad) */
  private yaw = 0;
  private pitch = 0;
  /** grip center from the wrist: along the fingers / out of the palm (× palm length) */
  gripAlong = 0.8;
  gripOut = 0.8;
  readonly pose: GripPose = { position: new Vector3(), direction: new Vector3(0, 0, 1), palm: 0.06 };

  constructor(private side: "Right" | "Left" = "Right") {}

  /**
   * @param root   the character model group (forward = local +Z)
   * @param target world point to aim at, or null to just hold the item
   * @returns the item pose, or null if the rig has no arm bones
   */
  update(root: Object3D, delta: number, target: Vector3 | null): GripPose | null {
    if (this.rigRoot !== root) {
      this.rig = buildRig(root, this.side);
      this.rigRoot = root;
    }
    const rig = this.rig;
    if (!rig) return null;

    // The mixer skips values that didn't change between keys — then our pose
    // from last frame is still in the bone and would stack. Put the animated
    // pose back first.
    rig.all.forEach((bone, i) => {
      if (bone.quaternion.equals(rig.written[i])) bone.quaternion.copy(rig.animated[i]);
      rig.animated[i].copy(bone.quaternion);
    });
    root.updateWorldMatrix(true, true);

    const k = (rate: number) => 1 - Math.exp(-rate * delta);
    this.grip += (1 - this.grip) * k(12);
    this.aimWeight += ((target ? 1 : 0) - this.aimWeight) * k(target ? 7 : 9);
    const w = this.aimWeight;

    // character frame
    root.getWorldQuaternion(qRoot);
    qRootInv.copy(qRoot).invert();
    vUp.set(0, 1, 0).applyQuaternion(qRoot);
    vLeft.set(1, 0, 0).applyQuaternion(qRoot);
    vFwd.set(0, 0, 1).applyQuaternion(qRoot);
    const sideSign = this.side === "Right" ? 1 : -1; // + = toward the arm's side

    // 1) clamped, smoothed aim angles in character space
    if (target) {
      rig.arm.getWorldPosition(vS);
      vD.copy(target).sub(vS).applyQuaternion(qRootInv).normalize();
      let yaw = -Math.atan2(vD.x, vD.z) * sideSign; // + = toward the arm side
      let pitch = Math.asin(MathUtils.clamp(vD.y, -1, 1));
      const L = AIM_LIMITS;
      const over = Math.max(yaw - L.right, -L.left - yaw, 0);
      yaw = MathUtils.clamp(yaw, -L.left, L.right);
      pitch = MathUtils.clamp(pitch, -L.down, L.up);
      const back = MathUtils.smoothstep(over, L.fadeStart, L.fadeEnd);
      yaw *= 1 - back;
      pitch *= 1 - back;
      this.yaw += (yaw - this.yaw) * k(12);
      this.pitch += (pitch - this.pitch) * k(12);
    }
    const yawW = this.yaw * sideSign;

    // 2) the chest turns a little toward the aim
    if (rig.spine && w > 0.001) {
      qA.setFromAxisAngle(vUp, -yawW * SPINE_SHARE * w);
      qB.setFromAxisAngle(vLeft, -this.pitch * SPINE_SHARE * 0.6 * w);
      rotateBoneWorld(rig.spine, qA.multiply(qB));
    }

    // aim direction (world)
    vD.set(-Math.sin(yawW) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(yawW) * Math.cos(this.pitch))
      .applyQuaternion(qRoot)
      .normalize();

    if (w > 0.001) {
      // 3) arm: hand in front of the chest along the aim, elbow down and out
      rig.arm.getWorldPosition(vS);
      const upper = vS.distanceTo(rig.fore.getWorldPosition(vT));
      const reach = upper + vT.distanceTo(rig.hand.getWorldPosition(vP));
      vT.copy(vS).addScaledVector(vD, reach * 0.8).addScaledVector(vUp, -reach * 0.12);
      vT.lerpVectors(vP, vT, w); // vP = animated hand position
      // Elbow: down, a little out to the side and forward — never backward.
      const pole = vP.copy(vUp).multiplyScalar(-1).addScaledVector(vLeft, -0.3 * sideSign).addScaledVector(vFwd, 0.35);
      pole.addScaledVector(vD, -pole.dot(vD)).normalize();
      solveTwoBone(rig.arm, rig.fore, rig.hand, vT, pole);

      // The solver's shoulder swing keeps the animation's arm twist (a running
      // arm swings back → the elbow sticks out behind). Roll the arm around
      // shoulder→hand so the elbow points along the pole; the hand stays put.
      rig.arm.getWorldPosition(vS);
      vX.copy(rig.hand.getWorldPosition(vY)).sub(vS).normalize(); // roll axis
      vY.copy(rig.fore.getWorldPosition(vZ)).sub(vS);
      vY.addScaledVector(vX, -vY.dot(vX)); // elbow, off the axis
      vZ.copy(pole).addScaledVector(vX, -pole.dot(vX)); // pole, off the axis
      if (vY.lengthSq() > 1e-8 && vZ.lengthSq() > 1e-8) {
        const roll = Math.atan2(vX.dot(vY.clone().cross(vZ)), vY.dot(vZ));
        rotateBoneWorld(rig.arm, qA.setFromAxisAngle(vX, roll * w));
      }

      // 4) wrist: grip axis along the aim, palm toward the body, fingers down
      vX.copy(vD);
      vZ.copy(vLeft).multiplyScalar(sideSign).addScaledVector(vX, -vX.dot(vLeft) * sideSign).normalize();
      vY.crossVectors(vZ, vX);
      mBasis.makeBasis(vX, vY, vZ);
      qA.setFromRotationMatrix(mBasis);
      rig.hand.getWorldQuaternion(qB);
      setBoneWorldQuaternion(rig.hand, qB.slerp(qA, w));
    }

    // 5) close the hand: fingers wrap around the grip axis (+X), thumb over them
    rig.hand.getWorldQuaternion(qB);
    vX.set(1, 0, 0).applyQuaternion(qB);
    vY.set(0, 1, 0).applyQuaternion(qB);
    rig.index.forEach((bone, i) => rotateBoneWorld(bone, qA.setFromAxisAngle(vX, CURL[i] * this.grip)));
    if (rig.thumb[0]) rotateBoneWorld(rig.thumb[0], qA.setFromAxisAngle(vY, THUMB_ROLL * this.grip));
    rig.thumb.forEach((bone, i) => rotateBoneWorld(bone, qA.setFromAxisAngle(vX, THUMB_CURL[i] * this.grip)));

    rig.all.forEach((bone, i) => rig.written[i].copy(bone.quaternion));

    // 6) item pose: in the fist, along the grip axis
    rig.hand.getWorldPosition(vS);
    const palm = vS.distanceTo(rig.index[0]?.getWorldPosition(vT) ?? vS) || 0.05;
    vZ.set(0, 0, 1).applyQuaternion(qB);
    this.pose.position.copy(vS).addScaledVector(vY, palm * this.gripAlong).addScaledVector(vZ, palm * this.gripOut);
    this.pose.direction.copy(vX);
    this.pose.palm = palm;
    return this.pose;
  }
}
