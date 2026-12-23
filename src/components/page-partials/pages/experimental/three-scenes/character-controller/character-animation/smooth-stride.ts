import { Quaternion, Vector3, type AnimationClip } from "three";

/**
 * Bake each private locomotion loop once. Some sprint keys are 100 ms
 * apart. Filter both sides of the waist together so the spine counters
 * the hip rotation on the same frames, including across the loop seam.
 */
const strideJoint = /^mixamorig(Hips|Spine[12]?|Neck|Head|(?:Left|Right)(Shoulder|Arm|ForeArm|Hand|UpLeg|Leg|LegBend|Foot|ToeBase))\./;

export function smoothStride(clip: AnimationClip) {
  const radius = 6; // 50 ms to either side in clip time
  const frames = Math.round(clip.duration * 120);
  if (frames <= radius) return clip;
  const times = Float32Array.from({ length: frames + 1 }, (_, i) => i / frames * clip.duration);
  const q = new Quaternion(), rotation = new Quaternion();
  const p = new Vector3(), position = new Vector3();
  for (const track of clip.tracks) {
    if (!strideJoint.test(track.name) || track.times.length < 2) continue;
    const size = track.getValueSize();
    const sample = track.InterpolantFactoryMethodLinear();
    const keys = new Float32Array(frames * size);
    for (let i = 0; i < frames; i++) keys.set(sample.evaluate(times[i]), i * size);
    const values = new Float32Array((frames + 1) * size);
    for (let i = 0; i < frames; i++) {
      let total = 0;
      for (let j = -radius; j <= radius; j++) {
        const offset = ((i + j + frames) % frames) * size;
        const weight = radius + 1 - Math.abs(j);
        total += weight;
        if (size === 4) rotation.slerp(q.fromArray(keys, offset), weight / total);
        else position.lerp(p.fromArray(keys, offset), weight / total);
      }
      (size === 4 ? rotation : position).toArray(values, i * size);
    }
    if (track.name === "mixamorigHips.position") {
      // Keep the mean crouch and the horizontal stride. Leave room for
      // ground correction without doubling the bounce on each landing.
      let meanY = 0;
      for (let i = 1; i < keys.length; i += 3) meanY += keys[i] / frames;
      for (let i = 1; i < keys.length; i += 3) values[i] = meanY + (values[i] - meanY) * 2 / 3;
    }
    // The last key repeats the first, without an extra held frame.
    values.set(values.subarray(0, size), frames * size);
    track.times = times;
    track.values = values;
  }
  return clip;
}
