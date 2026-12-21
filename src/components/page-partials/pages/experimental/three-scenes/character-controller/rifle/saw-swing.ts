import { MathUtils, Quaternion, Vector3, type Object3D } from "three";
import { rotateBoneWorld, solveTwoBone } from "../character-animation/ik-utils";
import { CUT_TIME, READY_SAW, SAW_ATTACKS, SAW_PERIOD, type SawPose } from "./weapons";

const ease = MathUtils.smootherstep;

// The teeth stay in the cut while the player leans into the bar.
export function groundPressure(time: number) {
  return ease(time, 0.21, CUT_TIME) - ease(time, 0.68, 1.04);
}

/** The hips lead the shoulders, the hands lead the tip. The blade hangs low
 * through the first half of the return instead of retracing the cutting arc. */
export function sawStroke(time: number, action: SawPose = READY_SAW) {
  const wind = ease(time, 0, 0.32);
  const pull = ease(time, 0.26, 0.59);
  const through = ease(time, CUT_TIME - 0.17, CUT_TIME + 0.17);
  const chop = ease(time, CUT_TIME - 0.18, CUT_TIME + 0.125);
  const sink = ease(time, 0.45, 0.72);
  const recover = ease(time, 0.67, SAW_PERIOD);
  const lift = ease(time, 0.81, SAW_PERIOD);
  const turn = ease(time, 0.19, 0.575);
  const reach = wind - recover;
  if (action.groundCut) {
    const raise = ease(time, 0, 0.24) - ease(time, 0.24, CUT_TIME);
    const press = groundPressure(time);
    return {
      yaw: -0.46 + 0.25 * raise + 0.46 * press,
      pitch: -0.38 - 0.55 * raise + 1.33 * press,
      roll: 0.27 * raise, shoulder: -0.25 - 0.23 * raise + 0.26 * press,
      side: -0.23 * raise, height: -0.53 + 0.66 * raise + 0.14 * press,
      reach: 0.62 - 0.18 * raise, weight: press,
    };
  }
  const kind = SAW_ATTACKS[action.attack].kind;
  // Every path starts and finishes at the same carry pose. Delay the
  // tip on the backswing and allow the wrists to lead on the way out.
  if (kind === "reverse") return {
    yaw: -0.46 + 1.87 * wind - 2.82 * through + 0.95 * recover,
    pitch: -0.38 + 0.72 * wind - 0.55 * through - 0.34 * sink + 0.17 * lift,
    roll: -1.7 * reach,
    shoulder: -0.25 + 0.97 * wind - 1.54 * turn + 0.57 * recover,
    side: 0.43 * wind - 0.79 * pull + 0.36 * recover,
    height: -0.53 - 0.14 * wind + 0.45 * pull + 0.18 * sink - 0.49 * lift,
    reach: 0.62 - 0.09 * reach + 0.5 * Math.sin(Math.PI * pull),
    weight: reach,
  };
  if (kind === "thrust") {
    const extend = ease(time, 0.255, CUT_TIME) - ease(time, 0.55, 0.87);
    return {
      yaw: -0.46 + 0.31 * reach + 0.15 * extend,
      pitch: -0.38 + 0.42 * reach + 0.04 * extend,
      roll: 0.62 * reach,
      shoulder: -0.25 - 0.42 * reach + 0.78 * extend,
      side: -0.43 * (reach - extend),
      height: -0.53 + 0.12 * reach + 0.13 * extend,
      reach: 0.62 - 0.33 * reach + 0.86 * extend,
      weight: reach,
    };
  }
  if (kind === "overhead") return {
    yaw: -0.46 + 0.36 * wind + 0.19 * through - 0.55 * recover,
    pitch: -0.38 - 1.19 * wind + 2.36 * ease(time, 0.29, 0.56) - 1.17 * lift,
    roll: 0.1 * reach,
    shoulder: -0.25 + 0.19 * wind + 0.2 * turn - 0.39 * recover,
    side: -0.09 * wind + 0.16 * pull - 0.07 * recover,
    height: -0.53 + 1.04 * wind - 1.02 * pull - 0.34 * sink + 0.32 * lift,
    reach: 0.62 - 0.28 * reach + 0.69 * Math.sin(Math.PI * pull) + 0.22 * (pull - recover),
    weight: reach,
  };
  return {
    // Angles in the character's local frame. Positive pitch cuts down.
    yaw: -0.46 - 1.02 * wind + 2.96 * through - 1.94 * recover,
    pitch: -0.38 - 0.53 * wind + 1.58 * chop + 0.13 * sink - 1.18 * lift,
    roll: 0.94 * ease(time, 0.1, 0.4) - 1.22 * sink + 0.28 * lift,
    shoulder: -0.25 - 0.62 * wind + 1.53 * turn - 0.91 * recover,
    side: -0.34 * wind + 0.68 * pull - 0.34 * recover,
    height: -0.53 + 0.79 * wind - 0.88 * pull - 0.22 * sink + 0.31 * lift,
    reach: 0.62 - 0.045 * reach + 0.425 * Math.sin(Math.PI * pull),
    weight: reach,
  };
}

/** Shift the weight over the planted feet before the controller's ground
 * pass. Work in metres even on the centimetre-scale Mixamo skeleton. */
export function buildSawStance(root: Object3D) {
  const hips = root.getObjectByName("mixamorigHips");
  if (!hips?.parent) return;
  const parent = hips.parent;
  const legs = ["Left", "Right"].map(side => ({
    thigh: root.getObjectByName("mixamorig" + side + "UpLeg")!,
    shin: root.getObjectByName("mixamorig" + side + "Leg")!,
    foot: root.getObjectByName("mixamorig" + side + "Foot")!,
    target: new Vector3(), pole: new Vector3(),
  }));
  if (legs.some(l => !l.thigh || !l.shin || !l.foot)) return;
  const offset = new Vector3(), axis = new Vector3(), up = new Vector3(0, 1, 0);
  const body = new Quaternion(), rotation = new Quaternion();
  return (time: number, amount: number, action: SawPose) => {
    if (!amount || (time >= SAW_PERIOD && !action.guard)) return;
    const kind = SAW_ATTACKS[action.attack].kind;
    const twist = action.groundCut ? 0.15 : kind === "reverse" ? -1 : kind === "overhead" ? 0.25 : 1;
    const load = ease(time, 0, 0.24);
    const drive = ease(time, 0.21, 0.53);
    const brace = ease(time, 0.38, 0.62);
    const release = ease(time, 0.65, SAW_PERIOD);
    root.getWorldQuaternion(body);
    for (const leg of legs) {
      leg.foot.getWorldPosition(leg.target);
      const hip = leg.thigh.getWorldPosition(axis);
      leg.shin.getWorldPosition(leg.pole).sub(hip).projectOnPlane(offset.subVectors(leg.target, hip));
      if (leg.pole.lengthSq() < 0.0001) leg.pole.set(0, 0, 1).applyQuaternion(body);
      leg.pole.normalize();
    }
    offset.set(-0.063 * load + 0.14 * drive - 0.077 * release,
      -0.065 * load + 0.035 * drive - 0.072 * brace + 0.102 * release,
      -0.045 * load + 0.14 * drive - 0.095 * release);
    offset.x *= twist;
    if (action.groundCut) {
      const pressure = groundPressure(time);
      offset.set(-0.025 * load + 0.025 * release, -0.045 * (load - release) - 0.195 * pressure, 0.045 * pressure);
    } else if (kind === "thrust") offset.z += 0.07 * (drive - release);
    else if (kind === "overhead") offset.y -= 0.045 * (brace - release);
    offset.y -= action.guard * (0.065 + 0.035 * action.deflect);
    offset.z -= action.guard * (0.04 + 0.04 * action.deflect);
    offset.multiplyScalar(amount).applyQuaternion(body).add(hips.getWorldPosition(axis));
    hips.position.copy(parent.worldToLocal(offset));
    rotateBoneWorld(hips, rotation.setFromAxisAngle(up, amount * twist * (-0.24 * load + 0.54 * drive - 0.3 * release)));
    for (const leg of legs) solveTwoBone(leg.thigh, leg.shin, leg.foot, leg.target, leg.pole);
  };
}
