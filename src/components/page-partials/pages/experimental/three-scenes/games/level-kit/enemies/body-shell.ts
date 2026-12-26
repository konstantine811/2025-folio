import type { RapierRigidBody } from "@react-three/rapier";
import { Quaternion, Vector3, type Object3D } from "three";

const up = new Vector3(0, 1, 0), upright = new Quaternion();
const axis = new Vector3(), v = new Vector3(), turn = new Quaternion();

/** One capsule takes the rounds and blades: upright, or along a body on the
 * ground, where it no longer blocks the player. `feet` is the body's origin. */
export function layShell(body: RapierRigidBody, low: boolean, centre: number, feet: Vector3, pelvis: Object3D, chest: Object3D) {
  const shell = body.collider(0);
  if (!shell) return;
  if (shell.isSensor() !== low) {
    shell.setSensor(low);
    if (!low) {
      shell.setRotationWrtParent(upright);
      shell.setTranslationWrtParent(axis.set(0, centre, 0));
    }
  }
  if (!low) return;
  axis.setFromMatrixPosition(chest.matrixWorld).sub(v.setFromMatrixPosition(pelvis.matrixWorld));
  axis.y += 0.0001;
  shell.setRotationWrtParent(turn.setFromUnitVectors(up, axis.normalize()));
  axis.setFromMatrixPosition(chest.matrixWorld).add(v).multiplyScalar(0.5).sub(feet);
  shell.setTranslationWrtParent(axis);
}
