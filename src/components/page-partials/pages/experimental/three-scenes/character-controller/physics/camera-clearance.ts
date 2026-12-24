import type { RapierContext } from "@react-three/rapier";
import { MathUtils, Quaternion, Vector3 } from "three";

/** Resolve the requested third-person orbit against solid scenery before rendering.
 * Leave the mouse / wheel orbit alone so it returns when the obstruction clears. */
export function cameraClearance({ world, rapier }: Pick<RapierContext,"world" | "rapier">, groups: number) {
  // Cover the camera's near plane even when looking diagonally past a jamb.
  const probe = new rapier.Ball(.2), rotation = new Quaternion();
  const arm = new Vector3(), offset = new Vector3(), shoulder = new Vector3(), up = new Vector3(0,1,0);
  let reach = Infinity;

  function clear(origin: Vector3, direction: Vector3, length: number) {
    if (length < .0001) return 0;
    const hit = world.castShape(origin, rotation, direction, probe, 0, length, false,
      rapier.QueryFilterFlags.EXCLUDE_SENSORS, groups);
    return hit ? Math.max(0, hit.time_of_impact - .025) : length;
  }

  return (anchor: Vector3, target: Vector3, eye: Vector3, dt: number) => {
    arm.subVectors(eye,target);
    // A rifle shifts both the eye and the crosshair to the right. Keep the
    // shoulder on the pilot's side of the wall before sweeping backwards.
    offset.subVectors(target,anchor);
    const shift = offset.length();
    const side = clear(anchor,offset.normalize(),shift);
    target.copy(anchor).addScaledVector(offset,side);

    const desired = arm.length();
    const limit = Math.max(.005,clear(target,arm.normalize(),desired));
    // Stop at contact on this frame. Ease back out into the requested zoom.
    reach = limit <= reach ? limit : reach + (limit-reach)*(1-Math.exp(-8*dt));
    eye.copy(target).addScaledVector(arm,reach);

    // With our back to a wall, look over the helmet. Shift both endpoints
    // equally to preserve aim, checking for a ceiling or adjacent corner.
    const close = 1 - MathUtils.smoothstep(reach,.25,1.7);
    if (close > 0) {
      // Keep the vertical escape even when the right shoulder is against a wall.
      const raise = Math.min(clear(eye,up,.52*close), clear(target,up,.52*close));
      eye.y += raise;
      target.y += raise;
      shoulder.set(arm.z,0,-arm.x).normalize();
      const length = Math.max(0,.35-side*shoulder.dot(offset))*close;
      const available = Math.min(clear(eye,shoulder,length), clear(target,shoulder,length));
      eye.addScaledVector(shoulder,available);
      target.addScaledVector(shoulder,available);
    }
  };
}
