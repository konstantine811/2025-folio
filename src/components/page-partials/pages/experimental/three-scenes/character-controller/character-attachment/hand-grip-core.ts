import { Euler, MathUtils, Matrix4, Object3D, Quaternion, Vector3 } from "three";
import { rotateBoneWorld, setBoneWorldQuaternion, solveTwoBone } from "../character-animation/ik-utils";

/**
 * Grip a cylinder and raise the arm to follow a world target while aiming.
 * Mixamo rigs include a 2-finger variant where only the thumb and index chains
 * drive the hand.
 *
 * Grip frame in wrist space: X is the handle axis toward the thumb, Z is the
 * palm normal, and Y completes the frame. A rig without the little finger
 * uses the FBX bone axes instead.
 */

const deg = MathUtils.degToRad;
const LOCAL_Z = new Vector3(0, 0, 1);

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

// Local angles in degrees from knuckle to tip, fitted to the pilot's skinned
// hand around the 27 mm handle. X closes the finger, Z brings it across the palm.
const FIST = {
  Index:  { curl: [20, 53, 74.5], spread: [6, 0, 0] },
  Middle: { curl: [73.5, 40, 66.5], spread: [-1, 0, 0] },
  Ring:   { curl: [53.5, 66, 61], spread: [-1, 0, 0] },
  Pinky:  { curl: [54, 52.5, 29], spread: [-7, 0, 0] },
  Thumb:  { curl: [15.5, 8.5, -16], spread: [-14, 12, 31] },
};
// Absolute X angles for the independently hinged mannequin fingers.
const HUB_FIST = {
  index: [73, 78, 58],
  middle: [87, 83, 66],
  ring: [80, 75, 60],
  pinky: [61, 77, 62],
};
// Fallback for a two-chain rig without independent fingers.
const CURL = [0.95, 1.05, 0.75];
const THUMB_CURL = [0.25, 0.5, 0.45]; // thumb 1-3 around the grip axis: over the fingers
const THUMB_ROLL = -0.1; // thumb base around the finger axis (− = toward the palm)
const SPINE_SHARE = 0.3; // part of the aim the chest takes
const ARM_BLEND_SECONDS = 0.32;
const RUN_BLEND_SECONDS = 0.15;
const LENS_TO_GRIP = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);

const norm = (name: string) => name.replace(/^mixamorig[:_]?/i, "").replace(/[:_]/g, "");

type Rig = {
  spine: Object3D | null;
  arm: Object3D;
  fore: Object3D;
  hand: Object3D;
  index: Object3D[];
  thumb: Object3D[];
  fingers: { bone: Object3D; pose: Quaternion }[];
  /** Fixed handle center in the wrist's local coordinates. */
  center: Vector3 | null;
  /** hand frame (X grip, Y fingers, Z palm) in the hand bone's space */
  frame: Quaternion;
  /** Knuckle used to measure palm length. */
  palm: Object3D | null;
  /** every bone this solver writes, in that order */
  all: Object3D[];
  animated: Quaternion[];
  written: Quaternion[];
};

function buildRig(root: Object3D, side: "Right" | "Left"): Rig | null {
  const bones = new Map<string, Object3D>();
  root.traverse((node) => {
    if ((node as { isBone?: boolean }).isBone) bones.set(norm(node.name), node);
  });
  const b = (n: string) => bones.get(side + n);
  const arm = b("Arm");
  const fore = b("ForeArm");
  const hand = b("Hand");
  if (!arm || !fore || !hand) return null;
  const spine = bones.get("Spine2") ?? bones.get("Spine1") ?? null;
  const index = ["HandIndex1", "HandIndex2", "HandIndex3"].map(b).filter(Boolean) as Object3D[];
  const thumb = ["HandThumb1", "HandThumb2", "HandThumb3"].map(b).filter(Boolean) as Object3D[];
  const fingers: Rig["fingers"] = [];
  let center: Vector3 | null = null;
  const frame = new Quaternion();
  const knuckle = b("HandMiddle1") ?? index[0] ?? null;
  const little = b("HandPinky1") ?? b("HandRing1");
  const palm = bones.has(side.toLowerCase() + "fingerindex1") ? index[0]?.parent : null;
  if (palm) {
    // The mannequin has rigid links in centimetres. Hold the narrow part
    // of the torch across the palm instead of adding curl to the current clip.
    const sign = side === "Right" ? 1 : -1;
    frame.copy(palm.quaternion);
    if (sign < 0) frame.multiply(new Quaternion().setFromAxisAngle(LOCAL_Z, Math.PI));
    center = new Vector3(2 * sign, 7.25, 1.69).applyQuaternion(palm.quaternion);
    for (const bone of index) fingers.push({ bone, pose: new Quaternion() });
    for (const [name, curl] of Object.entries(HUB_FIST)) {
      curl.forEach((angle, i) => {
        const bone = bones.get(side.toLowerCase() + "finger" + name + (i + 1));
        if (bone) fingers.push({ bone, pose: new Quaternion().setFromEuler(new Euler(deg(angle), 0, 0)) });
      });
    }
    thumb.forEach((bone, i) => fingers.push({ bone, pose: new Quaternion().setFromEuler(
      new Euler(deg([-34, 35, 26][i]), 0, deg(sign * [16, -11, -14][i])),
    ) }));
  } else if (index[0] && little && knuckle) {
    const sign = side === "Right" ? 1 : -1;
    const g = index[0].position.clone().sub(little.position);
    const width = g.length();
    g.normalize();
    const f = knuckle.position.clone();
    f.addScaledVector(g, -f.dot(g)).normalize();
    const z = new Vector3().crossVectors(g, f).multiplyScalar(sign);
    // Grip the straight section behind the wider head. The barrel stays seated
    // here even while the fingers close or a new animation starts.
    center = index[0].position.clone().lerp(little.position, 0.5)
      .addScaledVector(g, width * 0.456)
      .addScaledVector(f, width * 0.083)
      .addScaledVector(z, width * 0.469);
    // Seat the handle diagonally across the palm so the wrist can stay
    // aligned with the raised forearm while the lens points forward.
    frame.setFromRotationMatrix(new Matrix4().makeBasis(g, f.multiplyScalar(sign), z))
      .multiply(new Quaternion().setFromAxisAngle(LOCAL_Z, sign * deg(19)));
    for (const [name, { curl, spread }] of Object.entries(FIST)) {
      curl.forEach((angle, i) => {
        const bone = b(`Hand${name}${i + 1}`);
        if (!bone) return;
        const pose = new Quaternion().setFromEuler(new Euler(deg(angle), 0, sign * deg(spread[i])));
        fingers.push({ bone, pose });
      });
    }
  }
  const joints = center ? fingers.map(({ bone }) => bone) : [...index, ...thumb];
  const all = [...(spine ? [spine] : []), arm, fore, hand, ...joints];
  return {
    spine,
    arm,
    fore,
    hand,
    index,
    thumb,
    fingers,
    center,
    frame,
    palm: knuckle,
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
  /** Includes wrist roll. The model's lens points along local +Z. */
  rotation: Quaternion;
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
const qFrameInv = new Quaternion();
const qGrip = new Quaternion();
const shoulderAngles = new Euler(0, 0, 0, "XZY");

function aimFullHand(rig: Rig, yaw: number, pitch: number, sign: number, weight: number, swing: number) {
  // Bring the forearm forward and slightly inward. Ease out of the inward
  // turn when reaching high, low or away from the body.
  const shoulderYaw = yaw * 0.6;
  const splay = deg(20) + 0.18 * Math.max(0, -yaw * sign);
  const lift = deg(31) + 0.5 * pitch;
  const bend = deg(41) + (pitch < 0 ? 0.6 : 0.38) * pitch;
  const turnIn = deg(25) - 0.32 * Math.max(Math.abs(pitch), yaw * sign);

  vX.set(-Math.sin(shoulderYaw), 0, Math.cos(shoulderYaw)).applyQuaternion(qRoot).multiplyScalar(sign);
  vY.copy(vUp).negate();
  vZ.crossVectors(vX, vY);
  qA.setFromRotationMatrix(mBasis.makeBasis(vX, vY, vZ));
  qA.multiply(qB.setFromEuler(shoulderAngles.set(-splay, -turnIn * sign, -lift * sign)));
  qB.setFromAxisAngle(LOCAL_Z, -bend * sign);

  // Use the steady forearm as the roll reference so the beam stays level
  // as the running elbow passes through the line of aim.
  vY.set(0, 1, 0).applyQuaternion(qB).applyQuaternion(qA);
  if (swing > 0) {
    // Shoulder in world space, elbow in local space. Preserve more of the
    // extended elbow when pointing down to keep the wrist comfortable.
    qA.slerp(rig.arm.getWorldQuaternion(qFrameInv), swing);
    qB.slerp(rig.fore.quaternion, swing * (0.8 + 0.65 * Math.min(0, pitch)));
  }
  rig.arm.parent!.getWorldQuaternion(qFrameInv).invert();
  rig.arm.quaternion.slerp(qFrameInv.multiply(qA), weight);
  rig.fore.quaternion.slerp(qB, weight);

  // Compensate at the wrist for the arm swing while keeping the grip fixed.
  const forearm = qA.multiply(qB);
  vZ.crossVectors(vD, vY).normalize().multiplyScalar(sign);
  vY.crossVectors(vZ, vD);
  qGrip.setFromRotationMatrix(mBasis.makeBasis(vD, vY, vZ));
  rig.hand.quaternion.slerp(forearm.invert().multiply(qGrip).multiply(qFrameInv.copy(rig.frame).invert()), weight);
}

export class HandGripSolver {
  private rig: Rig | null = null;
  private rigRoot: Object3D | null = null;
  private aimProgress = 0;
  private runProgress = 0;
  private grip = 0;
  /** smoothed aim in character space (rad) */
  private yaw = 0;
  private pitch = 0;
  /** grip center from the wrist, for a hand without the other fingers: along the fingers / out of the palm (× palm length) */
  gripAlong = 0.8;
  gripOut = 0.8;
  readonly pose: GripPose = { position: new Vector3(), direction: new Vector3(0, 0, 1), rotation: new Quaternion(), palm: 0.06 };

  constructor(private side: "Right" | "Left" = "Right") {}

  /** Give held keyframes back to the mixer, including on drop. */
  restore() {
    const rig = this.rig;
    if (!rig) return;
    rig.all.forEach((bone, i) => {
      if (bone.quaternion.equals(rig.written[i])) bone.quaternion.copy(rig.animated[i]);
    });
  }

  /**
   * @param root   the character model group (forward = local +Z)
   * @param target world point to aim at, or null to just hold the item
   * @param running whether the run clip is active on the ground
   * @returns the item pose, or null if the rig has no arm bones
   */
  update(root: Object3D, delta: number, target: Vector3 | null, running = false): GripPose | null {
    this.restore();
    if (this.rigRoot !== root) {
      this.rig = buildRig(root, this.side);
      this.rigRoot = root;
    }
    const rig = this.rig;
    if (!rig) return null;

    rig.all.forEach((bone, i) => rig.animated[i].copy(bone.quaternion));
    root.updateWorldMatrix(true, true);

    const k = (rate: number) => 1 - Math.exp(-rate * delta);
    this.grip = Math.min(1, this.grip + delta / 0.18);
    // The fingers stay closed while the arm blends back to the locomotion clip.
    this.aimProgress = MathUtils.clamp(this.aimProgress + (target ? delta : -delta) / ARM_BLEND_SECONDS, 0, 1);
    this.runProgress = MathUtils.clamp(this.runProgress + (running ? delta : -delta) / RUN_BLEND_SECONDS, 0, 1);
    const w = MathUtils.smoothstep(this.aimProgress, 0, 1);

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
      if (rig.center) {
        // Estimate the lens line from waist height. Looking down moves the
        // fist lower and out toward the hip. Use the shoulder as a stable
        // reference so the walking clip's arm swing never steers the light.
        const reach = vS.distanceTo(rig.fore.getWorldPosition(vT)) + vT.distanceTo(rig.hand.getWorldPosition(vP));
        vS.addScaledVector(vUp, -0.84 * reach);
        const slope = vD.copy(target).sub(vS).normalize().dot(vUp);
        const down = Math.max(0, -slope);
        vS.addScaledVector(vUp, -0.5 * down * reach)
          .addScaledVector(vFwd, (0.58 - 0.34 * down) * reach)
          .addScaledVector(vLeft, 0.55 * slope * reach * sideSign);
      }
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
    } else if (w === 0) {
      // Blend out from the last aim direction without first swinging forward.
      this.yaw = this.pitch = 0;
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

    // 3) The mixer supplies the stride phase. Fade its influence at gait
    // changes and reduce the swing for steep aim angles.
    const swing = 0.42 * MathUtils.smoothstep(this.runProgress, 0, 1) * Math.cos(this.pitch) ** 2;
    if (rig.center) {
      if (w > 0) aimFullHand(rig, yawW, this.pitch, sideSign, w, swing);
    } else if (w > 0.001) {
      // Sample hub rig: hand in front of the chest, elbow down and out.
      rig.arm.getWorldPosition(vS);
      const upper = vS.distanceTo(rig.fore.getWorldPosition(vT));
      const reach = upper + vT.distanceTo(rig.hand.getWorldPosition(vP));
      vT.copy(vS).addScaledVector(vD, reach * 0.8).addScaledVector(vUp, -reach * 0.12);
      vT.lerpVectors(vP, vT, w * (1 - swing)); // vP = animated hand position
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

      // Wrist: grip axis along the aim, palm toward the body, fingers down
      vX.copy(vD);
      vZ.copy(vLeft).multiplyScalar(sideSign).addScaledVector(vX, -vX.dot(vLeft) * sideSign).normalize();
      vY.crossVectors(vZ, vX);
      mBasis.makeBasis(vX, vY, vZ);
      qA.setFromRotationMatrix(mBasis).multiply(qFrameInv.copy(rig.frame).invert());
      rig.hand.getWorldQuaternion(qB);
      setBoneWorldQuaternion(rig.hand, qB.slerp(qA, w));
    }

    // 4) The grip axis follows the wrist. Each joint blends to its own local
    // pose so a bent parent can never reverse its child's hinge.
    rig.hand.getWorldQuaternion(qB).multiply(rig.frame).normalize();
    this.pose.rotation.copy(qB).multiply(LENS_TO_GRIP);
    vX.set(1, 0, 0).applyQuaternion(qB).normalize();
    rig.hand.getWorldPosition(vS);
    const palm = (rig.palm && vS.distanceTo(rig.palm.getWorldPosition(vT))) || 0.08;
    if (rig.center) {
      for (const { bone, pose } of rig.fingers) bone.quaternion.slerp(pose, this.grip);
      rig.hand.localToWorld(this.pose.position.copy(rig.center));
    } else {
      vY.set(0, 1, 0).applyQuaternion(qB);
      vZ.set(0, 0, 1).applyQuaternion(qB);
      rig.index.forEach((bone, i) => rotateBoneWorld(bone, qA.setFromAxisAngle(vX, CURL[i] * this.grip)));
      if (rig.thumb[0]) rotateBoneWorld(rig.thumb[0], qA.setFromAxisAngle(vY, THUMB_ROLL * this.grip));
      rig.thumb.forEach((bone, i) => rotateBoneWorld(bone, qA.setFromAxisAngle(vX, THUMB_CURL[i] * this.grip)));
      this.pose.position.copy(vS).addScaledVector(vY, palm * this.gripAlong).addScaledVector(vZ, palm * this.gripOut);
    }

    rig.all.forEach((bone, i) => rig.written[i].copy(bone.quaternion));
    this.pose.direction.copy(vX);
    this.pose.palm = palm;
    return this.pose;
  }
}
