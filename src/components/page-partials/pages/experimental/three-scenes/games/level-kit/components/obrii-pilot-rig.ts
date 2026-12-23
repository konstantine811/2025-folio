import type { AnimationClip, Group } from "three";
import { adaptMixamoClip } from "../../../character-controller/character-animation/adapt-mixamo-clip";
import { smoothStride } from "../../../character-controller/character-animation/smooth-stride";

/** Controller settings that fit this rig (the deck uses the same capsule). */
export const obriiPilotRig = {
  modelPath: "/3d-models/obrii/pilot.glb",
  capsuleHalfHeight: 0.6,
  capsuleRadius: 0.29,
  /** capsule centre above the soles */
  centre: 0.89,
  scale: 0.92,
  /** Ankle and toe joint above the boot sole in metres at this scale. */
  footRest: { ankle: 0.095, toe: 0.009, strideSoftness: 0.04 },
  runSpeed: 4.4,
  walkMultiplier: 0.31,
  aimWalkMultiplier: 0.44,
  // Metres per complete loop measured at foot contact, at the scale above.
  // Walk has four steps. The other locomotion clips each have two.
  travel: { Walk: 2.6, Run: 2.95 },
  rifleTravel: { walk: 1.42, aimWalk: 1.78, run: 2.65, sprint: 3.05 },
  runClip: encodeURI("/3d-models/animations-pack/Locomotion Pack/running.fbx"),
  // Apex in metres. Level Kit gravity is 3 g, so this is 0.7 s in the air:
  // enough to mount a chest-high rock ledge.
  jumpHeight: 1.8,
};

/** The deck's short jog requires almost four steps per second at field speed.
 * Use the longer stride from the same pack as the pilot's turns in Level Kit. */
export function pilotClips(model: Group, clips: AnimationClip[], run: Group) {
  const height = (rig: Group) => rig.getObjectByName("mixamorigHips")!.position.length();
  const sprint = adaptMixamoClip({
    source: run, target: model, name: "Run", skipMissingBones: true,
    translationScale: height(model) / height(run),
  });
  return clips.map(clip => {
    if (clip.name === "Run") return smoothStride(sprint);
    if (clip.name === "Walk") return smoothStride(clip.clone());
    return clip;
  });
}
