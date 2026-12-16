import type { Camera } from "@react-three/fiber";
import { interactionGroups, type useRapier } from "@react-three/rapier";
import { Vector3 } from "three";
import { LOOSE_ITEM_GROUP } from "../../../character-controller/carry/carry-store";
import { cameraClearance, constrainWindowCamera } from "./glazing";

// The pilot (0) and a thrown item (4) stop at the sill. Probe the world (1) as
// a prop (2) so the camera can keep using the actual panes and angled pod bounds.
export const sillGroups = interactionGroups(1, [0, LOOSE_ITEM_GROUP]);
const cameraGroups = interactionGroups(2, [1]);
type Shot = { frame(camera: Camera, target: Vector3): void };

// Sweep the whole near plane from the focus to the requested view, even
// if a single mouse event has carried the eye completely through a wall.
export function createDeckCamera({ rapier, world }: Pick<ReturnType<typeof useRapier>, "rapier" | "world">) {
  const direction = new Vector3();
  const pivot = new Vector3();
  const probe = new rapier.Ball(0);
  const rotation = { x: 0, y: 0, z: 0, w: 1 };
  const flags = rapier.QueryFilterFlags.ONLY_FIXED | rapier.QueryFilterFlags.EXCLUDE_SENSORS;

  const lastPivot = new Vector3();
  const lastDirection = new Vector3();
  const aheadPivot = new Vector3();
  const aheadDirection = new Vector3();
  const eye = new Vector3();
  let shown = 0, lastZoom = 0, velocity = 0;

  function clearance(camera: Camera, origin: Vector3, axis: Vector3, zoom: number, radius: number, axial: boolean) {
    eye.copy(origin).addScaledVector(axis, zoom);
    constrainWindowCamera(camera, origin, radius, eye);
    const distance = Math.min(zoom, eye.distanceTo(origin));
    const offset = axial ? camera.near : 0;
    if (distance <= offset) return distance;
    // An off-axis shot needs the extra depth from the eye to the near plane.
    probe.radius = axial ? radius : Math.hypot(radius, camera.near);
    const hit = world.castShape(origin, rotation, axis, probe, 0, distance - offset, false, flags, cameraGroups);
    return hit ? Math.min(distance, hit.time_of_impact + offset) : distance;
  }

  return (camera: Camera, target: Vector3, dt: number, shot?: Shot) => {
    // Scripted shots have their own timing and may aim away from the pilot.
    pivot.copy(target);
    shot?.frame(camera, target);
    const { position, near } = camera;
    const zoom = direction.subVectors(position, pivot).length();
    if (zoom <= near) {
      lastZoom = 0;
      return;
    }
    direction.divideScalar(zoom);
    const radius = cameraClearance(camera);
    const limit = clearance(camera, pivot, direction, zoom, radius, pivot.equals(target));
    const travel = pivot.distanceTo(lastPivot);
    const turn = direction.distanceTo(lastDirection);
    const cut = !lastZoom || !!shot || travel > 1 || dt <= 0 || dt > .25;
    let goal = limit;

    // Look briefly ahead during continuous motion. Start retracting before
    // the sight line sweeps across a jamb, without slowing the mouse orbit.
    if (!cut && turn < .3 && (travel > .0001 || turn > .0001)) {
      const lead = Math.min(.09 / dt, .38 / travel, .26 / turn);
      aheadPivot.lerpVectors(pivot, lastPivot, -lead);
      aheadDirection.lerpVectors(direction, lastDirection, -lead).normalize();
      goal = Math.min(limit, clearance(camera, aheadPivot, aheadDirection, zoom, radius, true));
    }

    if (cut || (shown >= lastZoom - .001 && goal >= zoom - .001)) {
      // A free orbit and manual zoom need no collision easing.
      shown = limit;
      velocity = 0;
    } else {
      // Exact critically damped spring on distance only. Ease out a little
      // slower, but never ease through the current frame's safe boundary.
      const error = shown - goal;
      const rate = error > 0 ? 42 : 23;
      const decay = Math.exp(-rate * dt);
      if (velocity * error > 0) velocity = 0;
      const step = (velocity + rate * error) * dt;
      shown = goal + (error + step) * decay;
      velocity = (velocity - rate * step) * decay;
      if ((shown - goal) * error <= 0 || Math.abs(shown - goal) < .001) {
        shown = goal;
        velocity = 0;
      } else if (shown > limit) {
        shown = limit;
        velocity = 0;
      }
    }
    if (shown < zoom - 1e-8) position.copy(pivot).addScaledVector(direction, shown);
    lastPivot.copy(pivot);
    lastDirection.copy(direction);
    lastZoom = shot ? 0 : zoom;
  };
}
