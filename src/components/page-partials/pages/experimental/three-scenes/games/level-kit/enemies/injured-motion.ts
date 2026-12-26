import { MathUtils, Matrix4, Quaternion, Vector3, type Group, type Interpolant, type Object3D } from "three";
import { adaptMixamoClip } from "../../../character-controller/character-animation/adapt-mixamo-clip";
import type { GroundQuery } from "../../../character-controller/character-animation/foot-ik-core";
import { placeElbow, rotateBoneWorld, solveTwoBone } from "../../../character-controller/character-animation/ik-utils";
import type { Limb } from "./enemy-limbs";

export const INJURY_URLS = ["zombie reaction hit", "walking", "zombie idle", "zombie stand up (3)", "zombie headbutt"]
  .map(name => encodeURI("/3d-models/animations-pack/Not So Scary Zombie Pack/" + name + ".fbx"));

const ease = MathUtils.smoothstep;
export const CRAWL_STRIDE = 0.76;

const SWING = 0.22;
/** Catch a push with real steps: one foot stands where it is while the other
 * swings past it, so nothing slides. Physics supplies the bend of the back.
 * Build it on the current pose, then call `pose` over the recorded one. */
export function catchingSteps(model: Object3D, direction: Vector3, distance: number) {
  const count = 2 + Math.floor(distance / 0.4);
  const legs = ["Left", "Right"].map(side => {
    const [hip, knee, ankle] = ["UpLeg", "Leg", "Foot"].map(name => model.getObjectByName("mixamorig" + side + name)!);
    return { hip, knee, ankle, stand: ankle.getWorldPosition(new Vector3()), from: new Vector3(), swing: -1 };
  });
  // The foot already further along the push stays, the other one goes first.
  const first = legs[0].stand.dot(direction) > legs[1].stand.dot(direction) ? 1 : 0;
  const goal = new Vector3(), facing = new Vector3();
  const seconds = count * SWING;
  const travel = (t: number) => distance * (1 - Math.max(0, 1 - t / seconds) ** 1.7);
  return {
    seconds, travel,
    /** `standing`: where the ankles are in the recorded pose, if the body above them has moved since. */
    pose(t: number, standing?: Vector3[]) {
      const now = Math.min(count - 1, Math.floor(t / SWING));
      model.getWorldDirection(facing);
      // Bent knees let the standing leg reach back.
      const crouch = 0.055 * ease(t, 0, 0.16) * (1 - ease(t, seconds - 0.25, seconds));
      const soles = standing ?? legs.map(leg => leg.ankle.getWorldPosition(new Vector3()));
      const pelvis = legs[0].hip.parent!;
      pelvis.getWorldPosition(goal).y -= crouch;
      pelvis.position.copy(pelvis.parent!.worldToLocal(goal));
      pelvis.updateMatrixWorld(true);
      for (const [i, leg] of legs.entries()) {
        const home = goal.copy(soles[i]);
        const moving = (now + first) % 2 === i && t < seconds;
        if (moving) {
          if (leg.swing !== now) {
            leg.swing = now;
            leg.from.copy(leg.stand);
          }
          const land = distance * Math.min(1, (now + 1) / (count - 1));
          const phase = t / SWING - now;
          home.addScaledVector(direction, land - travel(t));
          home.set(MathUtils.lerp(leg.from.x, home.x, ease(phase, 0, 1)), home.y + 0.13 * Math.sin(Math.PI * phase),
            MathUtils.lerp(leg.from.z, home.z, ease(phase, 0, 1)));
          leg.stand.copy(home);
        } else home.set(leg.stand.x, home.y, leg.stand.z);
        solveTwoBone(leg.hip, leg.knee, leg.ankle, home, facing);
      }
    },
  };
}

// Sample only rotations. The navigation system owns horizontal travel and
// floor height. The frame at 0.9 s of stand up (3) is prone, on the elbows.
export function injuredMotion(model: Object3D, sources: Group[]) {
  const bone = (name: string) => model.getObjectByName("mixamorig" + name)!;
  const hips = bone("Hips"), spine = bone("Spine1"), neck = bone("Neck");
  let asset = hips;
  while (asset.parent && asset.parent !== model) asset = asset.parent;
  const clips = sources.map((source, i) => adaptMixamoClip({
    name: INJURY_URLS[i], target: asset, source, skipMissingBones: true,
  }));
  const channels = clips[0].tracks.filter(t => t.name.endsWith(".quaternion")).map(track => {
    const joint = model.getObjectByName(track.name.split(".")[0])!;
    return {
      joint, initial: joint.quaternion.clone(),
      curves: clips.map(clip => {
        const t = clip.tracks.find(t => t.name === track.name);
        return (t as unknown as { createInterpolant(): Interpolant } | undefined)?.createInterpolant();
      }),
    };
  });
  const sides = (["Left", "Right"] as const).map(side => ({
    anchor: new Vector3(), planted: false,
    side, sign: side === "Left" ? 1 : -1,
    knuckle: model.getObjectByName("mixamorig" + side + "HandMiddle1"),
    arm: bone(side + "Arm"), elbow: bone(side + "ForeArm"), hand: bone(side + "Hand"),
    thigh: bone(side + "UpLeg"), knee: bone(side + "Leg"), foot: bone(side + "Foot"), toe: bone(side + "ToeBase"),
  }));
  const q = new Quaternion(), turn = new Quaternion(), facing = new Quaternion();
  const a = new Vector3(), b = new Vector3(), axis = new Vector3(), origin = new Vector3();
  const start = hips.position.clone();
  const push = new Vector3(), pole = new Vector3(), goal = new Vector3();
  const head = bone("Head"), crown = bone("HeadTop_End");
  const torso = bone("Spine2"), base = bone("Spine");
  const veil = [1, 2, 3, 4].map(i => model.getObjectByName("Veil0" + i)).filter((b): b is Object3D => !!b)
    .map(joint => ({ joint, initial: joint.quaternion.clone() }));
  const longClaws = veil.length > 0;
  const saved = [new Quaternion(), new Quaternion(), new Quaternion()];
  const right = new Vector3(), along = new Vector3(), normal = new Vector3();
  const frame = new Matrix4(), orientation = new Quaternion();

  // Correct both pitch and roll. The prone source is lying on one hip,
  // which would put the Stalker's opposite knee underground.
  function square(joint: Object3D, child: Object3D, left: Object3D, rightJoint: Object3D,
    pitch: number, yaw: number, roll: number, blend: number) {
    along.copy(child.getWorldPosition(a)).sub(joint.getWorldPosition(b)).normalize();
    right.copy(left.getWorldPosition(a)).sub(rightJoint.getWorldPosition(b)).projectOnPlane(along).normalize();
    normal.crossVectors(right, along);
    orientation.setFromRotationMatrix(frame.makeBasis(right, along, normal)).invert();
    turn.copy(facing).multiply(q.setFromAxisAngle(axis.set(0, 1, 0), yaw))
      .multiply(q.setFromAxisAngle(axis.set(1, 0, 0), pitch))
      .multiply(q.setFromAxisAngle(axis.set(0, 1, 0), roll)).multiply(orientation);
    rotateBoneWorld(joint, q.identity().slerp(turn, blend));
  }

  function direct(parent: Object3D, child: Object3D, x: number, y: number, z: number, weight = 1) {
    child.getWorldPosition(a).sub(parent.getWorldPosition(b)).normalize();
    axis.set(x, y, z).normalize().applyQuaternion(facing);
    turn.setFromUnitVectors(a, axis);
    rotateBoneWorld(parent, q.identity().slerp(turn, weight));
  }

  // Fit each arm to a stationary palm with the elbow pointing outwards.
  function plant(arm: Object3D, elbow: Object3D, hand: Object3D, sign: number) {
    elbow.getWorldPosition(a);
    const upper = a.distanceTo(arm.getWorldPosition(b));
    const lower = a.distanceTo(hand.getWorldPosition(b));
    placeElbow(arm, elbow, hand, upper, lower, goal, pole.set(sign, -0.37, -0.56).applyQuaternion(facing));
    elbow.getWorldPosition(a);
    hand.getWorldPosition(b).sub(a).normalize();
    rotateBoneWorld(elbow, turn.setFromUnitVectors(b, goal.sub(a).normalize()));
  }

  return (age: number, stride: number, walking: number, down: number, attack: number,
    missing: ReadonlySet<Limb>, ground: GroundQuery) => {
    const crawl = ease(down, 0.08, 0.73);
    const phase = stride * Math.PI * 2;
    const bite = ease(attack, 0.34, 0.57) * (1 - ease(attack, 0.57, 0.96));
    const reaction = (1 - ease(age, 0.23, 0.63)) * (1 - crawl);
    const lunge = ease(attack, 0, 0.18) * (1 - ease(attack, 0.68, 1.1));
    model.getWorldPosition(origin);
    model.getWorldQuaternion(facing);
    hips.position.copy(start);
    for (const { joint, curves, initial } of channels) {
      const [hit, walk, rest, prone, butt] = curves;
      joint.quaternion.copy(initial);
      if (rest) joint.quaternion.fromArray(rest.evaluate(age % clips[2].duration));
      if (walk && walking) joint.quaternion.slerp(q.fromArray(walk.evaluate(stride * clips[1].duration)), walking);
      if (butt && lunge) joint.quaternion.slerp(q.fromArray(butt.evaluate(attack * 1.9)), lunge);
      if (hit && reaction) joint.quaternion.slerp(q.fromArray(hit.evaluate(age * 1.55)), reaction);
      if (prone && crawl) joint.quaternion.slerp(q.fromArray(prone.evaluate(0.88 + 0.035 * Math.sin(phase))), crawl);
    }
    const roll = missing.has("LeftArm") ? -1 : missing.has("RightArm") ? 1 : 0;
    rotateBoneWorld(spine, turn.setFromAxisAngle(axis.set(0, 0, 1).applyQuaternion(facing),
      (1 - crawl) * roll * 0.16 + crawl * Math.sin(phase) * 0.1));
    const sway = Math.sin(phase + 0.45) * walking;
    const load = Math.cos(phase * 2) * walking;
    const brace = ease(crawl, 0.18, 1);
    const catchFall = ease(crawl, 0.08, 0.54);
    let slope = 0;
    if (crawl) {
      const [left, right] = sides;
      const front = push.set(0, 0, 0.65).applyQuaternion(facing).add(origin);
      const rise = ground(front.x, front.z, origin.y + 0.5, 1)?.y ?? origin.y;
      slope = Math.atan2(rise - origin.y, 0.65);
      square(hips, base, left.thigh, right.thigh, 1.46 - slope, -0.1 * sway, 0.08 * sway, brace);
      square(base, torso, left.arm, right.arm, 1.38 - slope - 0.07 * load, 0.14 * sway, -0.1 * sway, brace);
      square(torso, neck, left.arm, right.arm, 1.22 - slope + 0.1 * load, 0.08 * sway, 0.14 * sway, brace);
      direct(neck, head, -0.16 * sway, 0.53 + 0.12 * load - 0.21 * bite, 1, brace);
      direct(head, crown, 0, 1, (longClaws ? 0.26 : 0.12) + 0.18 * bite, brace);
    }
    for (const { joint, initial } of channels) joint.quaternion.slerp(initial, 1 - ease(age, 0, 0.15));
    // Anchor the standing stride to the lowest foot. During collapse let
    // the hips sink first, then brace on the palms and the remaining knee.
    const height = hips.getWorldPosition(a).y;
    let sole = Infinity;
    for (const { foot, toe } of sides) sole = Math.min(sole, foot.getWorldPosition(a).y - 0.095, toe.getWorldPosition(a).y - 0.045);
    const target = MathUtils.lerp(height - sole, (longClaws ? 0.20 : 0.17) + 0.018 * load, crawl);
    hips.getWorldPosition(a).y = MathUtils.lerp(height, origin.y + target, ease(age, 0, 0.16));
    a.add(push.set(0.055 * sway, 0.06 * bite + 0.009 * Math.sin(age * 4), 0.17 * bite)
      .applyQuaternion(facing).multiplyScalar(crawl));
    hips.position.copy(hips.parent!.worldToLocal(a));
    if (!crawl) return;
    // The Stalker's hanging tendrils should trail along the sand instead
    // of inheriting the full forward pitch of the pelvis.
    for (let i = 0; i < veil.length; i++) {
      const { joint, initial } = veil[i];
      joint.quaternion.copy(initial);
      const next = veil[i + 1]?.joint;
      if (next) direct(joint, next, 0.13 * Math.sin(phase - i * 0.6) * walking, -Math.tan(slope) - 0.06 - 0.08 * i, -1, brace);
    }
    for (const leg of sides) {
      const { side, sign, arm, elbow, hand, knuckle, thigh, knee, foot, toe } = leg;
      const t = (stride + (sign < 0 ? 0.5 : 0)) % 1;
      const support = 0.57;
      const recovery = Math.max(0, (t - support) / (1 - support));
      const lift = Math.sin(Math.PI * recovery) ** 2 * walking;
      if (!missing.has(`${side}Arm`)) {
        saved[0].copy(arm.quaternion);
        saved[1].copy(elbow.quaternion);
        saved[2].copy(hand.quaternion);
        // While planted the root advances past the hand. Swing it clear
        // of the floor on the return, reaching ahead for the next pull.
        const travel = CRAWL_STRIDE * (ease(recovery, 0, 1) - t + support / 2);
        const planted = t < support && walking > 0.4 && brace === 1 && !bite;
        goal.set(sign * (0.39 + 0.13 * lift), 0, (longClaws ? 0.94 : 0.8) + travel * walking)
          .applyQuaternion(facing).add(origin);
        if (planted && leg.planted && Math.hypot(goal.x - leg.anchor.x, goal.z - leg.anchor.z) < 0.3) goal.copy(leg.anchor);
        else {
          const floor = ground(goal.x, goal.z, origin.y + 0.5, 1)?.y ?? origin.y;
          goal.y = floor + (longClaws ? 0.115 : 0.075) + lift * 0.14;
          leg.anchor.copy(goal);
        }
        leg.planted = planted;
        plant(arm, elbow, hand, sign);
        if (knuckle) direct(hand, knuckle, -0.08 * sign, (longClaws ? -0.10 : -0.24) + lift * 0.19, 1);
        arm.quaternion.slerp(saved[0], 1 - catchFall);
        elbow.quaternion.slerp(saved[1], 1 - catchFall);
        hand.quaternion.slerp(saved[2], 1 - catchFall);
      }
      if (!missing.has(`${side}UpLeg`)) {
        saved[0].copy(thigh.quaternion);
        saved[1].copy(knee.quaternion);
        saved[2].copy(foot.quaternion);
        const flex = (1 + sign * sway) * 0.5;
        const height = thigh.getWorldPosition(a).y;
        const upper = a.distanceTo(knee.getWorldPosition(b));
        const angle = 0.19 + 0.66 * flex;
        const x = sign * upper * Math.sin(angle), z = -upper * Math.cos(angle);
        goal.set(x, 0, z).applyQuaternion(facing).add(thigh.getWorldPosition(a));
        const kneeFloor = ground(goal.x, goal.z, origin.y + 0.65, 1.3)?.y ?? origin.y;
        direct(thigh, knee, x, kneeFloor + 0.105 - height, z);
        const length = knee.getWorldPosition(a).distanceTo(foot.getWorldPosition(b));
        const bend = -sign * (0.10 + 0.53 * flex);
        goal.set(bend, 0, -1).normalize().multiplyScalar(length).applyQuaternion(facing).add(a);
        const footFloor = ground(goal.x, goal.z, kneeFloor + 0.65, 1.3)?.y ?? kneeFloor;
        direct(knee, foot, bend * length, footFloor + 0.105 + 0.06 * lift - a.y, -length);
        direct(foot, toe, 0, -Math.tan(slope) - 0.15, -1);
        thigh.quaternion.slerp(saved[0], 1 - brace);
        knee.quaternion.slerp(saved[1], 1 - brace);
        foot.quaternion.slerp(saved[2], 1 - brace);
      }
    }
  };
}
