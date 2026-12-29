import type { Object3D, Vector3 } from "three";
import type { BodyHit, BodySurface } from "./body-surface";
import type { BloodHit } from "./rifle-blood";
import type { Bystander } from "../character-animation/brace";

/**
 * Living targets for the rifle. Their hit capsule sits in its own collision
 * group: the shot ray lists it, the world's rays (camera, feet, aim) do not.
 */
export const TARGET_GROUP = 5;

/** How a blade lands. `side` 1 and −1 are the slash and the return, `stop` the
 * seconds both fighters freeze on contact. */
export type BladeBlow = { side: number; force: number; stop: number };
export type TargetHit = { contact?: BodyHit; saw?: boolean; blade?: BladeBlow; damage?: number; point: Vector3; dir: Vector3; normal: Vector3 };
/** The surface chooses the hit effect. Defeated targets return nothing. */
export type TargetWound = Omit<BloodHit, "dir"> | { metal: true; point: Vector3; normal: Vector3 } | void;

type Aim = {
  surface: BodySurface;
  feet: Vector3;
  alive: () => boolean;
  /** Throw it off its feet, `stop` seconds after the blow that does it. */
  kick?: (direction: Vector3, stop?: number) => void;
  canKick?: () => boolean;
  /** Not hostile: the hero moves it aside with a hand or a shoulder in passing. */
  bystander?: Omit<Bystander, "feet">;
  proneTorso?: () => { center: Object3D; ends: Object3D[] } | undefined;
};
type FirePoints = (points: Vector3[]) => "alive" | "pieces" | false;
export const FIRE_JOINTS = ["Spine2","LeftArm","RightArm","Head","LeftHand","RightHand","Hips","Spine"];
export function fireJoints(root:Object3D):FirePoints {
  const joints=FIRE_JOINTS.map(name=>root.getObjectByName("mixamorig"+name) ?? root);
  return points=>{
    points.forEach((p,i)=>joints[i].getWorldPosition(p));
    return "alive";
  };
}
const targets = new Map<string, { onHit: (hit: TargetHit) => TargetWound; aim?: Aim; firePoints?: FirePoints; shove?: (dir:Vector3)=>boolean }>();
export const rifleTarget = (id:string) => targets.get(id);

export function livingTargets() {
  return targets.entries();
}

/** A body takes rounds under the id in its RigidBody's `userData.target`. */
export function registerTarget(id: string, onHit: (hit: TargetHit) => TargetWound, aim?: Aim, firePoints?: FirePoints, shove?: (dir:Vector3)=>boolean) {
  targets.set(id, { onHit, aim, firePoints, shove });
  return () => {
    if (targets.get(id)?.onHit === onHit) targets.delete(id);
  };
}

export function hitTarget(id: string, hit: TargetHit): TargetWound {
  return targets.get(id)?.onHit(hit);
}

export function targetOf(userData: unknown) {
  const id = (userData as { target?: unknown } | null | undefined)?.target;
  return typeof id === "string" ? id : null;
}
