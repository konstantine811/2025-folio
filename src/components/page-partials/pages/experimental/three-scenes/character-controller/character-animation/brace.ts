import { MathUtils, Matrix4, Quaternion, Vector3, type Object3D } from "three";
import { placeElbow, rotateBoneWorld, setBoneWorldQuaternion } from "./ik-utils";

/** A surface in the way of a ray: the point and its outward normal. */
export type Touch = { at: Vector3; normal: Vector3 };
/** Someone the hero may push aside. */
export type Bystander = {
  feet: Vector3;
  /** The upright body is in physical contact with the player's collider. */
  blocking?: () => boolean;
  /** Where the chest is, in `out`. */
  chest: (out: Vector3) => Vector3;
  /** The surface of the body on the way from a point towards another one. */
  touch: (from: Vector3, towards: Vector3, out: Touch) => boolean;
  /** Lean on the last spot touched. A runner blocked at the core also forces a step, in metres. */
  press: (point: Vector3, dir: Vector3, speed: number, dt: number, step?: number) => void;
};
export type BraceSite = {
  wall: (from: Vector3, dir: Vector3, reach: number, out: Touch) => boolean;
  people: () => Iterable<Bystander>;
};
type Grip = "palm" | "fist" | false;
export type BraceInput = {
  /** Horizontal speed of the body, m/s. */
  velocity: { x: number; z: number };
  /** Requested direction, even if the crowd has stopped or deflected the player. */
  intent?: { x: number; z: number };
  moving: boolean;
  running: boolean;
  /** What each hand can touch with: an open palm, or the back of a fist that holds something small. */
  free: { left: Grip; right: Grip };
  /** Both hands are on a weapon: people are met with the shoulder alone. */
  armed?: boolean;
  /** The weapon is aimed, striking or on its way to the hand: people still give way, but the chest stays with the weapon. */
  still?: boolean;
  /** False while something else owns the whole body. */
  enabled: boolean;
};

/** From the middle of the body: where a wall is touched and where it is let go. */
const NEAR = .62, FAR = .74;
/** The hand goes to the wall at most this far ahead and leaves it at most this far behind the shoulder. */
const AHEAD = .44, BEHIND = .06;
/** Wrist to surface with the palm flat on it. */
const PALM = .045, FIST = .075;
/** Seconds a hand takes from one hold to the next, and how far it lifts off the wall. */
const SWING = .46, LIFT = .08;
/** Seconds to lift a hand from the walking pose. */
const RAISE = .3;
const PERSON_FAR = 1.05;
/** Allow a small gap for the glove and the seams between moving body parts. */
const CONTACT = .012;
/** Radius of the sleeve just below the shoulder. */
const SLEEVE = .11, ELBOW = .075;
/** Maximum local joint speed (rad/s) when reaching and letting go. */
const TURN_RATE = 14;
const WRIST = 1.15;
/** Closer to the line of walking than this a person is in the way, and until this far the elbow stays up. */
const IN_THE_WAY = .58, PAST = .7;

const UP = new Vector3(0, 1, 0);
const f = new Vector3(), l = new Vector3(), v = new Vector3(), w = new Vector3(), n = new Vector3(), go = new Vector3(), to = new Vector3();
const shoulder = new Vector3(), elbow = new Vector3(), wrist = new Vector3(), goal = new Vector3(), out = new Vector3(), centre = new Vector3(), axis = new Vector3(), cross = new Vector3();
const q = new Quaternion(), hand = new Quaternion(), fore = new Quaternion(), turn = new Quaternion(), swing = new Quaternion();
const basis = new Matrix4();
const probe: Touch = { at: new Vector3(), normal: new Vector3() };
const body: Touch = { at: new Vector3(), normal: new Vector3() };
const FINGERS = /Hand(Index|Middle|Ring|Pinky)[1-3]$/;

const SIDES = ["left", "right"] as const;
type Side = typeof SIDES[number];
type Encounter = { who: Bystander; side: Side; close: number };

/** One palm: where it is, where it goes and how much of the arm it has. */
class Palm {
  readonly at = new Vector3();
  readonly normal = new Vector3();
  readonly from = new Vector3();
  readonly fromNormal = new Vector3();
  weight = 0;
  /** Seconds since it left its last hold. */
  time = Infinity;
  person?: Bystander;
  held = false;
  fist = false;
  private readonly pose = [new Quaternion(), new Quaternion(), new Quaternion()];
  lastWeight = 0;

  hold(at: Vector3, normal: Vector3) {
    if (this.held && !this.person && this.weight > .02) {
      this.now(this.from, this.fromNormal);
      this.time = 0;
    } else this.time = Infinity;
    this.at.copy(at);
    this.normal.copy(normal);
    this.person = undefined;
    this.held = true;
  }

  remember(joints: Object3D[]) {
    for (let i = 0; i < joints.length; i++) this.pose[i].copy(joints[i].quaternion);
  }

  /** After a hitch the feet can be well past the last hold. Keep the wall
   * blend and the joint turns in step without slowing the world-space swing. */
  blendStep(dt: number) { return this.person ? dt : Math.min(dt, 1 / 30); }

  /** Take this frame's fraction of the remaining turn. On release the target
   * is the walking pose, so a receding contact cannot drag the elbow around. */
  follow(joints: Object3D[], dt: number) {
    const before = MathUtils.smoothstep(this.lastWeight, 0, 1);
    const now = MathUtils.smoothstep(this.weight, 0, 1);
    const remaining = this.held ? 1 - before : before;
    const mix = remaining > 1e-5 ? Math.abs(now - before) / remaining : 1;
    for (let i = 0; i < joints.length; i++) {
      const prev = this.pose[i], target = joints[i].quaternion;
      // A change of bend plane or a wrap at ±π must not flip the sleeve in one frame.
      const angle = prev.angleTo(target);
      if (angle > 1e-6) prev.slerp(target, Math.min(mix, TURN_RATE * dt / angle));
      target.copy(prev);
    }
    joints[0].updateWorldMatrix(false, true);
  }

  now(at: Vector3, normal: Vector3) {
    const t = MathUtils.smootherstep(this.time / SWING, 0, 1);
    at.lerpVectors(this.from, this.at, t);
    normal.lerpVectors(this.fromNormal, this.normal, t);
    if (normal.lengthSq() < .05) normal.copy(this.normal);
    normal.normalize();
    at.addScaledVector(normal, LIFT * Math.sin(Math.PI * t));
  }
}

const bonesOf = (root: Object3D) => {
  const get = (name: string) => root.getObjectByName("mixamorig" + name);
  const arm = (side: string) => {
    const [arm, fore, hand] = ["Arm", "ForeArm", "Hand"].map(name => get(side + name));
    if (!arm || !fore || !hand) return;
    const fingers: Object3D[] = [];
    hand.traverse(o => { if (FINGERS.test(o.name)) fingers.push(o); });
    return { arm, fore, hand, fingers, joints: [arm, fore, hand] };
  };
  const left = arm("Left"), right = arm("Right"), spine = ["Spine", "Spine1", "Spine2"].map(get);
  if (!left || !right || spine.some(b => !b)) return;
  return { left, right, spine: spine as Object3D[] };
};
type Bones = NonNullable<ReturnType<typeof bonesOf>>;

/**
 * Hands and shoulders that know what is beside the body: a palm goes to a near
 * wall and stays on its spot while the hero walks past it, both palms stop them
 * at a wall ahead, and people are moved aside with an elbow and a shoulder.
 * Laid over the finished pose; `restore` takes it off again.
 */
export class Brace {
  readonly palms: Record<Side, Palm> = { left: new Palm(), right: new Palm() };
  /** Radians the chest has turned, positive to the left, and leaned to the side. */
  yaw = 0;
  lean = 0;
  private pitch = 0;
  private fast = false;
  private focus?: Encounter;
  private readonly blockers: Bystander[] = [];
  private owner?: Object3D;
  private bones?: Bones;
  private readonly saved: { bone: Object3D; turn: Quaternion }[] = [];
  private height = 0;
  private arm = .5;
  private breadth = .2;

  get active() { return this.palms.left.weight > .001 || this.palms.right.weight > .001 || Math.abs(this.yaw) + Math.abs(this.lean) + this.pitch > .001; }

  restore() {
    for (let i = this.saved.length - 1; i >= 0; i--) this.saved[i].bone.quaternion.copy(this.saved[i].turn);
    this.saved.length = 0;
  }

  reset() {
    this.restore();
    for (const side of SIDES) Object.assign(this.palms[side], { weight: 0, held: false, time: Infinity, person: undefined });
    this.pitch = this.yaw = this.lean = this.height = 0;
    this.fast = false;
    this.focus = undefined;
    this.blockers.length = 0;
  }

  apply(root: Object3D, dt: number, input: BraceInput, site: BraceSite) {
    if (this.owner !== root) {
      this.reset();
      this.owner = root;
      this.bones = bonesOf(root);
    }
    const bones = this.bones;
    if (!bones || dt <= 0) return;
    root.getWorldQuaternion(q);
    f.set(0, 0, 1).applyQuaternion(q).setY(0).normalize();
    l.set(f.z, 0, -f.x);
    root.getWorldPosition(centre);
    bones.left.arm.getWorldPosition(v);
    bones.right.arm.getWorldPosition(w);
    const height = (v.y + w.y) / 2 - centre.y;
    this.height = this.height ? MathUtils.damp(this.height, height, 6, dt) : height;
    this.arm = v.distanceTo(bones.left.fore.getWorldPosition(goal)) + goal.distanceTo(bones.left.hand.getWorldPosition(out));
    this.breadth = Math.min(.24, v.distanceTo(w) / 2);
    centre.y += this.height;

    go.set(input.velocity.x, 0, input.velocity.z);
    const speed = go.length();
    if (speed > .25) go.divideScalar(speed); else go.copy(f);
    let yaw = 0, lean = 0, pitch = 0;
    // The large mannequin runs even without Shift. Give the transition some
    // room so that contact slowing it down cannot swap hand and shoulder each frame.
    this.fast = speed > (this.fast ? 2.4 : 3) || (this.fast && this.blockers.length > 0 && input.moving);
    const running = input.running || this.fast;
    this.blockers.length = 0;
    // People may have stopped the feet, so the controls tell where the hero wants to go.
    if (input.intent) to.set(input.intent.x, 0, input.intent.z).normalize(); else to.copy(go);
    const on = input.enabled && input.moving;
    const pushing = input.enabled && (input.intent ? to.lengthSq() > 0 : input.moving);
    for (const side of SIDES) if (input.free[side]) this.palms[side].fist = input.free[side] === "fist";
    // A momentary miss on a moving arm cancels pressure without changing focus.
    this.focus = pushing ? this.meet(site) : undefined;
    let person = this.focus;
    if (person && !running && !this.inTheWay(person, speed, site)) person = undefined;
    let ahead = false;
    if (on && !input.running && !person && go.dot(f) > .8) {
      w.copy(centre);
      w.y -= .14;
      ahead = site.wall(w, f, FAR, probe) && Math.abs(probe.normal.y) < .35 && probe.normal.dot(f) < -.8
        && w.distanceTo(probe.at) < (this.palms.left.held || this.palms.right.held ? FAR : NEAR);
    }

    for (const side of SIDES) {
      const palm = this.palms[side], sign = side === "left" ? 1 : -1;
      const free = !!input.free[side];
      let hold = false;
      if (person?.side === side) {
        // The run swings a bent arm by itself. On a walk the elbow has to come up.
        hold = free && !running && !input.armed;
        if (hold) palm.person = person.who;
        // Bring the leading shoulder forward when the feet stop against a body.
        const front = MathUtils.smoothstep(v.subVectors(person.who.feet, centre).setY(0).normalize().dot(f), .6, 1);
        yaw -= sign * (.5 + .32 * front) * person.close;
        lean += sign * .1 * (1 - front) * person.close;
        pitch = (running ? .42 : .14) * person.close * front;
      } else if (on && !input.running && !person && !palm.person) {
        if (free && ahead) hold = this.reachAhead(palm, sign, site);
        else {
          const wall = this.reachBeside(palm, sign, free, speed, site);
          hold = wall.hold;
          // Close by, the shoulder on that side draws in from the wall.
          yaw += sign * .22 * wall.close * (free ? .5 : 1);
          lean += sign * (free ? .05 : -.04) * wall.close;
        }
      }
      palm.held = hold;
      palm.time += dt;
      palm.lastWeight = palm.weight;
      const release = free ? .32 : palm.person ? .2 : .1;
      palm.weight = MathUtils.clamp(palm.weight + palm.blendStep(dt) * (hold ? 1 / RAISE : -1 / release), 0, 1);
      if (!palm.weight) palm.person = undefined;
    }
    if (input.still) yaw = lean = pitch = 0;
    this.yaw = MathUtils.damp(this.yaw, yaw, 9, dt);
    this.lean = MathUtils.damp(this.lean, lean, 9, dt);
    this.pitch = MathUtils.damp(this.pitch, pitch, 14, dt);
    if (!this.active && !person && !this.blockers.length) return;

    for (const bone of bones.spine) {
      this.keep(bone);
      rotateBoneWorld(bone, turn.setFromAxisAngle(UP, this.yaw / 3));
      // Positive leans to the character's left.
      rotateBoneWorld(bone, turn.setFromAxisAngle(f, -this.lean / 3));
      if (this.pitch > .001) rotateBoneWorld(bone, turn.setFromAxisAngle(l, this.pitch / 3));
    }
    for (const side of SIDES) this.poseArm(bones[side], this.palms[side], side === "left" ? 1 : -1, dt);
    // Only the finished pose can tell whether the hand actually arrived.
    if (this.blockers.length) this.clearPath(bones, running, speed, dt, site);
    else if (person) this.press(person, bones[person.side], speed, dt, site);
  }

  private keep(bone: Object3D) { this.saved.push({ bone, turn: bone.quaternion.clone() }); }

  /** The nearest person within reach that the hero is not leaving behind. */
  private meet(site: BraceSite) {
    let best: Encounter | undefined, score = Infinity;
    for (const who of site.people()) {
      v.copy(who.feet).sub(centre);
      if (Math.abs(v.y + this.height) > .7) continue;
      const near = Math.hypot(v.x, v.z), fore = (v.x * to.x + v.z * to.z) / Math.max(near, 1e-3);
      const held = this.focus?.who === who ? this.focus.side : undefined;
      if (near > PERSON_FAR || fore <= 0) continue;
      const blocking = near < .7 && who.blocking?.();
      if (blocking) this.blockers.push(who);
      else if (fore < (held ? .03 : .1)) continue;
      const beside = v.x * l.x + v.z * l.z;
      // Two neighbours walking abreast must not trade the side every frame.
      const priority = near - (held ? .12 : 0) - (blocking ? 1 : 0);
      if (priority >= score) continue;
      score = priority;
      // Straight ahead the left side goes: the right hand may hold something.
      const side = held && Math.abs(beside) < .3 ? held : beside > -.12 ? "left" : "right";
      best = { who, side, close: 1 - MathUtils.smoothstep(near, .7, PERSON_FAR) };
    }
    return best;
  }

  /** Out of the way: along the walk for one straight ahead, more to the side for one who is beside it. */
  private away({ who, side }: Encounter, out: Vector3) {
    out.copy(who.feet).sub(centre).setY(0).normalize();
    return out.addScaledVector(l, side === "left" ? .7 : -.7).normalize();
  }

  private blocked(site: BraceSite) {
    const distance = v.subVectors(body.at, shoulder).length();
    return distance > .001 && site.wall(shoulder, v.normalize(), distance, probe);
  }

  /** How far beside the line along `way` they stand, positive to the left of it. */
  private across(who: Bystander, way: Vector3) { return (who.feet.x - centre.x) * way.z - (who.feet.z - centre.z) * way.x; }

  /** On a walk: near enough to raise the elbow, on the way, and no wall between. */
  private inTheWay({ who, side, close }: Encounter, speed: number, site: BraceSite) {
    const raised = this.palms[side].person === who;
    if (Math.abs(this.across(who, to)) > (raised ? PAST : IN_THE_WAY) || close < (raised ? .25 : .5)) return false;
    // No new gesture for someone who is already passed halfway through it.
    if (!raised && v.subVectors(who.feet, centre).dot(to) < speed * RAISE / 2) return false;
    shoulder.copy(centre).addScaledVector(l, side === "left" ? this.breadth : -this.breadth);
    who.chest(body.at);
    return !this.blocked(site);
  }

  /** At a standstill the solver still reports both sides of a squeeze. Keep
   * one leading shoulder in the animation, but open the path on both sides. */
  private clearPath(bones: Bones, running: boolean, speed: number, dt: number, site: BraceSite) {
    for (const who of this.blockers) {
      const lateral = this.across(who, to);
      const sign = lateral < 0 ? -1 : 1;
      const arm = sign > 0 ? bones.left : bones.right;
      arm.arm.getWorldPosition(shoulder).lerp(arm.fore.getWorldPosition(elbow), .3);
      who.chest(w);
      if (!who.touch(shoulder, w, body) || this.blocked(site)) continue;
      // Step diagonally between rows. A glancing collision needs much less
      // travel than one directly on the centre line.
      const step = Math.max(.26, .78 - Math.abs(lateral));
      out.set(sign * to.z, 0, -sign * to.x).addScaledVector(to, .8).normalize();
      // Along the edge of a stall the available step is parallel to its wall.
      if (site.wall(w, out, step + .3, probe) && Math.abs(probe.normal.y) < .35) {
        out.projectOnPlane(probe.normal).setY(0).normalize();
      }
      who.press(body.at, out, Math.max(running ? 3.2 : 1.8, speed), dt, step);
    }
  }

  private press(person: Encounter, arm: Bones["left"], speed: number, dt: number, site: BraceSite) {
    const { who } = person;
    // The sleeve just below the posed shoulder, even when leaning or sprinting, and the elbow.
    for (const along of [1, .3]) {
      arm.arm.getWorldPosition(shoulder).lerp(arm.fore.getWorldPosition(elbow), along);
      who.chest(w).y = shoulder.y;
      if (!who.touch(shoulder, w, body) || shoulder.distanceTo(body.at) > (along === 1 ? ELBOW : SLEEVE) + CONTACT || this.blocked(site)) continue;
      // The controller can already have stopped at the other body's core.
      who.press(body.at, this.away(person, out), Math.max(1.2, speed), dt);
      return;
    }
  }

  private reachAhead(palm: Palm, sign: number, site: BraceSite) {
    if (palm.held && palm.normal.dot(f) < -.7 && w.subVectors(palm.at, centre).dot(f) < FAR && Math.abs(w.dot(l) - sign * .2) < .25) return true;
    w.copy(centre).addScaledVector(l, sign * .2);
    w.y -= .1;
    if (!site.wall(w, f, FAR + .1, probe)) return false;
    palm.hold(w.copy(probe.at).addScaledVector(probe.normal, palm.fist ? FIST : PALM), probe.normal);
    return true;
  }

  private reachBeside(palm: Palm, sign: number, free: boolean, speed: number, site: BraceSite) {
    const off = palm.fist ? FIST : PALM;
    const none = { hold: false, close: 0 };
    w.copy(centre);
    w.y -= .09;
    n.copy(l).multiplyScalar(sign);
    if (!site.wall(w, n, FAR, probe) || Math.abs(probe.normal.y) > .35) return none;
    n.copy(probe.normal).setY(0).normalize();
    const gap = v.subVectors(w, probe.at).dot(n);
    if (gap > (palm.held ? FAR : NEAR) || -n.dot(l) * sign < .5) return none;
    // As far along the wall as the arm reaches.
    const across = Math.max(0, gap - this.breadth - off);
    const reachable = Math.sqrt(Math.max(.01, (.90 * this.arm) ** 2 - .04 - across ** 2));
    // With little room beside the shoulder, keep the wrist out in front.
    const tight = 1 - MathUtils.smoothstep(across, .10, .26);
    const close = 1 - MathUtils.smoothstep(gap, .34, .5);
    if (!free) return { hold: false, close };
    // Behind the travel, whichever way the body faces.
    v.copy(go).projectOnPlane(n);
    const along = v.length() > .3;
    if (along) v.normalize(); else v.copy(f).projectOnPlane(n).normalize();
    const forward = v.dot(f) > -.3;
    if (palm.held && palm.time > SWING) {
      const passed = out.subVectors(centre, palm.at).dot(v);
      const leave = forward ? BEHIND - .24 * tight : .1 + .22 * tight;
      if (passed < leave && -passed < reachable + .06 + speed * .12 && Math.abs(out.subVectors(palm.at, probe.at).dot(n) - off) < .12) return { hold: true, close };
    } else if (palm.held) return { hold: true, close };
    // A backward step has the hand pass the hip: start it nearer to the body.
    const lead = forward ? Math.min(AHEAD, reachable) : -.02 - .13 * tight;
    for (const reach of [lead, lead * .4]) {
      // The body walks on while the hand is in the air.
      out.copy(w).addScaledVector(v, reach + speed * (palm.held ? SWING : RAISE / 2));
      if (site.wall(out, goal.copy(n).negate(), FAR + .1, probe) && probe.normal.dot(n) > .7) {
        palm.hold(out.copy(probe.at).addScaledVector(probe.normal, off), probe.normal);
        return { hold: true, close };
      }
    }
    return { hold: false, close };
  }

  private poseArm(bones: Bones["left"], palm: Palm, sign: number, dt: number) {
    if (palm.weight <= .001) return;
    const { joints, fingers } = bones;
    for (const bone of joints) this.keep(bone);
    const share = MathUtils.smootherstep(palm.weight, 0, 1);
    // Solve the whole reach first. Blend from the last pose in joint space,
    // so reaching a wall and letting go share the same continuous motion.
    if (!palm.lastWeight) palm.remember(joints);
    if (palm.held) this.lay(bones, palm, sign);
    palm.follow(joints, palm.blendStep(dt));
    // An open hand on the wall: Mixamo fingers are straight at rest.
    if (!palm.fist && !palm.person) for (const finger of fingers) {
      this.keep(finger);
      finger.quaternion.slerp(turn.identity(), .8 * share);
    }
    bones.hand.updateWorldMatrix(false, true);
  }

  private lay({ arm, fore: forearm, hand: palmBone }: Bones["left"], palm: Palm, sign: number) {
    if (palm.person) {
      // The fist in front of the breastbone, the elbow out towards them.
      goal.copy(centre).addScaledVector(f, .27).addScaledVector(l, sign * .06);
      goal.y -= .17;
      n.copy(f);
    } else palm.now(goal, n);
    arm.getWorldPosition(shoulder);
    forearm.getWorldPosition(elbow);
    palmBone.getWorldPosition(wrist);
    const upper = shoulder.distanceTo(elbow), lower = elbow.distanceTo(wrist);
    if (!palm.person) {
      goal.sub(shoulder);
      // A late frame or a change of direction can carry the shoulder over
      // the swinging wrist. Guide it forward along the wall, away from the pole.
      if (palm.time < SWING && Math.abs(n.dot(l)) > .5) {
        v.copy(f).projectOnPlane(n).normalize();
        const tight = 1 - MathUtils.smoothstep(Math.abs(goal.dot(n)), .06, .2);
        goal.addScaledVector(v, tight * Math.max(0, .1 - goal.dot(v)));
      }
      // A straight arm loses its bend plane, too.
      goal.clampLength(0, .96 * (upper + lower)).add(shoulder);
    }
    // Palm to the surface, fingers up and forward. A fist turns its back to it.
    // The raised forearm runs across the chest with the palm to the body.
    if (palm.person) v.copy(l).multiplyScalar(-sign).addScaledVector(UP, .12);
    else v.copy(UP).multiplyScalar(palm.fist ? .5 : 1).addScaledVector(f, 1.1).projectOnPlane(n);
    v.normalize();
    w.copy(n);
    if (palm.person || !palm.fist) w.negate();
    hand.setFromRotationMatrix(basis.makeBasis(out.crossVectors(v, w), v, w));
    if (palm.person) out.copy(l).multiplyScalar(sign).addScaledVector(f, .55).addScaledVector(UP, .1);
    else out.copy(l).multiplyScalar(sign * .12).addScaledVector(UP, -1).addScaledVector(f, -.3);
    placeElbow(arm, forearm, palmBone, upper, lower, goal, out, .8);
    forearm.getWorldPosition(elbow);
    v.subVectors(goal, elbow).normalize();
    w.copy(UP).applyQuaternion(hand);
    const fold = w.angleTo(v);
    if (fold > WRIST) {
      hand.premultiply(turn.setFromAxisAngle(out.crossVectors(w, v).normalize(), fold - WRIST));
      w.copy(UP).applyQuaternion(hand);
    }
    // The upper arm rolls so that the elbow bends the way an elbow does: across its own X.
    arm.getWorldQuaternion(q);
    w.copy(UP).applyQuaternion(q);
    const bend = w.angleTo(v);
    if (bend > .1) {
      out.copy(v).projectOnPlane(w).normalize();
      axis.set(-sign, 0, 0).applyQuaternion(q).projectOnPlane(w).normalize();
      const roll = Math.atan2(cross.crossVectors(axis, out).dot(w), axis.dot(out));
      rotateBoneWorld(arm, turn.setFromAxisAngle(w, roll * MathUtils.smoothstep(bend, .1, .5)));
      arm.getWorldQuaternion(q);
    }
    // What is left of the roll of the hand is shared by the forearm and the wrist.
    fore.setFromUnitVectors(w, v).multiply(q);
    swing.copy(fore).invert().multiply(hand);
    const roll = 2 * Math.atan2(swing.y, swing.w), left = Math.atan2(Math.sin(roll), Math.cos(roll));
    fore.multiply(turn.setFromAxisAngle(UP, left * .6));
    setBoneWorldQuaternion(forearm, fore);
    setBoneWorldQuaternion(palmBone, hand);
  }
}
