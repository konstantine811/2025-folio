import { MathUtils, Quaternion, Vector3, type Group, type Interpolant, type Object3D } from "three";
import { adaptMixamoClip } from "../character-animation/adapt-mixamo-clip";
import type { rifleRuntime } from "./rifle-store";
import { SWORD_URLS, swordFrame, swordTravel } from "./sword-moves";

const BONES = /^mixamorig[:_]?(hips|spine\d*|neck|head|(left|right)(shoulder|arm|forearm|hand|upleg|leg|foot|toebase))$/i;

/** Plays a long-sword strike on the whole body, from the soles to the
 * wrists. The hilt then follows the hands (solveSawGrip). */
export function buildSwordMotion(asset: Object3D, sources: Group[]) {
  const hips = asset.getObjectByName("mixamorigHips")!;
  let rig = hips;
  while (rig.parent && rig.parent !== asset) rig = rig.parent;
  const clips = sources.map((source, i) => adaptMixamoClip({ source, target: rig, name: SWORD_URLS[i], skipMissingBones: true }));
  const bones: Object3D[] = [];
  asset.traverse(bone => { if (BONES.test(bone.name)) bones.push(bone); });
  const tracks = bones.map(bone => ({
    bone, shown: bone.quaternion.clone(), from: bone.quaternion.clone(),
    curves: clips.map(clip => (clip.tracks.find(t => t.name === bone.name + ".quaternion") as unknown as
      { createInterpolant(): Interpolant } | undefined)?.createInterpolant()),
  }));
  const spine = asset.getObjectByName("mixamorigSpine");
  const feet = ["Left", "Right"].flatMap(side => ["Foot", "ToeBase"].map(end => asset.getObjectByName("mixamorig" + side + end)!));
  const point = new Vector3(), offset = new Vector3(), heading = new Quaternion(), pose = new Quaternion();
  // Rest heights differ, so compare each joint with its own standing height.
  const ground = () => Math.min(...feet.map((bone, i) => bone.getWorldPosition(point).y - (i % 2 ? 0 : .09)));
  let serial = -1, age = 1, clip = 0, frame = 0, side = 0;
  return (dt: number, r: Pick<typeof rifleRuntime, "blades" | "sinceShot" | "cooldown" | "kick" | "groundCut">) => {
    const b = r.blades;
    if (r.cooldown && !r.kick && !r.groundCut) {
      const move = b.move;
      const next = swordFrame(move, r.sinceShot, b.flow);
      if (serial !== b.serial) {
        serial = b.serial;
        // Linked cuts continue the same take. Anything else grows out of
        // the pose on screen, never out of the idle.
        if (clip !== move.clip || Math.abs(next - frame) > 2.5) {
          age = 0;
          for (const t of tracks) t.from.copy(t.shown);
        }
      }
      clip = move.clip;
      frame = next;
    }
    age += dt;
    const { weight } = b;
    if (!weight) {
      for (const t of tracks) t.shown.copy(t.bone.quaternion);
      side = 0;
      return 0;
    }
    const floor = ground();
    const enter = MathUtils.smoothstep(age, 0, .21);
    for (const { bone, curves, shown, from } of tracks) {
      const curve = curves[clip];
      if (curve) {
        pose.fromArray(curve.evaluate(frame / 30));
        if (enter < 1) pose.slerp(from, 1 - enter);
        bone.quaternion.slerp(pose, weight);
      }
      shown.copy(bone.quaternion);
    }
    const { lean, start, hit, end } = b.move;
    if (lean && spine) {
      const bow = lean * weight * MathUtils.smoothstep(frame, start, hit - 1) * (1 - MathUtils.smoothstep(frame, hit + 3, end));
      asset.updateMatrixWorld(true);
      pose.setFromAxisAngle(offset.set(1, 0, 0).applyQuaternion(asset.getWorldQuaternion(heading)), bow);
      spine.parent!.getWorldQuaternion(heading);
      spine.quaternion.premultiply(heading.clone().invert().multiply(pose).multiply(heading));
    }
    asset.updateMatrixWorld(true);
    side = MathUtils.damp(side, swordTravel(clip, frame, "x"), 26, dt);
    offset.set(side * weight, 0, 0).applyQuaternion(asset.getWorldQuaternion(heading));
    offset.y += floor - ground() + (b.move.falling ? 0 : swordTravel(clip, frame, "air") * weight * enter);
    hips.position.copy(hips.parent!.worldToLocal(offset.add(hips.getWorldPosition(point))));
    return weight;
  };
}
