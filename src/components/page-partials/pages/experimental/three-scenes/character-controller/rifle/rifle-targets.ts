import type { Vector3 } from "three";

/**
 * Living targets for the rifle. Their hit capsule sits in its own collision
 * group: the shot ray lists it, the world's rays (camera, feet, aim) do not.
 */
export const TARGET_GROUP = 5;

export type TargetHit = { point: Vector3; dir: Vector3 };

const targets = new Map<string, (hit: TargetHit) => void>();

/** A body takes rounds under the id in its RigidBody's `userData.target`. */
export function registerTarget(id: string, onHit: (hit: TargetHit) => void) {
  targets.set(id, onHit);
  return () => {
    if (targets.get(id) === onHit) targets.delete(id);
  };
}

export function hitTarget(id: string, hit: TargetHit) {
  targets.get(id)?.(hit);
}

export function targetOf(userData: unknown) {
  const id = (userData as { target?: unknown } | null | undefined)?.target;
  return typeof id === "string" ? id : null;
}
