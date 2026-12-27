import { AnimationClip, AnimationMixer, LoopOnce, Sphere, Vector3, type AnimationAction, type Object3D, type SkinnedMesh } from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import type { PlayerSight } from "./level-combat";
import { StalkerContact } from "./stalker-contact";
import { stalkerSprint } from "./stalker-sprint";
import type { StalkerMotion } from "./stalker-brain";
import { STALKER_SCALE } from "./stalker-motion";
import { takeBuild, zombieClip } from "./zombie-takes";
import { TERRAIN_SHADOW_MASK } from "../landscape/shadow-layers";

export const STALKER_URL = "/3d-models/obrii/sand-stalker.glb";

/** Recorded motions that replace the ones drawn for this model, shared by all its clones. */
const recorded = new WeakMap<Object3D, Map<string, AnimationClip>>();
function recordings(source: Object3D, model: Object3D) {
  let takes = recorded.get(source);
  if (!takes) {
    const build = takeBuild(model);
    takes = new Map([
      zombieClip(model, "idle", "Stalker_Idle", build),
      zombieClip(model, "walk", "Stalker_SandWalk", build, "gait"),
      zombieClip(model, "attack", "Stalker_Claw", build),
      zombieClip(model, "bite", "Stalker_Bite", build),
      zombieClip(model, "scream", "Stalker_Scream", build),
      zombieClip(model, "scramble", "Stalker_Climb", build, "gait"),
    ].map(clip => [clip.name, clip]));
    recorded.set(source, takes);
  }
  return takes;
}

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
  const claws = new StalkerContact(model), above = new Vector3();
  const feet = ["Left","Right"].map(side => ({
    ankle: model.getObjectByName("mixamorig" + side + "Foot")!,
    toe: model.getObjectByName("mixamorig" + side + "ToeBase")!,
  }));
  // Measure the feet in the flat-footed stance the model came with.
  const stance = mixer.clipAction(idle).play();
  mixer.update(0);
  const takes = recordings(source, model);
  stance.stop();
  let action: AnimationAction | undefined;
  function pose(motion: StalkerMotion, time: number, delta: number, upper?: PlayerSight["upperBody"]) {
    // A paused mixer can skip unchanged tracks. Never feed the previous
    // IK adjustment back into the next sample or the cross-fade.
    claws.restore();
    const name = "Stalker_" + motion;
    if (action?.getClip().name !== name) {
      const clip = motion === "Sprint" ? sprint : takes.get(name) ?? AnimationClip.findByName(clips, name);
      if (!clip) throw new Error("Missing Sand Stalker clip " + name);
      const next = mixer.clipAction(clip);
      next.reset().setLoop(LoopOnce, 1).play();
      // The hunting clock owns the pose, including the exact impact frame.
      next.paused = true;
      if (action) {
        const transition = motion === "Idle" || motion === "SandWalk" || motion === "Scream" ? 0.2
          : motion === "Climb" || action.getClip().name === "Stalker_Climb" ? 0.22 : motion === "Sprint" || action.getClip() === sprint ? 0.13 : 0.12;
        next.crossFadeFrom(action, transition, false);
      }
      action = next;
    }
    action.time = time;
    mixer.update(delta);
    // From above it reaches down for the face.
    if (upper && motion === "Climb") return above.lerpVectors(upper.chest, upper.head, 0.75);
    if (upper && (motion === "Claw" || motion === "Bite" || motion === "Pounce")) return claws.fit(motion, time * 30, upper);
    return null;
  }
  pose("Idle", 0, 0);
  return { model, pose, feet, dispose: () => mesh.skeleton.dispose() };
}
