import { MathUtils, Quaternion, Vector3, type Object3D } from "three";
import { rotateBoneWorld } from "../character-animation/ik-utils";
import { RELOAD } from "../rifle/rifle-config";
import type { RifleGrip } from "../rifle/rifle-grip";

const { smoothstep, lerp } = MathUtils;
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const body = new Quaternion(), turn = new Quaternion(), step = new Quaternion(), axis = new Vector3();

/** How the weapon lies in the right hand while a lying body changes the magazine. */
export type ProneReload = {
  /** Share of the posture over the ordinary hold. */
  share: number;
  wrist: Vector3;
  barrel: Quaternion;
};
export const proneReload = (): ProneReload => ({ share: 0, wrist: new Vector3(), barrel: new Quaternion() });

/** Roll of the weapon (radians): the magazine to the left, clear of the ground, then
 * the bolt side up for the left hand. */
const MAGAZINE_ROLL = 1.05, BOLT_ROLL = -.5;

/** The body props itself on the right elbow and takes the left shoulder off the ground.
 * Runs before the hands: it moves the shoulders and says where the weapon goes. */
export function leanToReload(root: Object3D, grip: RifleGrip, head: Object3D | undefined, slope: number, lying: number, reload: number, phase: number, out: ProneReload) {
  out.share = lying * reload * smoothstep(phase, .01, .12) * (1 - smoothstep(phase, RELOAD.underGuard - .03, .93));
  if (!out.share || !grip.chest) { out.share = 0; return; }
  const { drop, pocket, lift, align, lock, bolt, boltRelease, underGuard } = RELOAD;
  /** Reaching back to the belt, pushing the magazine in, pulling the bolt. */
  const back = smoothstep(phase, drop, pocket) * (1 - smoothstep(phase, lift, align));
  const push = smoothstep(phase, align, lock) * (1 - smoothstep(phase, lock, lock + .05));
  const toBolt = smoothstep(phase, lock + .01, bolt - .01);
  const pull = smoothstep(phase, bolt, boltRelease - .02) * (1 - smoothstep(phase, boltRelease, boltRelease + .04));
  const { scale, chest, right } = grip;
  root.getWorldQuaternion(body);

  right.hand.getWorldPosition(out.wrist);
  out.wrist.add(axis.set(.05 + .02 * push, .075 + .015 * toBolt, -.05 - .025 * pull + .02 * back).multiplyScalar(scale).applyQuaternion(body));
  out.barrel.copy(body)
    .multiply(turn.setFromAxisAngle(Y, .12 * (1 - toBolt)))
    .multiply(turn.setFromAxisAngle(X, -Math.atan(slope) - .1 - .06 * push))
    .multiply(turn.setFromAxisAngle(Z, lerp(MAGAZINE_ROLL, BOLT_ROLL, toBolt) * (1 - smoothstep(phase, boltRelease + .01, underGuard + .03))));

  const about = (bone: Object3D, x: number, y: number, z: number) => {
    turn.setFromAxisAngle(axis.copy(Y).applyQuaternion(body), y * out.share)
      .multiply(step.setFromAxisAngle(axis.copy(X).applyQuaternion(body), x * out.share))
      .multiply(step.setFromAxisAngle(axis.copy(Z).applyQuaternion(body), z * out.share));
    rotateBoneWorld(bone, turn);
  };
  const roll = .24 + .1 * back - .12 * toBolt;
  about(chest, -.24 + .05 * push, .16 * back - .05 * pull, roll);
  // The eyes go down to the hands, then return to the sights.
  if (head) about(head, .3 - .12 * back, .14 + .1 * back - .1 * toBolt, -.6 * roll);
}
