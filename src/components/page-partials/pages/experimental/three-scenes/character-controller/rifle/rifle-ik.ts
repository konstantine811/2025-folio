import { MathUtils, Matrix4, Quaternion, Vector3, type Object3D } from "three";
import { placeElbow, rotateBoneWorld, setBoneWorldQuaternion, shoulderSwing } from "../character-animation/ik-utils";
import { CUT_TIME, READY_SAW, swordWeight, type SawPose } from "./weapons";
import { groundPressure, sawStroke } from "./saw-swing";
import { RELOAD, RIFLE_POINTS } from "./rifle-config";
import type { ProneReload } from "../stance/prone-reload";
import { boltHand, reloadWrist } from "./rifle-reload";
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
function placeArm(arm: Arm, goal: Vector3, weight: number, orientation?: Quaternion, rotationWeight = weight, pole?: Vector3, poleWeight = weight, bend = Infinity) {
  if (weight <= 0) return;
  arm.hand.getWorldPosition(hand);
  reach.lerpVectors(hand, goal, weight);
  arm.hand.getWorldQuaternion(rotation).slerp(orientation ?? turn.copy(barrel).multiply(arm.rotation), rotationWeight);

  placeElbow(arm.arm, arm.fore, arm.hand, arm.upper, arm.lower, reach, pole, poleWeight);
  arm.fore.getWorldPosition(elbow);
  to.subVectors(reach, elbow).normalize();
  // A palm-up pose can contain almost half a turn of roll at the wrist
  // in the FBX. Roll the forearm with the hand to avoid pinching the skin.
  // Both rigs have the wrist on the forearm's local +Y axis.
  from.copy(UP).applyQuaternion(rotation);
  // Between two holds the turn may pass through a folded wrist: straighten it.
  const fold = from.angleTo(to);
  if (fold > bend) {
    rotation.premultiply(turn.setFromAxisAngle(axisCross.crossVectors(from, to).normalize(), fold - bend));
    from.copy(UP).applyQuaternion(rotation);
  }
  turn.setFromUnitVectors(from, to).multiply(rotation);
  if (rotationWeight < 1) {
    arm.fore.getWorldQuaternion(swing);
    from.copy(UP).applyQuaternion(swing);
    swing.premultiply(aimRotation.setFromUnitVectors(from, to));
    turn.slerp(swing, 1 - rotationWeight);
  }
  setBoneWorldQuaternion(arm.fore, turn);
  setBoneWorldQuaternion(arm.hand, rotation);
}

const X = new Vector3(1, 0, 0);
/** A blade held upright close to the body: radians, and shares of the arm from between the shoulders. */
const TUCK = { pitch: -2.15, side: -.42, height: -.3, reach: .42 };

const sawRotation = new Quaternion();
// Local basis of the Mixamo sword grip. Preserve the authored wrist roll,
// including when the bar points directly behind the shoulder.
const gripAxis = new Vector3(0.957, 0.280, -0.077).normalize();
const edge = new Vector3(-0.48, 0.16, -0.86).projectOnPlane(gripAxis).normalize();
const gripFrame = new Quaternion().setFromRotationMatrix(
  new Matrix4().makeBasis(new Vector3().crossVectors(edge, gripAxis), edge, gripAxis));
const teethDown = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI);
const rightShoulder = new Vector3(), leftShoulder = new Vector3();
const pole = new Vector3();

// Limit the shared handle to the intersection of the two arms' reach.
// Clamping each wrist separately lets one hand slip during the wind-up.
function gripLimit(delta: Vector3, offset: Vector3, length: number) {
  if (to.addVectors(delta, offset).lengthSq() <= length * length) return 1;
  const a = delta.lengthSq(), b = delta.dot(offset);
  const c = offset.lengthSq() - length * length;
  return MathUtils.clamp((Math.sqrt(Math.max(0, b * b - a * c)) - b) / Math.max(a, 1e-8), 0, 1);
}

// On the follow-through the rear grip can fold into the inside shoulder.
// Slide the shared handle sideways along the other arm's reach sphere.
function clearShoulder(inside: Vector3, offset: Vector3, outside: Vector3, otherOffset: Vector3, length: number) {
  from.addVectors(pivot, offset).sub(inside);
  const clearance = 0.35 * length;
  if (from.lengthSq() >= clearance * clearance) return;
  to.addVectors(pivot, otherOffset).sub(outside);
  const radius = to.length();
  local.copy(from).projectOnPlane(to);
  if (local.lengthSq() < 1e-8) local.subVectors(outside, inside).projectOnPlane(to);
  local.normalize();
  const along = local.dot(from);
  const gap = Math.sqrt(along * along + clearance * clearance - from.lengthSq()) - along;
  pivot.copy(to.addScaledVector(local, gap).setLength(radius)).add(outside).sub(otherOffset);
}

const leading = new Quaternion(), supporting = new Quaternion();
const shaft = new Vector3(), palmAxis = new Vector3(), alongArm = new Vector3();
const gripPoint = new Vector3(), radial = new Vector3(), axisCross = new Vector3();
/** World elbow directions of the recorded strike, blended over the default. */
const elbows = { clip: 0, right: new Vector3(), left: new Vector3() };
function swordPole(side:number) {
  pole.set(side*.88,-1,-.24).applyQuaternion(body);
  return elbows.clip ? pole.normalize().lerp(side<0 ? elbows.right : elbows.left, elbows.clip) : pole;
}
function recordElbow(arm:Arm, out:Vector3) {
  arm.arm.getWorldPosition(shoulder);
  out.subVectors(arm.hand.getWorldPosition(hand), shoulder);
  elbow.subVectors(arm.fore.getWorldPosition(elbow), shoulder).projectOnPlane(out);
  out.copy(elbow).normalize();
}

// Estimate the bend plane with the fist as an extension of the forearm.
// Rotate the closed hand around the round hilt, keeping its centre fixed.
// Even in a reverse cut the knuckles should follow the elbow.
function alignSwordHand(arm:Arm, socket:RifleGrip["blade"]["right"], side:number,
  centre:Vector3, scale:number, pair:boolean, out:Quaternion) {
  shaft.set(0,0,1).applyQuaternion(sawRotation);
  gripPoint.copy(centre).addScaledVector(shaft,pair ? 0 : -side*.06*scale);
  alongArm.subVectors(gripPoint,arm.arm.getWorldPosition(shoulder));
  const length = Math.max(.001,alongArm.length());
  alongArm.divideScalar(length);
  const forearm = arm.lower+.12*scale;
  const upper = MathUtils.clamp((length*length+arm.upper**2-forearm**2)/(2*length),-arm.upper,arm.upper);
  const height = Math.sqrt(Math.max(0,arm.upper**2-upper**2));
  radial.copy(swordPole(side)).projectOnPlane(alongArm).normalize().multiplyScalar(-height)
    .addScaledVector(alongArm,length-upper).projectOnPlane(shaft);
  palmAxis.copy(UP).applyQuaternion(socket.rotation).applyQuaternion(sawRotation).projectOnPlane(shaft).normalize();
  radial.addScaledVector(palmAxis,.035);
  const roll = Math.atan2(axisCross.crossVectors(palmAxis,radial).dot(shaft),palmAxis.dot(radial));
  out.setFromAxisAngle(shaft,roll).multiply(sawRotation);
}

/** Where the elbow would leave the fist bent too far, as with the blade held
 * behind the back, let the palm tilt on the hilt instead of folding the wrist. */
const LOOSE = { from: 1.05, most: .7 };
function loosenWrist(arm:Arm, socket:RifleGrip["blade"]["right"], wrist:Vector3, orientation:Quaternion, scale:number, amount:number) {
  arm.arm.getWorldPosition(shoulder);
  gripPoint.copy(socket.wrist).multiplyScalar(scale).applyQuaternion(orientation).negate().add(wrist);
  shaft.set(0,0,1).applyQuaternion(orientation);
  gripPoint.addScaledVector(shaft,-.06*scale);
  let tilt = LOOSE.most;
  for(let i=0;i<3;i++) {
    alongArm.subVectors(wrist,shoulder);
    const length = MathUtils.clamp(alongArm.length(),.001,arm.upper+arm.lower);
    alongArm.normalize();
    const upper = MathUtils.clamp((length*length+arm.upper**2-arm.lower**2)/(2*length),-arm.upper,arm.upper);
    // Forearm direction for this wrist, from the solved elbow.
    radial.copy(swordPole(1)).projectOnPlane(alongArm).normalize().multiplyScalar(-Math.sqrt(Math.max(0,arm.upper**2-upper**2)))
      .addScaledVector(alongArm,length-upper).normalize();
    palmAxis.copy(UP).applyQuaternion(socket.rotation).applyQuaternion(orientation);
    const step = Math.min(tilt,Math.max(0,palmAxis.angleTo(radial)-LOOSE.from)*amount);
    if(step<.001) return;
    tilt -= step;
    turn.setFromAxisAngle(axisCross.crossVectors(palmAxis,radial).normalize(),step);
    orientation.premultiply(turn);
    wrist.sub(gripPoint).applyQuaternion(turn).add(gripPoint);
  }
}

/** Carry across the torso, lift to the right and cut through centre at CUT_TIME. */
export function solveSawGrip(root: Object3D, grip: RifleGrip, time: number, weight: number, authored = 0, low = 0, action: SawPose = READY_SAW, sword = false, clip = 0, tuck = 0) {
  const { right, left } = grip;
  const saw = sword ? grip.blade : grip.saw;
  const stroke = sawStroke(time, action);
  const recorded = authored * swordWeight(time, action);
  const { guard, deflect } = action;
  if (guard) {
    // Brace the motor by the right shoulder with the bar crossing the face.
    stroke.yaw = MathUtils.lerp(stroke.yaw, (sword ? .89 : 1.28) + deflect * 0.13, guard);
    stroke.pitch = MathUtils.lerp(stroke.pitch, (sword ? -.85 : -.46) - 0.16 * deflect, guard);
    stroke.roll = MathUtils.lerp(stroke.roll, -1.42, guard);
    stroke.shoulder = MathUtils.lerp(stroke.shoulder, -0.49 - 0.15 * deflect, guard);
    stroke.side = MathUtils.lerp(stroke.side, -0.47, guard);
    stroke.height = MathUtils.lerp(stroke.height, -0.23 + 0.06 * deflect, guard);
    stroke.reach = MathUtils.lerp(stroke.reach, 0.71 - 0.14 * deflect, guard);
  }
  // Drop both the handle and tip for a low target. Rejoin the ordinary
  // follow-through before the bar would run into the ground.
  const pressure = action.groundCut ? groundPressure(time) : 0;
  const dip = action.groundCut || action.kick ? 0 : low * (1 - MathUtils.smoothstep(Math.abs(time - CUT_TIME), 0, 0.16));
  stroke.pitch += 0.52 * dip;
  stroke.height -= 0.38 * dip;
  if(sword && action.attack===3 && !action.groundCut) {
    stroke.pitch -= .16*(MathUtils.smoothstep(time,.47,.6)-MathUtils.smoothstep(time,.7,1.12));
  }
  root.getWorldQuaternion(body);

  // Unbrace the rifle clips' forward shoulder and let the torso follow
  // the cut. Otherwise the rear wrist folds into the shoulder on the way down.
  if (grip.chest) {
    from.subVectors(left.arm.getWorldPosition(leftShoulder), right.arm.getWorldPosition(rightShoulder))
      .applyQuaternion(swing.copy(body).invert());
    const twist = Math.atan2(from.z, from.x) + stroke.shoulder;
    rotateBoneWorld(grip.chest, turn.setFromAxisAngle(UP, MathUtils.clamp(twist, -0.85, 0.85) * weight * (1 - Math.max(recorded, clip))));
    if (pressure) rotateBoneWorld(grip.chest, turn.setFromAxisAngle(local.copy(X).applyQuaternion(body), pressure * 0.34));
  }
  right.arm.getWorldPosition(rightShoulder);
  left.arm.getWorldPosition(leftShoulder);
  pivot.lerpVectors(rightShoulder, leftShoulder, 0.5);
  forward.set(stroke.side, stroke.height, stroke.reach)
    .multiplyScalar(right.upper + right.lower).applyQuaternion(body);
  if (sword && recorded && !action.kick) {
    // Keep the recorded step and torso turn, but drive the longer blade
    // through a continuous arc. The saw clip rolls its wrist behind the head.
    const spin = action.attack === 4;
    const reverse = action.attack === 1;
    const load = MathUtils.smoothstep(time,0,.29);
    const cut = MathUtils.smootherstep(time,.27,.65);
    const recover = MathUtils.smootherstep(time,.66,1.1);
    const raised = load-recover;
    const arc = load-2*cut+recover;
    const reach = 1-MathUtils.smootherstep(Math.abs(time-CUT_TIME),0,.265);
    const across = reverse ? 1 : -1;
    const shoulderYaw = Math.atan2(rightShoulder.z-leftShoulder.z,leftShoulder.x-rightShoulder.x);
    if (spin) {
      body.slerp(turn.setFromAxisAngle(UP,shoulderYaw),MathUtils.smoothstep(time,0,.15)*(1-recover));
    }
    stroke.yaw = -.46*(1-raised) + across*(spin ? .84 : 1.54)*arc - (spin ? .29 : 0)*reach;
    stroke.pitch = -.38*(1-raised) + .12*raised + across*(spin ? .15 : .58)*arc + dip*.52;
    stroke.roll = across*.79*raised;
    forward.set(across*.38*arc,-.53+.26*raised+.19*arc-.38*dip,.62-.06*raised+.51*reach)
      .multiplyScalar(right.upper + right.lower).applyQuaternion(body);
  } else if (authored) {
    // Blend the recorded two-hand arc into the shared handle. Preserve
    // forward reach at impact even for the pilot's shorter forearms.
    right.hand.getWorldPosition(rightWrist);
    left.hand.getWorldPosition(leftWrist);
    const path = rightWrist.lerp(leftWrist, 0.5).sub(pivot);
    const impact = 1 - MathUtils.smoothstep(Math.abs(time - CUT_TIME), 0, 0.085);
    forward.lerp(path, authored * (1 - 0.9 * guard) * (0.42 - 0.18 * stroke.weight - 0.18 * impact));
  }
  if (action.groundCut && pressure) {
    // Aim from a tucked two-handed grip. Use the actual bar length of
    // this rig so the pilot and the taller mannequin reach the same spot.
    const goal = local.subVectors(action.groundCut.point, pivot).applyQuaternion(swing.copy(body).invert());
    const axis = from.copy(goal);
    const push = MathUtils.smoothstep(time, CUT_TIME, 0.64);
    axis.z = Math.max(0.08, axis.z - 0.26 - 0.08 * push);
    axis.y += 0.15;
    const yaw = MathUtils.clamp(Math.atan2(axis.x, axis.z), -1.1, 1.1);
    const pitch = Math.atan2(-axis.y, Math.max(0.08, Math.hypot(axis.x, axis.z)));
    stroke.yaw = MathUtils.lerp(stroke.yaw, yaw, pressure);
    stroke.pitch = MathUtils.lerp(stroke.pitch, pitch, pressure);
    const depth = 0.985 - 0.05 * push;
    goal.addScaledVector(axis.normalize(), -depth * saw.scale);
    forward.lerp(goal.applyQuaternion(body), pressure);
  }
  sawRotation.copy(body).multiply(turn.setFromAxisAngle(UP, stroke.yaw))
    .multiply(turn.setFromAxisAngle(X, stroke.pitch)).multiply(teethDown)
    .multiply(turn.setFromAxisAngle(from.set(0, 0, 1), stroke.roll));
  if (recorded && (!sword || action.kick)) {
    // The downloaded rig's grip runs from pinky to index knuckle.
    // Take that axis before wrist IK. The right hand leads the cut,
    // while the midpoint of both wrists defines the moving handle.
    const wrist = right.hand.getWorldQuaternion(rotation);
    const blade = from.copy(gripAxis).applyQuaternion(wrist);
    wrist.multiply(gripFrame);
    const path = right.hand.getWorldPosition(rightWrist).lerp(left.hand.getWorldPosition(leftWrist), 0.5).sub(pivot);
    const impact = action.kick ? 0 : 1 - MathUtils.smoothstep(Math.abs(time - CUT_TIME), 0, 0.09);
    // Bring the cutting edge through the reticle on both player rigs.
    if (impact) {
      const centre = local.set(0, -0.26 - 0.34 * dip, 1.1).applyQuaternion(body).sub(path);
      turn.setFromUnitVectors(blade, centre.normalize());
      wrist.premultiply(swing.identity().slerp(turn, 0.83 * impact));
      path.lerp(local.set(0, -0.27 - 0.35 * dip, 0.94).multiplyScalar(right.upper + right.lower)
        .applyQuaternion(body), 0.64 * impact);
    }
    forward.lerp(path, recorded);
    sawRotation.slerp(wrist, recorded);
  }
  elbows.clip = clip;
  if (clip) {
    // The recorded hands carry the hilt, and the elbows follow the turning
    // shoulders rather than the heading of the character.
    const wrist = right.hand.getWorldQuaternion(rotation).multiply(gripFrame);
    const path = right.hand.getWorldPosition(rightWrist).lerp(left.hand.getWorldPosition(leftWrist), 0.5).sub(pivot);
    forward.lerp(path, clip);
    sawRotation.slerp(wrist, clip);
    body.slerp(turn.setFromAxisAngle(UP, Math.atan2(rightShoulder.z-leftShoulder.z,leftShoulder.x-rightShoulder.x)), clip);
    recordElbow(right, elbows.right);
    recordElbow(left, elbows.left);
  }
  if (tuck) {
    // The blade upright by the right shoulder, out of the way of whoever is in front.
    const amount = tuck * (1 - clip);
    root.getWorldQuaternion(rotation);
    turn.copy(rotation).multiply(swing.setFromAxisAngle(X, TUCK.pitch)).multiply(teethDown);
    sawRotation.slerp(turn, amount);
    forward.lerp(local.set(TUCK.side, TUCK.height, TUCK.reach).multiplyScalar(right.upper + right.lower).applyQuaternion(rotation), amount);
  }
  if(sword) {
    local.addVectors(pivot,forward);
    alignSwordHand(right,saw.right,-1,local,saw.scale,false,leading);
    alignSwordHand(left,saw.left,1,local,saw.scale,false,supporting);
  } else {
    leading.copy(sawRotation);
    supporting.copy(sawRotation);
  }
  rightWrist.copy(saw.right.wrist).multiplyScalar(saw.scale).applyQuaternion(leading);
  leftWrist.copy(saw.left.wrist).multiplyScalar(saw.scale).applyQuaternion(supporting);
  const limit = Math.min(
    gripLimit(forward, from.subVectors(pivot, rightShoulder).add(rightWrist), (right.upper + right.lower) * 0.97),
    gripLimit(forward, from.subVectors(pivot, leftShoulder).add(leftWrist), (left.upper + left.lower) * 0.97),
  );
  pivot.addScaledVector(forward, limit);
  clearShoulder(leftShoulder, leftWrist, rightShoulder, rightWrist, left.upper + left.lower);
  clearShoulder(rightShoulder, rightWrist, leftShoulder, leftWrist, right.upper + right.lower);
  rightWrist.add(pivot);
  leftWrist.add(pivot);
  // The blade is mounted in the right fist, so only the rear hand may loosen.
  if (elbows.clip) loosenWrist(left, saw.left, leftWrist, supporting, saw.scale, elbows.clip);
  placeArm(right, rightWrist, weight, turn.copy(leading).multiply(saw.right.rotation),
    weight, sword ? swordPole(-1) : pole.set(-0.85, -1, -0.25).applyQuaternion(body));
  placeArm(left, leftWrist, weight, turn.copy(supporting).multiply(saw.left.rotation),
    weight, sword ? swordPole(1) : pole.set(0.85, -1, -0.25).applyQuaternion(body));
  for (const finger of saw.right.fingers) finger.bone.quaternion.slerp(finger.rotation, weight);
  for (const finger of saw.left.fingers) finger.bone.quaternion.slerp(finger.rotation, weight);
}

/** Paired blades use two independent wrist paths. Take the turning frame
 * from the shoulders for the spin so the arms follow the recorded pivot.
 * `clip`: share of a recorded strike, whose arms already carry the blades. */
export function solveDualGrip(root:Object3D, grip:RifleGrip, time:number, weight:number, action:SawPose, clip = 0, tuck = 0) {
  root.getWorldQuaternion(body);
  elbows.clip = 0;
  const spin = action.attack === 4 && !action.kick;
  const heavy = action.attack === 3 || !!action.groundCut;
  const slash = MathUtils.smoothstep(time,0,.24) - MathUtils.smoothstep(time,.69,1.1);
  if (spin && slash) {
    from.subVectors(grip.left.arm.getWorldPosition(leftShoulder),grip.right.arm.getWorldPosition(rightShoulder));
    const yaw = Math.atan2(-from.z,from.x);
    body.slerp(turn.setFromAxisAngle(UP,yaw),slash);
  }
  for(const side of [-1,1]) {
    const arm = side<0 ? grip.right : grip.left;
    const socket = side<0 ? grip.blade.right : grip.blade.left;
    const lead = (action.attack === 1 ? 1 : -1) === side;
    const active = action.kick ? 0 : lead || heavy || spin ? slash : 0;
    const cross = MathUtils.smootherstep(time,.26,.66);
    const extend = 1-MathUtils.smoothstep(Math.abs(time-CUT_TIME),0,.24);
    const guard = action.guard;
    const thrust = action.attack === 2;
    let yaw = side*(.69 + (spin ? .97 : thrust || heavy ? -.62 : .94-2.88*cross)*active);
    let pitch = -.46 + (heavy ? -1.05+2.36*cross : .17+.59*cross)*active;
    let lift = -.63 + active*(heavy ? 1.24-1.35*cross : .42+.19*side*(1-2*cross));
    let out = .27 + active*(spin ? .56 : heavy ? -.15 : thrust ? -.43 : .22-.84*cross);
    let reach = .54 + active*(spin ? -.18 : .4*extend);
    // Retract the other elbow as a counterweight, with its edge guarding
    // the ribs. Keep the thrust directed through the centre line.
    if (!lead && !spin && !heavy && !action.kick) {
      out += .09*extend;
      reach -= .22*extend;
      lift += .14*extend;
      yaw -= side*.32*extend;
    }
    if (thrust && lead && !action.kick) pitch += .19*extend;
    if (action.kick) { out += .5*slash; reach -= .47*slash; pitch += slash; }
    if (action.groundCut) { pitch += .67*extend; lift -= .65*extend; }
    yaw = MathUtils.lerp(yaw,-side*.9,guard);
    pitch = MathUtils.lerp(pitch,-.86-.18*action.deflect,guard);
    lift = MathUtils.lerp(lift,-.39,guard);
    out = MathUtils.lerp(out,-.1,guard);
    reach = MathUtils.lerp(reach,.77+side*.12-.09*action.deflect,guard);
    if (tuck) {
      yaw = MathUtils.lerp(yaw,side*.15,tuck);
      pitch = MathUtils.lerp(pitch,TUCK.pitch,tuck);
      lift = MathUtils.lerp(lift,-.55,tuck);
      out = MathUtils.lerp(out,.1,tuck);
      reach = MathUtils.lerp(reach,.45,tuck);
    }
    sawRotation.copy(body).multiply(turn.setFromAxisAngle(UP,yaw))
      .multiply(turn.setFromAxisAngle(X,pitch)).multiply(teethDown)
      .multiply(turn.setFromAxisAngle(from.set(0,0,1),side*(heavy ? .1 : active*.45)));
    pivot.set(side*out,lift,reach).multiplyScalar(arm.upper+arm.lower).applyQuaternion(body)
      .add(arm.arm.getWorldPosition(shoulder));
    alignSwordHand(arm,socket,side,pivot,grip.blade.scale,true,leading);
    pivot.add(local.copy(socket.wrist).setZ(socket.wrist.z+side*.06)
      .multiplyScalar(grip.blade.scale).applyQuaternion(leading));
    const hold = weight*(1-clip);
    placeArm(arm,pivot,hold,turn.copy(leading).multiply(socket.rotation),hold,
      swordPole(side));
    for(const finger of socket.fingers) finger.bone.quaternion.slerp(finger.rotation,weight);
  }
}

/** `square`: a lying chest faces the sights, without the braced turn of the shoulders.
 * `drag`: a crawling right hand takes the weapon along by itself, pointing as `barrel`
 * says and no lower than `floor`. `change`: a lying body changes the magazine. */
export type LowHold = { square: number; drag: number; barrel: Quaternion; floor: number; ground: number; change: ProneReload };

/** The left hand can release the weapon during reload. The right stays
 * seated, and both poses are expressed in the same moving rifle frame. */
export function solveRifleGrip(
  root: Object3D, grip: RifleGrip, target: Vector3 | null, aim: number, armed: number, reload: number,
  reloadPhase?: number, heavy = false, pistol = false, low?: LowHold,
) {
  const { right, left, scale, chest } = grip;
  const exchange = reloadPhase !== undefined && grip.hips && reload > 0;
  const drag = low?.drag ?? 0;
  const hold = (1 - drag) * (exchange ? 1 - reload * MathUtils.smoothstep(reloadPhase, 0.03, 0.12)
    * (1 - MathUtils.smoothstep(reloadPhase, RELOAD.underGuard, RELOAD.brace)) : 1 - reload);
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
    const stance = MathUtils.clamp(Math.atan2(from.z, from.x) - BRACED_YAW, -MAX_TWIST, MAX_TWIST) * (1 - (low?.square ?? 0));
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
    // The machine gun has a broad rear housing. Brace it below the cheek
    // and farther forward to leave room for the helmet.
    pivot.set(-depth, (heavy ? -0.105 : 0.03) * scale, depth + (heavy ? 0.065 * scale : 0))
      .applyQuaternion(aimRotation).add(shoulder);
    if (pistol) pivot.add(from.set(.14,-.02,.16).multiplyScalar(scale).applyQuaternion(aimRotation));
    // Converge from the shifted bore, including on nearby targets.
    aimRotation.setFromRotationMatrix(basis.lookAt(target, pivot, UP));
    barrel.slerp(aimRotation, aim);
    to.subVectors(right.wrist, RIFLE_POINTS.stock).multiplyScalar(scale).applyQuaternion(aimRotation).add(pivot);
    rightWrist.lerp(to, aim);
  }
  if (drag && low) {
    barrel.slerp(low.barrel, drag);
    rightWrist.y = MathUtils.lerp(rightWrist.y, Math.max(rightWrist.y, low.floor), drag);
  }
  const change = low?.change.share ?? 0;
  if (change && low) {
    barrel.slerp(low.change.barrel, change);
    rightWrist.lerp(low.change.wrist, change);
  }
  leftWrist.subVectors(left.wrist, right.wrist);
  // On a compact sidearm the support palm cups the trigger hand.
  if (pistol) {
    leftWrist.z -= .265;
    leftWrist.y -= .092;
    leftWrist.x += .022;
  } else if (heavy) {
    leftWrist.y -= 0.055;
    leftWrist.z -= 0.035;
  }
  leftWrist.multiplyScalar(scale).applyQuaternion(barrel).add(rightWrist);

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
    if (low?.square) {
      boltHand(grip, barrel, reloadPhase, low.square * reload, leftRotation);
      leftWrist.y = Math.max(leftWrist.y, low.ground + 0.05 * scale * low.square);
    }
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
  if (exchange && low?.square) {
    // The elbow stays out at the side: near the ground at the weapon, higher on the way to the belt.
    const { drop, pocket, lift, align } = RELOAD;
    const back = MathUtils.smoothstep(reloadPhase, drop, pocket) * (1 - MathUtils.smoothstep(reloadPhase, lift, align));
    // Passing the shoulder the arm points straight out: only up is left for the elbow.
    const beside = Math.sqrt(4 * back * (1 - back));
    const lying = low.square * reload;
    placeArm(left, leftWrist, armed, leftRotation, armed * MathUtils.lerp(contact, 1, lying),
      pole.set(1, MathUtils.lerp(-0.45, 0.7, back), -0.2).lerp(from.set(0.15, 1.2, -0.3), beside).applyQuaternion(body), armed * change, MathUtils.lerp(Math.PI, 1.15, lying));
  } else placeArm(left, leftWrist, exchange ? armed : armed * contact, leftRotation, armed * contact);
  for (const finger of right.fingers) finger.bone.quaternion.slerp(finger.rotation, armed);
  for (const { bone, rotation } of left.fingers) {
    bone.quaternion.slerp(rotation, armed * contact);
    if (magazineGrip && grip.magazine.thumb && /thumb1$/i.test(bone.name)) {
      bone.quaternion.slerp(grip.magazine.thumb, magazineGrip);
    }
    if (openFingers && !/thumb/i.test(bone.name)) bone.quaternion.slerp(OPEN_HAND, openFingers);
  }
}
