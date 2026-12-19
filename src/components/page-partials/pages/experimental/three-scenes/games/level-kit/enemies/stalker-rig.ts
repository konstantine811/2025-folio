import { AnimationClip, AnimationMixer, LoopOnce, Sphere, Vector3, type AnimationAction, type Object3D, type SkinnedMesh } from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import type { PlayerSight } from "./level-combat";
import { StalkerContact } from "./stalker-contact";
import { stalkerSprint } from "./stalker-sprint";
import type { StalkerMotion } from "./stalker-brain";
import { STALKER_SCALE } from "./stalker-motion";
import { TERRAIN_SHADOW_MASK } from "../landscape/shadow-layers";

export const STALKER_URL = "/3d-models/obrii/sand-stalker.glb";

/** Clone joints only. Geometry, textures and animation tracks stay shared. */
export function stalkerRig(source: Object3D, clips: AnimationClip[]) {
  const model = clone(source);
  model.scale.setScalar(STALKER_SCALE);
  const idle = AnimationClip.findByName(clips, "Stalker_Idle");
  if (!idle) throw new Error("Missing Sand Stalker neutral pose");
  const sprint = stalkerSprint(model, idle);
  const mesh = model.getObjectByProperty("isSkinnedMesh", true) as SkinnedMesh;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.layers.mask |= TERRAIN_SHADOW_MASK;
  // Include the highest point of Bound in the local culling volume.
  mesh.boundingSphere = new Sphere(new Vector3(0, 0.78, 0), 1.05);
  const mixer = new AnimationMixer(model);
  const claws = new StalkerContact(model);
  const feet = ["Left","Right"].map(side => ({
    ankle: model.getObjectByName("mixamorig" + side + "Foot")!,
    toe: model.getObjectByName("mixamorig" + side + "ToeBase")!,
  }));
  let action: AnimationAction | undefined;
  function pose(motion: StalkerMotion, time: number, delta: number, upper?: PlayerSight["upperBody"]) {
    // A paused mixer can skip unchanged tracks. Never feed the previous
    // IK adjustment back into the next sample or the cross-fade.
    claws.restore();
    const name = "Stalker_" + motion;
    if (action?.getClip().name !== name) {
      const clip = motion === "Sprint" ? sprint : AnimationClip.findByName(clips, name);
      if (!clip) throw new Error("Missing Sand Stalker clip " + name);
      const next = mixer.clipAction(clip);
      next.reset().setLoop(LoopOnce, 1).play();
      // The hunting clock owns the pose, including the exact impact frame.
      next.paused = true;
      if (action) {
        const transition = motion === "Idle" || motion === "SandWalk" ? 0.13
          : motion === "Sprint" || action.getClip() === sprint ? 0.11 : 0.075;
        next.crossFadeFrom(action, transition, false);
      }
      action = next;
    }
    action.time = time;
    mixer.update(delta);
    if (upper && (motion === "Claw" || motion === "Pounce")) return claws.fit(motion, time * 30, upper);
    return null;
  }
  pose("Idle", 0, 0);
  return { model, pose, feet, dispose: () => mesh.skeleton.dispose() };
}
