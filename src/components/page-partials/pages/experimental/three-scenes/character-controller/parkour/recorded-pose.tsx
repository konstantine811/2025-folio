import { useGLTF } from "@react-three/drei";
import { useFrame, useLoader } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useRef, type RefObject } from "react";
import { Quaternion, Vector3, type Group, type Interpolant, type KeyframeTrack, type Object3D } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { adaptMixamoClip } from "../character-animation/adapt-mixamo-clip";
import { mirrorTake } from "../character-animation/mirror-take";
import { setBoneWorldQuaternion, solveTwoBone } from "../character-animation/ik-utils";
import { plantWrist } from "../character-animation/plant-wrist";
import { rifleRuntime } from "../rifle/rifle-store";
import { readMotion, type Motion, type Recorded, type Source } from "./recorded";

/** Arms that go on holding something: a torch in the right one or a weapon in both. */
export type Carrying = "right" | "both" | false;
const CARRY = { right: /^mixamorigRight(Shoulder|Arm|ForeArm|Hand)/, both: /^mixamorig(Right|Left)(Shoulder|Arm|ForeArm|Hand)/ }, LEGS = /(UpLeg|Leg|Foot|ToeBase)$/;
const ACTOR_HIPS = 1.04;
const SIDES = ["left", "right"] as const;
/** How high a foot is lifted on its way under the body, in actor metres. */
const LIFT = .07;
const q = new Quaternion(), turn = new Quaternion(), v = new Vector3(), goal = new Vector3(), soles = new Vector3(), pole = new Vector3();

/** Put the ankle on the goal. The knee keeps to the side it has now. */
function plantAnkle(root: Object3D, up: Object3D, knee: Object3D, ankle: Object3D, goal: Vector3) {
  ankle.getWorldPosition(v).add(up.getWorldPosition(pole)).multiplyScalar(.5);
  pole.copy(knee.getWorldPosition(pole)).sub(v).addScaledVector(root.getWorldDirection(v), .1).normalize();
  // Twice: a nearly straight knee starts out of the plane it bends in.
  solveTwoBone(up, knee, ankle, goal, pole);
  solveTwoBone(up, knee, ankle, goal, pole);
}

type Takes = { urls: Record<string, string>; mirrored?: readonly string[] };

/** Recordings on one character. Exported for the checks. */
export function recordedPoser(asset: Object3D, takes: Takes, sources: Group[]) {
  const names = Object.keys(takes.urls), height = asset.getObjectByName("mixamorigHips")!.position.length();
  const turns = new Map<string, Map<string, Interpolant>>(), motions: Record<string, Motion> = {};
  const seen = new Map<string, Motion>();
  names.forEach((name, i) => {
    const mirrored = takes.mirrored?.includes(name), source = (mirrored ? mirrorTake(sources[i]) : sources[i]) as Source;
    const key = takes.urls[name] + mirrored;
    if (!seen.has(key)) seen.set(key, readMotion(source));
    motions[name] = seen.get(key)!;
    const clip = adaptMixamoClip({ source, target: asset, name, skipMissingBones: true });
    turns.set(name, new Map(clip.tracks.filter(t => t.name.endsWith(".quaternion")).map(t =>
      [t.name.slice(0, t.name.lastIndexOf(".")), (t as KeyframeTrack & { createInterpolant(): Interpolant }).createInterpolant()])));
  });
  /** The feet as locomotion has them, and as the recording left them. */
  const foot = () => ({ at: new Vector3(), turn: new Quaternion() });
  const free = { left: foot(), right: foot() }, stood = { left: foot(), right: foot() };
  const saved: { bone: Object3D; turn: Quaternion; at: Vector3 }[] = [];
  const keep = (bone: Object3D) => saved.push({ bone, turn: bone.quaternion.clone(), at: bone.position.clone() });
  const BONES = [...new Set([...turns.values()].flatMap(t => [...t.keys()]))];
  const bones = new Map<string, Object3D | undefined>();
  let owner: Object3D | undefined;
  const find = (root: Object3D, name: string) => {
    if (owner !== root) {
      bones.clear();
      owner = root;
    }
    if (!bones.has(name)) bones.set(name, root.getObjectByName(name));
    return bones.get(name);
  };
  const read = (root: Object3D, side: "left" | "right", out: typeof free.left) => {
    const ankle = find(root, side === "left" ? "mixamorigLeftFoot" : "mixamorigRightFoot");
    ankle?.getWorldPosition(out.at);
    ankle?.getWorldQuaternion(out.turn);
  };

  return {
    motions,
    restore() {
      for (let i = saved.length - 1; i >= 0; i--) {
        saved[i].bone.quaternion.copy(saved[i].turn);
        saved[i].bone.position.copy(saved[i].at);
      }
      saved.length = 0;
    },
    scale: (root: Object3D) => height * (find(root, "mixamorigHips")?.parent?.getWorldScale(v).y ?? 0) / ACTOR_HIPS,
    apply(root: Object3D, move: Recorded, carrying: Carrying) {
      const share = move.weight(), hips = find(root, "mixamorigHips");
      if (share <= 0 || !hips) return;
      const steps = move.foothold?.("left") !== undefined;
      if (steps) {
        root.updateWorldMatrix(true, true);
        for (const side of SIDES) read(root, side, free[side]);
      }
      for (const name of BONES) {
        const bone = find(root, name);
        if (!bone || (carrying && CARRY[carrying].test(name))) continue;
        let started = false;
        for (const layer of move.layers) {
          const other = layer.legs && LEGS.test(name), sample = turns.get(other ? layer.legs! : layer.name)!.get(name);
          if (!sample) continue;
          turn.fromArray(sample.evaluate(other ? 0 : layer.time) as unknown as number[]);
          if (started) q.slerp(turn, layer.weight);
          else q.copy(turn);
          started = true;
        }
        if (!started) continue;
        keep(bone);
        bone.quaternion.slerp(q, share);
      }
      // The pelvis goes where the recording has it in the world, whatever axes the rig has.
      root.updateWorldMatrix(true, true);
      keep(hips);
      hips.getWorldPosition(v).lerp(move.pelvis(root.getWorldPosition(soles), goal), share);
      hips.position.copy(hips.parent!.worldToLocal(v));
      hips.updateWorldMatrix(false, true);
      if (steps) for (const side of SIDES) {
        const held = move.foothold!(side)!, name = side === "left" ? "mixamorigLeft" : "mixamorigRight";
        const up = find(root, name + "UpLeg"), knee = find(root, name + "Leg"), ankle = find(root, name + "Foot");
        if (!up || !knee || !ankle) continue;
        for (const joint of [up, knee, ankle]) keep(joint);
        goal.lerpVectors(free[side].at, stood[side].at, held).y += Math.sin(held * Math.PI) * LIFT * move.scale;
        plantAnkle(root, up, knee, ankle, goal);
        setBoneWorldQuaternion(ankle, q.slerpQuaternions(free[side].turn, stood[side].turn, held));
      }
      else {
        if (move.foot) for (const side of SIDES) {
          const hold = move.foot(side, goal), name = side === "left" ? "mixamorigLeft" : "mixamorigRight";
          const up = find(root, name + "UpLeg"), knee = find(root, name + "Leg"), ankle = find(root, name + "Foot");
          if (hold <= 0 || !up || !knee || !ankle) continue;
          for (const joint of [up, knee, ankle]) keep(joint);
          goal.copy(v.copy(ankle.getWorldPosition(v)).lerp(goal, hold * share));
          plantAnkle(root, up, knee, ankle, goal);
        }
        if (move.foothold) for (const side of SIDES) read(root, side, stood[side]);
      }
      for (const side of SIDES) {
        const hold = move.hand(side, goal) * share;
        if (hold <= 0) continue;
        const bone = side === "left" ? "mixamorigLeft" : "mixamorigRight";
        const arm = find(root, bone + "Arm"), fore = find(root, bone + "ForeArm"), hand = find(root, bone + "Hand");
        if (!arm || !fore || !hand) continue;
        for (const joint of [arm, fore, hand]) keep(joint);
        goal.copy(v.copy(hand.getWorldPosition(v)).lerp(goal, hold));
        // The elbow keeps to the side it has in the recording.
        pole.copy(fore.getWorldPosition(pole)).sub(arm.getWorldPosition(v)).normalize();
        plantWrist(arm, fore, hand, goal, pole);
      }
    },
  };
}

type Poser = ReturnType<typeof recordedPoser>;

function Recordings({ move, takes, model, poser }: { move: Recorded; takes: Takes; model: string; poser: RefObject<Poser | null> }) {
  const { scene } = useGLTF(model);
  const sources = useLoader(FBXLoader, Object.values(takes.urls).map(encodeURI)) as Group[];
  const ready = useMemo(() => recordedPoser(scene, takes, sources), [scene, takes, sources]);
  useEffect(() => {
    poser.current = ready;
    move.motions = ready.motions;
    return () => {
      ready.restore();
      poser.current = null;
      move.cancel();
      move.motions = undefined;
    };
  }, [move, ready, poser]);
  return null;
}

/**
 * Lays recordings that own the whole body over the finished pose: hanging,
 * falling and landing. Mount after RiflePose and before the backpack, never
 * inside a Suspense of its own (see TraversalPose). `takes` must be constant.
 * `order`: counted from the first of these layers. The last one laid on is the
 * first one taken off.
 */
export function RecordedPose({ move, takes, model, carrying, order }: { order: number; move: Recorded; takes: Takes; model: string; carrying: Carrying }) {
  const anchor = useRef<Group>(null);
  const poser = useRef<Poser>(null);
  useFrame(() => poser.current?.restore(), -5 - order / 10);
  useFrame((_, dt) => {
    const root = anchor.current?.parent;
    if (!root || !poser.current) return;
    move.scale = poser.current.scale(root);
    move.show(Math.min(dt, .1));
    if (move.weight() <= 0) return;
    // A weapon in the hands can still be fired in a fall.
    if (carrying !== "both") rifleRuntime.trigger = false;
    poser.current.apply(root, move, carrying);
  });
  return <group ref={anchor}>
    <Suspense fallback={null}><Recordings move={move} takes={takes} model={model} poser={poser} /></Suspense>
  </group>;
}
