import { useFBX } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { Suspense, useEffect, useRef, type RefObject } from "react";
import { MathUtils, Object3D, Quaternion, Vector3, type AnimationClip, type Group, type Interpolant } from "three";
import { solveTwoBone } from "./ik-utils";
import { LIFT, type PickupSequence } from "./pickup-sequence";

/**
 * Mixamo "Lifting" (pick up from the floor, look at it, lower it), played over
 * the locomotion pose while two-bone IK carries the right hand to the item
 * wherever it lies. For a table the legs and pelvis are left alone and the
 * back bends half as far; for an item on the floor the whole clip plays, the
 * pelvis dropping with it. Any Mixamo-named rig.
 *
 * Mount inside the character model group, after the animated model and before
 * FootIK and the hand-held item: it reads the rig from its parent.
 */
const LIFT_URL = "/3d-models/animations-pack/Lifting.fbx";
/** clip time (s) the timeline starts from: the hand leaves the side */
const CLIP_IN = 0.55;

/** how much of the clip each bone takes reaching a table; from the floor all of it */
function weightOf(bone: string) {
  if (/^spine/.test(bone)) return 0.5;
  if (bone === "neck" || bone === "head") return 0.7;
  if (bone.startsWith("right") && !/(upleg|leg|foot|toe)/.test(bone)) return 1;
  if (bone.startsWith("left") && !/(upleg|leg|foot|toe)/.test(bone)) return 0.85;
  return 0;
}

/** Item height above the feet (m): at or below LOW the floor pose, from HIGH the table pose. */
const LOW = 0.3;
const HIGH = 0.65;

const key = (name: string) => name.replace(/^mixamorig[:_]?/i, "").toLowerCase();

type Channel = { bone: Object3D; sample: Interpolant; weight: number; animated: Quaternion; written: Quaternion };
/** the clip's pelvis height, mapped onto the rig's (the clip is in its own units) */
type Pelvis = { bone: Object3D; sample: Interpolant; rest: number; scale: number; animated: number; written: number };
type Rig = { root: Object3D; channels: Channel[]; pelvis: Pelvis | null; arm: Object3D; fore: Object3D; hand: Object3D };

function buildRig(root: Object3D, clip: AnimationClip): Rig | null {
  const bones = new Map<string, Object3D>();
  root.traverse((o) => {
    if ((o as { isBone?: boolean }).isBone) bones.set(key(o.name), o);
  });
  const arm = bones.get("rightarm"), fore = bones.get("rightforearm"), hand = bones.get("righthand");
  if (!arm || !fore || !hand) return null;
  const channels: Channel[] = [];
  for (const track of clip.tracks) {
    const dot = track.name.lastIndexOf(".");
    if (track.name.slice(dot + 1) !== "quaternion") continue;
    const name = key(track.name.slice(0, dot));
    const bone = bones.get(name), weight = weightOf(name);
    if (!bone) continue;
    channels.push({
      bone, weight, sample: (track as unknown as { createInterpolant(): Interpolant }).createInterpolant(),
      animated: new Quaternion(), written: new Quaternion(NaN, NaN, NaN, NaN),
    });
  }
  let pelvis: Pelvis | null = null;
  const hips = bones.get("hips");
  const track = clip.tracks.find((t) => /hips\.position$/i.test(t.name));
  if (hips && track) {
    const sample = (track as unknown as { createInterpolant(): Interpolant }).createInterpolant();
    const rest = (sample.evaluate(0) as unknown as number[])[1];
    if (rest > 0) pelvis = { bone: hips, sample, rest, scale: hips.position.y / rest, animated: hips.position.y, written: NaN };
  }
  return { root, channels, pelvis, arm, fore, hand };
}

const q = new Quaternion();
const qRoot = new Quaternion();
const vHand = new Vector3();
const vGoal = new Vector3();
const vPole = new Vector3();
const vBack = new Vector3();
const vFeet = new Vector3();

function LiftClip({ clip }: { clip: RefObject<AnimationClip | null> }) {
  const [lifting] = useFBX(LIFT_URL).animations;
  useEffect(() => {
    clip.current = lifting;
  }, [clip, lifting]);
  return null;
}

/** The frame callback mounts at once, so gear mounted later still follows this pose. */
export function LiftPose({ sequence }: { sequence: PickupSequence }) {
  const clip = useRef<AnimationClip>(null);
  const anchor = useRef<Group>(null);
  const rig = useRef<Rig | null>(null);

  useFrame((_, delta) => {
    if (!clip.current) return;
    sequence.update(delta);
    const root = anchor.current?.parent;
    if (!root) return;
    if (rig.current?.root !== root) rig.current = buildRig(root, clip.current);
    const r = rig.current;
    if (!r) return;

    // The mixer skips values that did not change between keys: put back the
    // locomotion pose our last write may have left in a bone.
    for (const c of r.channels) {
      if (c.bone.quaternion.equals(c.written)) c.bone.quaternion.copy(c.animated);
      c.animated.copy(c.bone.quaternion);
    }
    const p = r.pelvis;
    if (p) {
      if (p.bone.position.y === p.written) p.bone.position.y = p.animated;
      p.animated = p.bone.position.y;
    }
    const t = sequence.phase === "lift" ? sequence.time : -1;
    const blend = t < 0 ? 0 : MathUtils.smoothstep(t, 0, 0.35) * (1 - MathUtils.smoothstep(t, LIFT.release, LIFT.end));
    if (blend <= 0) {
      for (const c of r.channels) c.written.set(NaN, NaN, NaN, NaN);
      if (p) p.written = NaN;
      return;
    }

    // Table or floor: by the item's height above the feet (the model root).
    root.getWorldPosition(vFeet);
    const floor = 1 - MathUtils.smoothstep(sequence.target.y - vFeet.y, LOW, HIGH);
    const clipTime = CLIP_IN + t;
    for (const c of r.channels) {
      const weight = MathUtils.lerp(c.weight, 1, floor) * blend;
      if (weight <= 0) continue;
      q.fromArray(c.sample.evaluate(clipTime) as unknown as number[]);
      c.bone.quaternion.slerp(q, weight);
    }
    if (p && floor > 0) {
      const y = (p.sample.evaluate(clipTime) as unknown as number[])[1];
      p.bone.position.y += (y - p.rest) * p.scale * floor * blend;
      p.written = p.bone.position.y;
    }
    root.updateWorldMatrix(true, true);

    // The clip reaches the floor; the hand goes to the item instead: from
    // leaving the side, through the grasp, until the item is lifted clear.
    const reach = MathUtils.smoothstep(t, 0.2, 0.75) * (1 - MathUtils.smoothstep(t, LIFT.contact + 0.12, 1.55));
    if (reach > 0.001) {
      root.getWorldQuaternion(qRoot);
      r.hand.getWorldPosition(vHand);
      vBack.set(0, 0, -1).applyQuaternion(qRoot);
      // The wrist rests just above and short of the item: the palm closes on it.
      vGoal.copy(sequence.target).addScaledVector(vBack, 0.07).add(vPole.set(0, 0.075, 0));
      vGoal.lerpVectors(vHand, vGoal, reach);
      // Elbow down, out to the right and a little back.
      vPole.set(-0.55, -1, -0.25).applyQuaternion(qRoot).normalize();
      solveTwoBone(r.arm, r.fore, r.hand, vGoal, vPole);
    }
    for (const c of r.channels) c.written.copy(c.bone.quaternion);
  });

  return <group ref={anchor}>
    <Suspense fallback={null}><LiftClip clip={clip} /></Suspense>
  </group>;
}

useFBX.preload(LIFT_URL);
