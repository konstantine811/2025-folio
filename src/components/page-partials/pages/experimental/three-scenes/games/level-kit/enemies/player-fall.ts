import { MathUtils, Quaternion, Vector3, type Group, type Interpolant, type Object3D } from "three";
import { adaptMixamoClip } from "../../../character-controller/character-animation/adapt-mixamo-clip";
import { mirrorTake } from "../../../character-controller/character-animation/mirror-take";

export const FALL_URLS = ["death from front headshot", "death from the back", "death from right"]
  .map(name => encodeURI("/3d-models/animations-pack/rifle/Pro Rifle Pack/" + name + ".fbx"));

export function fallIndex(side: number, along: number) {
  return Math.abs(side) > Math.abs(along) ? (side > 0 ? 2 : 3) : (along > 0 ? 1 : 0);
}

export function fallClips(bind: Object3D, sources: Group[]) {
  const height = (model: Object3D) => model.getObjectByName("mixamorigHips")!.position.length();
  return [...sources, mirrorTake(sources[2])].map((source, index) => {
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
  function sample(time: number, weight = 1, shift?: Vector3) {
    restore();
    const t = Math.min(clip.end, time);
    for (const channel of channels) {
      const { bone, curve } = channel;
      if (channel.position) {
        saved.copy(bone.position);
        position.fromArray(curve.evaluate(t));
        if (shift) position.add(shift);
        bone.position.lerp(position, weight);
      } else {
        channel.original.copy(bone.quaternion);
        bone.quaternion.slerp(rotation.fromArray(curve.evaluate(t)).normalize(), weight);
      }
    }
    applied = true;
  }
  return { root, end: clip.end, restore, sample };
}

/** Finish the pose after weapon IK. The controller's capsule stays at the
 * impact site, so root travel moves the pelvis without moving the camera. */
export function playerFall(clips: ReturnType<typeof fallClips>, clear?: (feet: Vector3, head: Vector3) => boolean) {
  const forward = new Vector3(), feet = new Vector3(), end = new Vector3();
  const hips = new Vector3(), begin = new Vector3();
  let active: ReturnType<typeof bindFall> | undefined;
  // A lowered body joins the take where the take is as low, on its own spot.
  let from = 0;
  const shift = new Vector3(), sink = new Vector3(), turn = new Quaternion();
  function join(root: Object3D, fall: NonNullable<typeof active>, end: number) {
    from = 0;
    const pelvis = root.getObjectByName("mixamorigHips");
    if (!pelvis) return;
    const height = pelvis.getWorldPosition(hips).y;
    begin.copy(pelvis.position);
    do {
      from = Math.min(end, from + .05);
      fall.sample(from);
      shift.subVectors(begin, pelvis.position);
      pelvis.getWorldPosition(hips);
    } while (from < end && hips.y > height);
    fall.restore();
    // The height passes to the take, which knows how the body rests on the floor.
    sink.set(0,1,0).applyQuaternion(pelvis.parent!.getWorldQuaternion(turn).invert());
    sink.multiplyScalar(shift.dot(sink));
    shift.sub(sink);
  }
  function choose(root: Object3D, dir: Vector3, lying: boolean) {
    if (lying) return bindFall(root, clips[1]);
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
  /** `low`: 0 standing, 1 on a knee, 2 lying face down. */
  function apply(root: Object3D, dir: Vector3, time: number, low = 0) {
    if (active?.root !== root) {
      active?.restore();
      active = choose(root,dir,low > 1);
      from = 0;
      shift.set(0,0,0);
      sink.set(0,0,0);
      if (low > .5) join(root,active,active.end);
    }
    end.copy(shift).addScaledVector(sink, 1 - MathUtils.smoothstep(time, .1, .5));
    active.sample(from + time * 1.24, MathUtils.smoothstep(time, 0, from ? .45 : .16), end);
    if (!from) return;
    // Between two bent poses a foot swings through the floor: raise the body over it.
    const pelvis = root.getObjectByName("mixamorigHips");
    if (!pelvis) return;
    root.updateWorldMatrix(false, true);
    const floor = root.getWorldPosition(end).y;
    let under = 0;
    for (const name of ["LeftFoot","RightFoot"]) under = Math.max(under, floor + .05 - (root.getObjectByName("mixamorig" + name)?.getWorldPosition(hips).y ?? floor + 1));
    if (!under) return;
    const scale = pelvis.parent!.getWorldScale(hips).y;
    pelvis.position.add(end.set(0, under / scale, 0).applyQuaternion(pelvis.parent!.getWorldQuaternion(turn).invert()));
  }
  return { restore: () => active?.restore(), apply, reset() { active?.restore(); active = undefined; } };
}
