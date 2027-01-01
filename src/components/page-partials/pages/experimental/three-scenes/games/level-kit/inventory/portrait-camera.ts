import type { RefObject } from "react";
import { MathUtils, PerspectiveCamera, Vector3, type Camera, type Group } from "three";
import { stance } from "../../../character-controller/stance/stance";

/** The hero as the inventory shows them: turned by hand, and how much of the way to the camera is free. */
export const portrait = { spin: 0, free: Infinity };
/** Metres of the picture above the soles, and around the hero. */
const MIDDLE = .92, HALF = 1.16;
const facing = new Vector3(), side = new Vector3(), at = new Vector3(), eye = new Vector3(), up = new Vector3(0, 1, 0);

/** Share of the view the hero stands to the left of its middle: the pack is on the right. */
const aside = (camera: PerspectiveCamera) => camera.aspect > 1.15 ? .3 : 0;

export function portraitPose(model: Group, camera: PerspectiveCamera) {
  model.getWorldPosition(at);
  // At ground level a front view hides the whole outfit behind the hood or cover.
  const pitch = .68 * stance.lying;
  model.getWorldDirection(facing).setY(0).normalize().applyAxisAngle(up, portrait.spin + .22 + 1.05 * stance.lying);
  side.set(facing.z, 0, -facing.x);
  facing.multiplyScalar(Math.cos(pitch)).setY(Math.sin(pitch));
  at.y += MIDDLE - .61 * stance.drop;
  const tall = Math.tan(MathUtils.degToRad(camera.fov) / 2);
  // Narrow screens show the hero in the upper half, above the pack.
  const far = HALF / tall * (camera.aspect > 1.15 ? 1 : 2.15);
  eye.copy(at).y += 1.2 - MIDDLE;
  return { far, tall, eye, facing };
}

/** Full height in front of the camera. Runs in place of the follow camera while the inventory is open. */
export const portraitCamera = (model: RefObject<Group | null>) => (camera: Camera, target: Vector3) => {
  if (!model.current || !(camera instanceof PerspectiveCamera)) return;
  const { far, tall } = portraitPose(model.current, camera), way = MathUtils.clamp(portrait.free - .25, 1.1, far);
  target.copy(at).addScaledVector(side, aside(camera) * way * tall * camera.aspect);
  if (camera.aspect <= 1.15) target.y -= .62;
  camera.position.copy(target).addScaledVector(facing, way);
  camera.position.y += .12;
};
