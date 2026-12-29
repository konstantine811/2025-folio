import { MathUtils, Matrix4, Quaternion, Vector3, type Object3D } from "three";
import { placeElbow, rotateBoneWorld, setBoneWorldQuaternion } from "./ik-utils";

/** A surface in the way of a ray: the point and its outward normal. */
export type Touch = { at: Vector3; normal: Vector3 };
/** Someone the hero may push aside. */
export type Bystander = {
  feet: Vector3;
  /** Where the chest is, in `out`. */
  chest: (out: Vector3) => Vector3;
  /** The surface of the body on the way from a point towards another one. */
  touch: (from: Vector3, towards: Vector3, out: Touch) => boolean;
  /** Lean on the spot that was touched last, at this speed in m/s. */
  press: (point: Vector3, dir: Vector3, speed: number, dt: number) => void;
};
export type BraceSite = {
  wall: (from: Vector3, dir: Vector3, reach: number, out: Touch) => boolean;
  people: () => Iterable<Bystander>;
};
type Grip = "palm" | "fist" | false;
export type BraceInput = {
  /** Horizontal speed of the body, m/s. */
  velocity: { x: number; z: number };
  moving: boolean;
  running: boolean;
  /** What each hand can touch with: an open palm, or the back of a fist that holds something small. */
  free: { left: Grip; right: Grip };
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
const PERSON_FAR = 1.05;
const WRIST = 1.15;
/** Closer to the line of walking than this a person is in the way. */
const IN_THE_WAY = .5;
/** Between the middles of two bodies whose shoulders meet. */
const SHOULDERS = .6;

const UP = new Vector3(0, 1, 0);
const f = new Vector3(), l = new Vector3(), v = new Vector3(), w = new Vector3(), n = new Vector3(), go = new Vector3();
const shoulder = new Vector3(), elbow = new Vector3(), wrist = new Vector3(), goal = new Vector3(), out = new Vector3(), centre = new Vector3(), axis = new Vector3(), cross = new Vector3();
const q = new Quaternion(), hand = new Quaternion(), fore = new Quaternion(), turn = new Quaternion(), swing = new Quaternion();
const basis = new Matrix4();
const probe: Touch = { at: new Vector3(), normal: new Vector3() };
const FINGERS = /Hand(Index|Middle|Ring|Pinky)[1-3]$/;

const SIDES = ["left", "right"] as const;
type Side = typeof SIDES[number];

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

  hold(at: Vector3, normal: Vector3, person?: Bystander) {
    if (this.weight > .02) {
      this.now(this.from, this.fromNormal);
      this.time = 0;
    } else this.time = Infinity;
    this.at.copy(at);
    this.normal.copy(normal);
    this.person = person;
    this.held = true;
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
    return { arm, fore, hand, fingers };
  };
  const left = arm("Left"), right = arm("Right"), spine = ["Spine", "Spine1", "Spine2"].map(get);
  if (!left || !right || spine.some(b => !b)) return;
  return { left, right, spine: spine as Object3D[] };
};
type Bones = NonNullable<ReturnType<typeof bonesOf>>;

/**
 * Hands and shoulders that know what is beside the body: a palm goes to a near
 * wall and stays on its spot while the hero walks past it, both palms stop them
 * at a wall ahead, and people are moved aside with a hand or a shoulder.
 * Laid over the finished pose; `restore` takes it off again.
 */
export class Brace {
  readonly palms: Record<Side, Palm> = { left: new Palm(), right: new Palm() };
  /** Radians the chest has turned, positive to the left, and leaned to the side. */
  yaw = 0;
  lean = 0;
  private owner?: Object3D;
  private bones?: Bones;
  private readonly saved: { bone: Object3D; turn: Quaternion }[] = [];
  private height = 0;
  private arm = .5;
  private breadth = .2;

  get active() { return this.palms.left.weight > .001 || this.palms.right.weight > .001 || Math.abs(this.yaw) + Math.abs(this.lean) > .001; }

  restore() {
    for (let i = this.saved.length - 1; i >= 0; i--) this.saved[i].bone.quaternion.copy(this.saved[i].turn);
    this.saved.length = 0;
  }

  reset() {
    this.restore();
    for (const side of SIDES) Object.assign(this.palms[side], { weight: 0, held: false, time: Infinity, person: undefined });
    this.yaw = this.lean = this.height = 0;
  }

  apply(root: Object3D, dt: number, input: BraceInput, site: BraceSite) {
    if (this.owner !== root) {
      this.owner = root;
      this.bones = bonesOf(root);
      this.height = 0;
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
    const breadth = this.breadth = Math.min(.24, v.distanceTo(w) / 2);
    centre.y += this.height;

    go.set(input.velocity.x, 0, input.velocity.z);
    const speed = go.length();
    if (speed > .25) go.divideScalar(speed); else go.copy(f);
    const on = input.enabled && input.moving;

    let yaw = 0, lean = 0;
    const person = on ? this.meet(site) : undefined;
    let ahead = false;
    if (on && !input.running && !person && go.dot(f) > .8) {
      w.copy(centre);
      w.y -= .14;
      ahead = site.wall(w, f, FAR, probe) && Math.abs(probe.normal.y) < .35 && probe.normal.dot(f) < -.8
        && w.distanceTo(probe.at) < (this.palms.left.held || this.palms.right.held ? FAR : NEAR);
    }

    for (const side of SIDES) {
      const palm = this.palms[side], sign = side === "left" ? 1 : -1;
      shoulder.copy(centre).addScaledVector(l, sign * breadth);
      const free = !!input.free[side];
      if (free) palm.fist = input.free[side] === "fist";
      let hold = false;
      if (person && person.side === sign) {
        // A palm on the upper arm, or the shoulder when the hand is taken.
        if (free && !input.running) hold = this.reachPerson(palm, person, shoulder, speed, dt);
        if (person.near < SHOULDERS) this.shoulder(person, shoulder, speed, dt);
        yaw -= sign * (hold ? .16 : input.running ? .5 : .38) * person.close;
        lean += sign * (hold ? .03 : .1) * person.close;
      } else if (on && !input.running && !person) {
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
      if (!hold) {
        palm.person = undefined;
        // On its way down it goes along with the body.
        palm.at.addScaledVector(go, speed * dt);
        palm.from.addScaledVector(go, speed * dt);
      }
      palm.time += dt;
      palm.weight = MathUtils.clamp(palm.weight + dt * (hold ? 1 / .3 : -1 / .32), 0, 1);
      if (!free) palm.weight = Math.max(0, palm.weight - dt / .15);
    }
    this.yaw = MathUtils.damp(this.yaw, yaw, 9, dt);
    this.lean = MathUtils.damp(this.lean, lean, 9, dt);
    if (!this.active) return;

    for (const bone of bones.spine) {
      this.keep(bone);
      rotateBoneWorld(bone, turn.setFromAxisAngle(UP, this.yaw / 3));
      // Positive leans to the character's left.
      rotateBoneWorld(bone, turn.setFromAxisAngle(f, -this.lean / 3));
    }
    for (const side of SIDES) this.lay(bones[side], this.palms[side], side === "left" ? 1 : -1);
  }

  private keep(bone: Object3D) { this.saved.push({ bone, turn: bone.quaternion.clone() }); }

  /** The nearest person within arm's reach that the hero is not leaving behind. */
  private meet(site: BraceSite) {
    let best: { who: Bystander; side: number; near: number; close: number } | undefined;
    for (const who of site.people()) {
      v.copy(who.feet).sub(centre);
      if (Math.abs(v.y + this.height) > .7) continue;
      const near = Math.hypot(v.x, v.z), fore = (v.x * go.x + v.z * go.z) / Math.max(near, 1e-3);
      if (near > PERSON_FAR || fore < .05 || (best && best.near <= near)) continue;
      const beside = v.x * l.x + v.z * l.z, held = this.palms.left.person === who ? 1 : this.palms.right.person === who ? -1 : 0;
      // Straight ahead the left hand goes: the right one may hold something.
      const side = held && Math.abs(beside) < .3 ? held : beside > -.12 ? 1 : -1;
      best = { who, side, near, close: 1 - MathUtils.smoothstep(near, .7, PERSON_FAR) };
    }
    return best;
  }

  /** Out of the way: along the walk for one straight ahead, more to the side for one who is beside it. */
  private away({ who, side }: NonNullable<ReturnType<Brace["meet"]>>, out: Vector3) {
    out.copy(who.feet).sub(centre).setY(0).normalize();
    return out.addScaledVector(l, side * .7).normalize();
  }

  private reachPerson(palm: Palm, person: NonNullable<ReturnType<Brace["meet"]>>, shoulder: Vector3, speed: number, dt: number) {
    const { who } = person;
    // The hand goes to the near side of the chest: to the arm or the shoulder that is there.
    who.chest(w).y -= .06;
    if (!who.touch(shoulder, w, probe)) return false;
    n.copy(probe.normal).setY(probe.normal.y * .4).add(v.copy(shoulder).sub(w).setY(0).normalize()).normalize();
    w.copy(probe.at).addScaledVector(n, palm.fist ? FIST : PALM);
    if (!palm.held || palm.person !== who) palm.hold(w, n, who);
    else {
      // The body moves under the hand.
      const ease = 1 - Math.exp(-16 * dt);
      palm.at.lerp(w, ease);
      palm.normal.lerp(n, ease).normalize();
    }
    if (palm.weight < .7) return true;
    const ahead = Math.max(0, v.copy(who.feet).sub(centre).setY(0).normalize().dot(go));
    const beside = Math.abs(v.copy(who.feet).sub(centre).dot(out.set(go.z, 0, -go.x)));
    // Someone who is not in the way only feels the hand.
    who.press(probe.at, this.away(person, out), beside < IN_THE_WAY ? .3 + 1.1 * speed * ahead : .12, dt);
    return true;
  }

  /** The shoulder meets whatever part of the body is in front of it. */
  private shoulder(person: NonNullable<ReturnType<Brace["meet"]>>, shoulder: Vector3, speed: number, dt: number) {
    const { who, near } = person;
    who.chest(w).y = Math.min(w.y, shoulder.y - .04);
    if (!who.touch(shoulder, w, probe)) return;
    who.press(probe.at, this.away(person, out), speed * MathUtils.clamp((SHOULDERS - near) / .1, 0, 1), dt);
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
    const reachable = Math.sqrt(Math.max(.01, (.95 * this.arm) ** 2 - .04 - Math.max(0, gap - this.breadth - PALM) ** 2));
    const close = 1 - MathUtils.smoothstep(gap, .34, .5);
    if (!free) return { hold: false, close };
    // Behind the travel, whichever way the body faces.
    v.copy(go).projectOnPlane(n);
    const along = v.length() > .3;
    if (along) v.normalize(); else v.copy(f).projectOnPlane(n).normalize();
    if (palm.held && palm.time > SWING) {
      const passed = out.subVectors(centre, palm.at).dot(v);
      if (passed < (v.dot(f) > -.3 ? Math.min(BEHIND, reachable) : .1) && -passed < reachable + .06 + speed * .12 && Math.abs(out.subVectors(palm.at, probe.at).dot(n) - off) < .12) return { hold: true, close };
    } else if (palm.held) return { hold: true, close };
    // A backward step has the hand pass the hip: start it nearer to the body.
    const lead = v.dot(f) > -.3 ? Math.min(AHEAD, reachable) : -.02;
    for (const reach of [lead, lead * .4]) {
      // The body walks on while the hand is in the air.
      out.copy(w).addScaledVector(v, reach + speed * (palm.weight > .02 ? SWING : .15));
      if (site.wall(out, goal.copy(n).negate(), FAR + .1, probe) && probe.normal.dot(n) > .7) {
        palm.hold(out.copy(probe.at).addScaledVector(probe.normal, off), probe.normal);
        return { hold: true, close };
      }
    }
    return { hold: false, close };
  }

  private lay({ arm, fore: forearm, hand: palmBone, fingers }: Bones["left"], palm: Palm, sign: number) {
    if (palm.weight <= .001) return;
    const share = MathUtils.smootherstep(palm.weight, 0, 1);
    for (const bone of [arm, forearm, palmBone, ...fingers]) this.keep(bone);
    palm.now(goal, n);
    arm.getWorldPosition(shoulder);
    forearm.getWorldPosition(elbow);
    palmBone.getWorldPosition(wrist);
    const upper = shoulder.distanceTo(elbow), lower = elbow.distanceTo(wrist);
    // A hand that goes out swings round the body, not through it.
    goal.lerpVectors(wrist, goal, share).addScaledVector(f, .1 * Math.sin(Math.PI * share) * (palm.time > SWING ? 1 : 0));
    // Palm to the surface, fingers up and forward. A fist turns its back to it.
    v.copy(UP).multiplyScalar(palm.fist ? .5 : 1).addScaledVector(f, 1.1).projectOnPlane(n);
    v.normalize();
    w.copy(n);
    if (!palm.fist) w.negate();
    hand.setFromRotationMatrix(basis.makeBasis(out.crossVectors(v, w), v, w));
    palmBone.getWorldQuaternion(q);
    hand.copy(q.slerp(hand, share));
    out.copy(l).multiplyScalar(sign * .12).addScaledVector(UP, -1).addScaledVector(f, -.3);
    placeElbow(arm, forearm, palmBone, upper, lower, goal, out, .8 * share);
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
      rotateBoneWorld(arm, turn.setFromAxisAngle(w, roll * share * MathUtils.smoothstep(bend, .1, .5)));
      arm.getWorldQuaternion(q);
    }
    // What is left of the roll of the hand is shared by the forearm and the wrist.
    fore.setFromUnitVectors(w, v).multiply(q);
    swing.copy(fore).invert().multiply(hand);
    const roll = 2 * Math.atan2(swing.y, swing.w), left = Math.atan2(Math.sin(roll), Math.cos(roll));
    fore.multiply(turn.setFromAxisAngle(UP, left * .6));
    forearm.getWorldQuaternion(swing);
    setBoneWorldQuaternion(forearm, swing.slerp(fore, share));
    // Between the two poses the forearm still has to end at the wrist.
    w.copy(UP).applyQuaternion(swing);
    rotateBoneWorld(forearm, turn.setFromUnitVectors(w, v));
    setBoneWorldQuaternion(palmBone, hand);
    // An open hand: Mixamo fingers are straight at rest.
    if (!palm.fist) for (const finger of fingers) finger.quaternion.slerp(turn.identity(), .8 * share);
    palmBone.updateWorldMatrix(false, true);
  }
}
