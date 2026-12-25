import { AnimationClip, Object3D, Quaternion, Vector3 } from "three";

function boneKey(name: string) {
  return name.replace(/^mixamorig[:_]?/i, "").toLowerCase();
}

// Preserve the asset's own axis conversion (e.g. a Z-up Armature), but never
// bake the controller's current heading into a clip loaded during play.
function parentRotation(bone: Object3D, asset: Object3D) {
  const rotation = new Quaternion();
  for (let node = bone.parent; node && node !== asset.parent; node = node.parent) {
    rotation.premultiply(node.quaternion);
  }
  return rotation.normalize();
}

type MixamoAnimationSource = Object3D & { animations: AnimationClip[] };

export type AdaptMixamoClipOptions = {
  /** Loaded FBX containing a compatible Mixamo skeleton and animation. */
  source: MixamoAnimationSource;
  /** Loaded character GLB in its original bind pose (before playback). */
  target: Object3D;
  /** Output action name, e.g. "walk", "run", "jump" or "falling". */
  name: string;
  /** Required when the source contains multiple animations. */
  clipName?: string;
  /** Source bone units → target bone units; default 1 for Blender/Mixamo exports. */
  translationScale?: number;
  /** Retain travel relative to the first frame, e.g. while falling to the floor. */
  keepTravel?: boolean;
  /**
   * Drop tracks for bones the target lacks (e.g. a 5-finger clip on a rig with
   * only thumb + index) instead of throwing.
   */
  skipMissingBones?: boolean;
};

/**
 * Adapt a compatible Mixamo FBX clip for a character GLB without mutating
 * cached clips. Correct the pelvis' parent orientation, retain its vertical
 * motion and remove horizontal root motion so physics owns world movement.
 * This does not retarget arbitrary rigs or compensate for different bone axes.
 *
 * useMemo(() => adaptMixamoClip({ source: walkFBX, target: model.scene, name: "walk" }), [walkFBX, model.scene])
 */
export function adaptMixamoClip({ source, target, name, clipName, translationScale = 1, keepTravel = false, skipMissingBones = false }: AdaptMixamoClipOptions): AnimationClip {
  const clip = clipName
    ? source.animations.find(animation => animation.name === clipName)
    : source.animations.length === 1 ? source.animations[0] : undefined;
  if (!clip) {
    throw new Error(`Mixamo: select an existing animation for "${name}" (available: ${source.animations.map(animation => animation.name).join(", ") || "none"})`);
  }

  const targetBones = new Map<string, Object3D>();
  target.traverse(node => targetBones.set(boneKey(node.name), node));
  let sourceHips: Object3D | undefined;
  source.traverse(node => { if (boneKey(node.name) === "hips") sourceHips = node; });
  const targetHips = targetBones.get("hips");
  if (!sourceHips || !targetHips) throw new Error(`Mixamo: "${name}" requires Hips on both skeletons`);

  const sourceHipsHeight = sourceHips.position.y;
  const targetParent = parentRotation(targetHips, target);
  const sourceParent = parentRotation(sourceHips, source);
  const correction = targetParent.invert().multiply(sourceParent);
  const result = clip.clone();
  result.name = name;
  const displacement = new Vector3();
  const rotation = new Quaternion();

  result.tracks = result.tracks.filter(track => {
    const dot = track.name.lastIndexOf(".");
    const key = boneKey(track.name.slice(0, dot));
    const property = track.name.slice(dot + 1);
    // Keep bind-pose translations and scales on all other bones.
    if (property !== "quaternion" && !(key === "hips" && property === "position")) return false;
    const targetBone = targetBones.get(key);
    if (!targetBone && skipMissingBones) return false;
    if (!targetBone) throw new Error(`Mixamo: missing target bone "${key}" for "${name}"`);
    track.name = `${targetBone.name}.${property}`;
    if (key === "hips" && property === "position") {
      const x = track.values[0], z = track.values[2];
      for (let i = 0; i < track.values.length; i += 3) {
        displacement.set(keepTravel ? track.values[i] - x : 0, track.values[i + 1] - sourceHipsHeight,
          keepTravel ? track.values[i + 2] - z : 0).multiplyScalar(translationScale)
          .applyQuaternion(correction).add(targetHips.position).toArray(track.values, i);
      }
    } else if (key === "hips" && property === "quaternion") {
      for (let i = 0; i < track.values.length; i += 4) {
        rotation.fromArray(track.values, i).premultiply(correction).toArray(track.values, i);
      }
    }
    return true;
  });
  return result;
}

/**
 * Raise both upper arms sideways by `angle` (rad) in an adapted clip — e.g. a
 * pack whose idle hangs the arms closer to the body than this character's
 * proportions allow (hands brushing the thighs). Rotates each Arm bone around
 * the character's forward axis, using the shoulder's rest orientation.
 */
export function spreadArms(clip: AnimationClip, target: Object3D, angle: number) {
  const bones = new Map<string, Object3D>();
  target.traverse((node) => bones.set(boneKey(node.name), node));
  target.updateMatrixWorld(true);
  const rootInv = target.getWorldQuaternion(new Quaternion()).invert();
  const forward = new Vector3(0, 0, 1);

  for (const [side, sign] of [["left", 1], ["right", -1]] as const) {
    const arm = bones.get(`${side}arm`);
    const track = arm && clip.tracks.find((t) => t.name === `${arm.name}.quaternion`);
    if (!arm?.parent || !track) continue;
    // parent (shoulder) in character space: P⁻¹ · R(forward, ±angle) · P · q
    const parent = rootInv.clone().multiply(arm.parent.getWorldQuaternion(new Quaternion()));
    const parentInv = parent.clone().invert();
    const spread = new Quaternion().setFromAxisAngle(forward, sign * angle);
    const local = parentInv.multiply(spread).multiply(parent);
    const q = new Quaternion();
    for (let i = 0; i < track.values.length; i += 4) {
      q.fromArray(track.values, i).premultiply(local).toArray(track.values, i);
    }
  }
}
