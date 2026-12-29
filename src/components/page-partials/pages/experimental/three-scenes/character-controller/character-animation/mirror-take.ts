import type { Group } from "three";

/** Reflect a Mixamo recording in its own Y-up space, before it is converted to
 * a character's armature. Both the hand tracks and the legs swap sides. */
export function mirrorTake(source: Group) {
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
