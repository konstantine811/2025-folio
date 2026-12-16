import { Euler, MathUtils, Quaternion, Vector3, type Object3D } from "three";
import { rotateBoneWorld } from "../../../character-controller/character-animation/ik-utils";
import { desk, keyDepth, keyTop, keyZ, openAt, sequence, turn } from "./console-motion";
import { ArmIK } from "./reader-arm";

const ease = MathUtils.smootherstep;
const forward = new Vector3(1, 0, 0).applyQuaternion(turn);
const curl = {
  Index: [.27, .49, .26], Middle: [.28, .52, .28],
  Ring: [.32, .54, .32], Pinky: [.35, .53, .31], Thumb: [-.06, .03, .1],
};

function typingArm(model: Object3D, side: "Left" | "Right") {
  const sign = side === "Left" ? 1 : -1;
  const bone = (name: string) => model.getObjectByName("mixamorig" + side + "Hand" + name)!;
  const fingers = Object.entries(curl).flatMap(([name, angles]) => angles.map((angle, i) => ({
    name, bone: bone(name + (i + 1)), angle,
    spread: name === "Thumb" ? sign * [.42, .08, 0][i] : i === 0 ? sign * .03 : 0,
    bend: [.18, .26, .08][i],
  })));
  return {
    arm: new ArmIK(model, side), sign, fingers,
    index: bone("Index3"), middle: bone("Middle3"),
    strokes: sequence.filter(s => s.x * sign > 0),
    pole: new Vector3(sign * .54, -1, -.42).applyQuaternion(turn),
    wrist: new Quaternion().setFromEuler(new Euler(1.65, -.13 * sign, 0, "YXZ")).premultiply(turn),
  };
}

export class TypingHands {
  private readonly arms;
  private readonly spine;
  private readonly neck;
  private readonly saved;
  private applied = false;
  private readonly rotation = new Quaternion();
  private readonly angles = new Euler();
  private readonly index = new Vector3();
  private readonly middle = new Vector3();
  private readonly target = new Vector3();

  constructor(model: Object3D) {
    this.spine = model.getObjectByName("mixamorigSpine")!;
    this.neck = model.getObjectByName("mixamorigNeck")!;
    this.arms = [typingArm(model, "Left"), typingArm(model, "Right")];
    const track = (bone: Object3D) => ({ bone, base: new Quaternion() });
    this.saved = [track(this.spine), track(this.neck),
      ...this.arms.flatMap(h => [...h.arm.chain, ...h.fingers.map(f => track(f.bone))])];
  }

  restore() {
    if (!this.applied) return;
    for (const { bone, base } of this.saved) bone.quaternion.copy(base);
    this.applied = false;
  }

  type(t: number, lift: number) {
    if (!lift) return;
    for (const { bone, base } of this.saved) base.copy(bone.quaternion);
    this.applied = true;
    rotateBoneWorld(this.spine, this.rotation.setFromAxisAngle(forward, .44 * lift));
    const glance = .14 - .37 * ease(t, openAt - .61, openAt - .01) + .018 * Math.sin(6 * t);
    rotateBoneWorld(this.neck, this.rotation.setFromAxisAngle(forward, glance * lift));
    for (const h of this.arms) {
      // Shift the wrist between strikes, keeping the active fingertip over
      // its key throughout the downstroke and the return of the key spring.
      let x = h.strokes[0].x, middle = Number(h.strokes[0].middle), press = 0;
      for (const s of h.strokes) {
        const move = ease(t - s.at, -.22, -.08);
        x = MathUtils.lerp(x, s.x, move);
        middle = MathUtils.lerp(middle, Number(s.middle), move);
        press += keyDepth(t - s.at);
      }
      for (const finger of h.fingers) {
        const hit = finger.name === "Index" ? 1 - middle : finger.name === "Middle" ? middle : 0;
        this.angles.set(finger.angle + finger.bend * press * (hit * (1 + 1.03 * middle) - .48 * middle), 0, finger.spread);
        finger.bone.quaternion.slerp(this.rotation.setFromEuler(this.angles), lift);
      }
      const tip = h.index.localToWorld(this.index.set(-h.sign * .002, .028, .004));
      tip.lerp(h.middle.localToWorld(this.middle.set(0, .022, .005)), middle);
      const clearEdge = 1 - ease(lift, .46, .99);
      const hover = .032 + .005 * Math.sin(t * 8 + h.sign) + .094 * clearEdge;
      const y = keyTop + hover * (1 - press) - .002 * press;
      this.target.set(x, y, keyZ - .31 * clearEdge).applyQuaternion(turn).add(desk);
      h.arm.place(tip, this.target, h.wrist, h.pole, Math.min(1, lift * 1.63));
    }
  }
}
