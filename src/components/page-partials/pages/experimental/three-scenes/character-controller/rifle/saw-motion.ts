import { MathUtils, Quaternion, Vector3, type Group, type Interpolant, type Object3D } from "three";
import { adaptMixamoClip } from "../character-animation/adapt-mixamo-clip";
import { placeElbow, rotateBoneWorld, setBoneWorldQuaternion } from "../character-animation/ik-utils";
import { buildSawStance } from "./saw-swing";
import { CUT_TIME, KICK, READY_SAW, SAW_ATTACKS, SAW_PERIOD, swordWeight, type SawPose } from "./weapons";

const pack = (name: string) => encodeURI("/3d-models/animations-pack/Great Sword Pack/great sword " + name + ".fbx");
const heavy = (name: string) => encodeURI("/3d-models/animations-pack/Great_Sword/Great Sword " + name + ".fbx");
export const KICK_URL = heavy("Kick");
export const SAW_URLS = [
  pack("idle"), pack("walk"), heavy("Run"), pack("blocking"),
  ...SAW_ATTACKS.map(a => a.kind === "thrust" || a.kind === "overhead" ? pack(a.clip) : heavy(a.clip)),
  KICK_URL,
];

// Preserve the quick acceleration through the final five source frames.
// Stretch the recovery separately so the weapon's mass carries past contact.
function heavyFrame(t: number, { start, hit, end }: typeof KICK, spin: boolean) {
  // The spin includes a wrist flourish before the turn. Give those
  // frames time to read before accelerating into the descending stroke.
  const wind = spin ? 0.33 : 0.30;
  if (t < wind) return MathUtils.lerp(start, hit - 5, t / wind);
  if (t < CUT_TIME) return MathUtils.lerp(hit - 5, hit, (t - wind) / (CUT_TIME - wind));
  if (t < 0.66) return MathUtils.lerp(hit, hit + 6, (t - CUT_TIME) / (0.66 - CUT_TIME));
  return MathUtils.lerp(hit + 6, end, Math.min(1, (t - 0.66) / (SAW_PERIOD - 0.66)));
}

/** With `legsOnly` the sources hold just the kick, and the upper body stays as it is. */
export function buildSawMotion(asset: Object3D, sources: Group[], fullBody = true, legsOnly = false) {
  const hips = asset.getObjectByName("mixamorigHips")!;
  let rig = hips;
  while (rig.parent && rig.parent !== asset) rig = rig.parent;
  const clips = sources.map((source, i) => adaptMixamoClip({
    source, target: rig, name: SAW_URLS[i], skipMissingBones: true,
  }));
  const bones: Object3D[] = [];
  asset.traverse(bone => {
    if (/^mixamorig[:_]?(hips|spine\d*|neck|head|(left|right)(shoulder|arm|forearm|hand|upleg|leg|foot|toebase))$/i.test(bone.name)) bones.push(bone);
  });
  const tracks = bones.map(bone => ({
    bone, lower: /hips|leg|foot|toebase/i.test(bone.name),
    curves: clips.map(clip => {
      const track = clip.tracks.find(t => t.name === bone.name + ".quaternion");
      return (track as unknown as { createInterpolant(): Interpolant } | undefined)?.createInterpolant();
    }),
  }));
  const stance = buildSawStance(asset);
  const feet = ["Left", "Right"].map(side => asset.getObjectByName("mixamorig" + side + "Foot")!);
  const a = new Vector3(), b = new Vector3(), offset = new Vector3(), heading = new Quaternion();
  const targetFoot = new Vector3();
  const anchors = feet.map(foot => ({
    foot, knee: foot.parent!, thigh: foot.parent!.parent!, point: new Vector3(), pole: new Vector3(), rotation: new Quaternion(),
  }));
  const ground = () => Math.min(feet[0].getWorldPosition(a).y, feet[1].getWorldPosition(b).y);
  const pose = new Quaternion();
  const target = new Quaternion();
  const sprint = new Quaternion();
  let idle = 0, moving = 0, running = 0, blend = 0, footing = 0;
  return (dt: number, swing: number, armed: number, speed: number, stride: number, planted = false, action: SawPose = READY_SAW, blade = false) => {
    idle = (idle + dt) % clips[0].duration;
    moving = MathUtils.damp(moving, MathUtils.smoothstep(speed, 0.1, 1.5), 12, dt);
    running = MathUtils.damp(running, MathUtils.smoothstep(speed, 2.2, 4.1), 10, dt);
    blend = Math.min(1, blend + dt * 8);
    const { guard } = action;
    const attack = action.groundCut ? 3 : action.attack;
    const clip = action.kick ? KICK : SAW_ATTACKS[attack];
    const { start, hit, end } = clip;
    const recorded = swordWeight(swing, action);
    const spin = !action.kick && SAW_ATTACKS[attack].kind === "spin";
    footing = MathUtils.damp(footing, planted ? 1 : 0, 22, dt);
    const legs = fullBody ? recorded * blend * armed * (action.kick || spin ? 1 : footing) : 0;
    const plant = legs > 0 && !action.kick && SAW_ATTACKS[attack].kind === "diagonal";
    if (plant) for (const { foot, knee, thigh, point, pole, rotation } of anchors) {
      foot.getWorldPosition(point);
      foot.getWorldQuaternion(rotation);
      thigh.getWorldPosition(a);
      knee.getWorldPosition(pole).sub(a).projectOnPlane(b.subVectors(point, a)).normalize();
    }
    const floor = legs ? ground() : 0;
    if (footing && !recorded && !legsOnly) stance?.(swing, blend * armed * footing, action);
    const slash = MathUtils.smoothstep(swing, 0, 0.085) * (1 - MathUtils.smoothstep(swing, SAW_PERIOD - 0.15, SAW_PERIOD));
    const release = action.groundCut ? 0.7 : CUT_TIME;
    const frame = recorded ? heavyFrame(swing, clip, spin) : swing < CUT_TIME ? MathUtils.lerp(start, hit, swing / CUT_TIME)
      : MathUtils.lerp(hit, end, MathUtils.clamp((swing - release) / (SAW_PERIOD - release), 0, 1));
    for (const { bone, curves, lower } of tracks) {
      const [rest, walk, run, block] = curves;
      const cut = curves[action.kick ? clips.length - 1 : 4 + attack];
      if (lower) {
        if (legs && cut) bone.quaternion.slerp(target.fromArray(cut.evaluate(frame / 30)), legs);
        continue;
      }
      if (legsOnly || !rest) continue;
      pose.fromArray(rest.evaluate(idle));
      if (moving && walk) {
        target.fromArray(walk.evaluate(stride * clips[1].duration));
        if (running && run) target.slerp(sprint.fromArray(run.evaluate(stride * clips[2].duration)), running);
        pose.slerp(target, moving);
      }
      if (slash && cut) pose.slerp(target.fromArray(cut.evaluate(frame / 30)), recorded || slash);
      if (guard && block) pose.slerp(target.fromArray(block.evaluate(guard * clips[3].duration)), guard);
      bone.quaternion.slerp(pose, armed * blend);
    }
    if (legs) {
      // Keep the supporting foot down. Only transfer the weight shift:
      // the FBX spin travels over two metres, while physics owns travel.
      const drive = MathUtils.smoothstep(swing, 0.09, CUT_TIME) - MathUtils.smoothstep(swing, 0.60, 1.01);
      asset.getWorldQuaternion(heading);
      offset.set(0, floor - ground(), (plant ? 0.08 : 0.14) * drive * legs);
      if (blade && !action.kick && !spin) {
        const load = MathUtils.smoothstep(swing,0,.21) - MathUtils.smoothstep(swing,.23,CUT_TIME);
        const settle = MathUtils.smoothstep(swing,.32,.54) - MathUtils.smoothstep(swing,.66,1.08);
        offset.z += (.048*settle-.045*load)*legs;
        offset.y -= (.036*load+.047*settle)*legs;
      }
      offset.applyQuaternion(heading);
      if (action.kick) {
        // The right boot supports the entire push from chamber to retraction.
        const support = MathUtils.smoothstep(swing, 0.10, 0.24) - MathUtils.smoothstep(swing, 0.67, 0.80);
        const anchor = a.set(0.085, 0, 0.34).applyQuaternion(heading).add(asset.getWorldPosition(b));
        offset.lerp(anchor.sub(feet[1].getWorldPosition(b)).setY(offset.y), support * legs);
      }
      offset.add(hips.getWorldPosition(a));
      if (plant) for (const { thigh, knee, foot, point } of anchors) {
        const max = thigh.getWorldPosition(a).distanceTo(knee.getWorldPosition(b)) + b.distanceTo(foot.getWorldPosition(targetFoot)) - 0.003;
        const hip = a.sub(hips.getWorldPosition(b)).add(offset);
        const horizontal = (hip.x - point.x) ** 2 + (hip.z - point.z) ** 2;
        offset.y -= Math.max(0, hip.y - point.y - Math.sqrt(Math.max(0, max * max - horizontal)));
      }
      hips.position.copy(hips.parent!.worldToLocal(offset));
      if (plant) for (const { thigh, knee, foot, point, pole, rotation } of anchors) {
        const upper = knee.getWorldPosition(a).distanceTo(thigh.getWorldPosition(b));
        const lower = a.distanceTo(foot.getWorldPosition(b));
        placeElbow(thigh, knee, foot, upper, lower, point, pole);
        knee.getWorldPosition(a);
        rotateBoneWorld(knee, pose.setFromUnitVectors(foot.getWorldPosition(b).sub(a).normalize(), point.sub(a).normalize()));
        setBoneWorldQuaternion(foot, rotation);
      }
    }
    return blend;
  };
}
