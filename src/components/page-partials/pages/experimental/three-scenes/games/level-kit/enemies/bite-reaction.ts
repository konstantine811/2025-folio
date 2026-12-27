import { MathUtils, Quaternion, Vector3, type Object3D } from "three";
import { rotateBoneWorld } from "../../../character-controller/character-animation/ik-utils";
import { hitStance } from "./hit-stance";

/** Seconds: the teeth close, tear for a while, then the hero wrenches free. */
const GRIP = 0.09, TEAR = 0.62, FREE = 1.05;
/** How the body gives way at full strength, in radians, and the share of every joint. */
const LEAN = 0.34, DROP = 0.3, TWIST = 0.42, SHAKE = 0.2;
const JOINTS: [string, number][] = [["Spine", 0.45], ["Spine1", 0.35], ["Spine2", 0.2], ["Neck", 0], ["Head", 0]];
const { smoothstep } = MathUtils;
const up = new Vector3(0, 1, 0), across = new Vector3(), shift = new Vector3();
const turn = new Quaternion(), step = new Quaternion();

/**
 * The hero with teeth in the neck: the bitten shoulder is dragged down, the
 * head jerks away from the jaws, the whole torso is shaken while they tear, and
 * the knees give. Layered over any pose, like `HitReaction`.
 */
export class BiteReaction {
  private readonly push = new Vector3();
  private side = 1;
  private age = Infinity;
  private stance?: ReturnType<typeof hitStance>;
  private readonly saved: { bone: Object3D; own: Quaternion }[] = [];

  get active() { return this.age < FREE; }

  /** `push`: from the enemy to the hero. `side`: which shoulder it bites, 1 left. */
  start(push: Vector3, side: number) {
    // A second pair of teeth goes on with the same struggle.
    this.age = this.active ? Math.min(this.age, GRIP) : 0;
    this.push.copy(push).setY(0).normalize();
    this.side = side < 0 ? -1 : 1;
  }

  restore() {
    this.stance?.restore();
    for (const { bone, own } of this.saved) bone.quaternion.copy(own);
    this.saved.length = 0;
  }

  reset() {
    this.restore();
    this.age = Infinity;
  }

  apply(model: Object3D, dt: number, grounded: boolean) {
    if (!this.active) return;
    this.age += Math.min(dt, 0.1);
    const { age, push, side } = this;
    const hold = smoothstep(age, 0, GRIP) * (1 - smoothstep(age, TEAR, FREE));
    // The jaws pull towards the enemy, the hero throws the weight back to break free.
    const wrench = smoothstep(age, TEAR - 0.12, TEAR + 0.1) * (1 - smoothstep(age, TEAR + 0.1, FREE));
    const tear = Math.sin((age - GRIP) * 27) * smoothstep(age, GRIP, GRIP + 0.08) * (1 - smoothstep(age, TEAR - 0.1, TEAR + 0.12));
    if (grounded && !model.userData.injured) {
      shift.copy(push).multiplyScalar(0.05 * hold + 0.09 * wrench).setY(-0.1 * hold - 0.03 * Math.abs(tear));
      if (this.stance?.model !== model) this.stance = hitStance(model);
      this.stance?.apply(shift);
    }
    across.crossVectors(up, push);
    for (const [name, share] of JOINTS) {
      const bone = model.getObjectByName("mixamorig" + name);
      if (!bone) continue;
      if (share) {
        turn.setFromAxisAngle(across, (-LEAN * hold + (LEAN + 0.3) * wrench) * share);
        turn.premultiply(step.setFromAxisAngle(push, (DROP * hold + SHAKE * 0.6 * tear) * side * share));
        turn.premultiply(step.setFromAxisAngle(up, (TWIST * hold * side + SHAKE * 1.5 * tear) * share));
      } else {
        // The head bends off to the other side and trails the shaking.
        turn.setFromAxisAngle(push, -0.26 * hold * side - 0.12 * tear);
        turn.premultiply(step.setFromAxisAngle(across, 0.2 * hold));
      }
      this.saved.push({ bone, own: bone.quaternion.clone() });
      rotateBoneWorld(bone, turn);
    }
  }
}
