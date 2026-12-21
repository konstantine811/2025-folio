import { MathUtils, Vector3 } from "three";
import type { FollowCameraConstraint } from "../../../character-controller/useCharacterControllerPhysics";

// The controller supplies a fresh orbit every frame. Blend from an aerial
// shot into that exact orbit so the first playable frame has no camera cut.
export function landingCamera(complete: () => void): FollowCameraConstraint {
  const eye = new Vector3(), aim = new Vector3();
  let time = 0, done = false;
  return (camera, target, delta) => {
    if (done) return;
    time += Math.min(.075, delta);
    const t = MathUtils.smootherstep(time,0,3.25);
    const blend = MathUtils.smootherstep(t,.32,1);
    eye.set(8*(1-t), 13-11*t, -49+12*t);
    aim.set(0, 3.4-t, 2-25*t);
    camera.position.lerp(eye,1-blend);
    target.lerp(aim,1-blend);
    if (t === 1) {
      done = true;
      complete();
    }
  };
}
