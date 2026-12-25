import { MathUtils, Quaternion, Vector3, type Group, type Interpolant, type Object3D } from "three";
import { adaptMixamoClip } from "../../../character-controller/character-animation/adapt-mixamo-clip";

export const FALL_URLS = ["death from front headshot", "death from the back", "death from right"]
  .map(name => encodeURI("/3d-models/animations-pack/rifle/Pro Rifle Pack/" + name + ".fbx"));

export function fallIndex(side: number, along: number) {
  return Math.abs(side) > Math.abs(along) ? (side > 0 ? 2 : 3) : (along > 0 ? 1 : 0);
}

// Reflect the recording in its own Y-up space, before converting to the
// mannequin's Z-up armature. Both the hand tracks and the legs swap sides.
function reflected(source: Group) {
  const mirror = source.clone();
  mirror.animations = source.animations.map(original => {
    const clip = original.clone();
    for (const track of clip.tracks) {
      track.name = track.name.replace(/Left|Right/, side => side === "Left" ? "Right" : "Left");
      const v = track.values;
      if (track.name.endsWith(".quaternion")) {
        for (let i = 0; i < v.length; i += 4) { v[i+1] *= -1; v[i+2] *= -1; }
      } else if (track.name.endsWith(".position")) {
        for (let i = 0; i < v.length; i += 3) v[i] *= -1;
      }
    }
    return clip;
  });
  return mirror;
}

export function fallClips(bind: Object3D, sources: Group[]) {
  const height = (model: Object3D) => model.getObjectByName("mixamorigHips")!.position.length();
  return [...sources, reflected(sources[2])].map((source, index) => {
    const clip = adaptMixamoClip({
      name: "fall" + index, source, target: bind, skipMissingBones: true,
      translationScale: height(bind) / height(source), keepTravel: true,
    });
    // The takes have different amounts of still footage at the end.
    return { end: [2.35, 2.55, 2.25, 2.25][index], tracks: clip.tracks.map(track => ({
      name: track.name.split(".")[0], position: track.name.endsWith(".position"),
      curve: (track as unknown as { createInterpolant(): Interpolant }).createInterpolant(),
    })) };
  });
}

/** Bind one take either to the live player or to the pack's baking rig. */
export function bindFall(root: Object3D, clip: ReturnType<typeof fallClips>[number]) {
  const position = new Vector3(), rotation = new Quaternion();
  const saved = new Vector3();
  const channels = clip.tracks.flatMap(track => {
    const bone = root.getObjectByName(track.name);
    return bone ? [{ ...track, bone, original: new Quaternion() }] : [];
  });
  let applied = false;
  function restore() {
    if (!applied) return;
    for (const channel of channels) {
      if (channel.position) channel.bone.position.copy(saved);
      else channel.bone.quaternion.copy(channel.original);
    }
    applied = false;
  }
  function sample(time: number, weight = 1) {
    restore();
    const t = Math.min(clip.end, time);
    for (const channel of channels) {
      const { bone, curve } = channel;
      if (channel.position) {
        saved.copy(bone.position);
        bone.position.lerp(position.fromArray(curve.evaluate(t)), weight);
      } else {
        channel.original.copy(bone.quaternion);
        bone.quaternion.slerp(rotation.fromArray(curve.evaluate(t)).normalize(), weight);
      }
    }
    applied = true;
  }
  return { root, restore, sample };
}

/** Finish the pose after weapon IK. The controller's capsule stays at the
 * impact site, so root travel moves the pelvis without moving the camera. */
export function playerFall(clips: ReturnType<typeof fallClips>, clear?: (feet: Vector3, head: Vector3) => boolean) {
  const forward = new Vector3(), feet = new Vector3(), end = new Vector3();
  let active: ReturnType<typeof bindFall> | undefined;
  function choose(root: Object3D, dir: Vector3) {
    root.getWorldDirection(forward);
    const side = forward.z * dir.x - forward.x * dir.z, along = forward.dot(dir);
    const take = fallIndex(side, along);
    const preferred = bindFall(root, clips[take]);
    const head = root.getObjectByName("mixamorigHead");
    if (!clear || !head) return preferred;
    // Test the actual landing position once, including this rig's scale.
    // A wall behind the player can leave room for a sideways collapse.
    root.getWorldPosition(feet);
    const second = take<2 ? (side>0 ? 2 : 3) : (along>0 ? 1 : 0);
    for (const index of [take,second,second^1,take^1]) {
      const candidate = index===take ? preferred : bindFall(root,clips[index]);
      candidate.sample(clips[index].end);
      head.getWorldPosition(end);
      candidate.restore();
      if (clear(feet,end)) return candidate;
    }
    return preferred;
  }
  function apply(root: Object3D, dir: Vector3, time: number) {
    if (active?.root !== root) {
      active?.restore();
      active = choose(root,dir);
    }
    active.sample(time * 1.24, MathUtils.smoothstep(time, 0, .16));
  }
  return { restore: () => active?.restore(), apply, reset() { active?.restore(); active = undefined; } };
}
