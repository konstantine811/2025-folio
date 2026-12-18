import { MathUtils, Quaternion, Vector3, type Object3D } from "three";
import type { RapierRigidBody } from "@react-three/rapier";
import { rotateBoneWorld } from "../../../character-controller/character-animation/ik-utils";

/** One short, directional additive hit over the player's current pose.
 * Movement, aim input and the feet remain under the controller's control. */
export class MeleeReaction {
  private readonly axis = new Vector3();
  private readonly push = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly joints = [
    { name: "mixamorigSpine", weight: 0.6 },
    { name: "mixamorigSpine1", weight: 0.4 },
    { name: "mixamorigNeck", weight: 0.35 },
  ].map(part => ({ ...part, bone: undefined as Object3D | undefined, saved: new Quaternion() }));
  private age = Infinity;
  private angle = 0;

  start(body: RapierRigidBody, source: Vector3, heavy: boolean) {
    this.push.subVectors(body.translation(), source).setY(0).normalize();
    if (!this.push.lengthSq()) return;
    this.axis.set(this.push.z, 0, -this.push.x);
    this.age = 0;
    this.angle = MathUtils.degToRad(heavy ? 17 : 11);
    // The controller damps horizontal speed. Let Rapier handle walls and
    // slopes and give the two differently sized capsules the same delta-v.
    body.applyImpulse(this.push.multiplyScalar(body.mass() * (heavy ? 4.3 : 2.8)), true);
  }

  restore() {
    for (const joint of this.joints) {
      if (joint.bone) joint.bone.quaternion.copy(joint.saved);
      joint.bone = undefined;
    }
  }

  reset() {
    this.restore();
    this.age = Infinity;
  }

  apply(model: Object3D | null | undefined, dt: number) {
    if (this.age >= 0.42 || !model) return;
    this.age += Math.min(dt, 0.1);
    const strength = MathUtils.smoothstep(this.age, 0, 0.075) * (1 - MathUtils.smoothstep(this.age, 0.075, 0.42));
    for (const joint of this.joints) {
      const bone = model.getObjectByName(joint.name);
      if (!bone) continue;
      joint.bone = bone;
      joint.saved.copy(bone.quaternion);
      rotateBoneWorld(bone, this.rotation.setFromAxisAngle(this.axis, this.angle * strength * joint.weight));
    }
  }
}
