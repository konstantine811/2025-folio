import { useGLTF } from "@react-three/drei";
import { useFrame, useLoader } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useRef, type RefObject } from "react";
import { Quaternion, Vector3, type Group, type Interpolant, type KeyframeTrack, type Object3D } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { adaptMixamoClip } from "../character-animation/adapt-mixamo-clip";
import { plantWrist } from "../character-animation/plant-wrist";
import { rifleRuntime } from "../rifle/rifle-store";
import { MOVES, PALM, readTake, type MoveName, type Take, type Traversal } from "./traversal";

const NAMES = Object.keys(MOVES) as MoveName[];
const URLS = NAMES.map(name => encodeURI(MOVES[name].url));
/** Holding something, the right arm keeps it and the left takes the weight. */
const CARRY = /^mixamorigRight(Shoulder|Arm|ForeArm|Hand)/;

type Channel = { bone: string; quaternion: boolean; sample: Interpolant };
const q = new Quaternion(), v = new Vector3(), up = new Vector3(), palm = new Vector3(), pole = new Vector3();

/** Recordings on one character. Exported for the checks. */
export function traversalPoser(asset: Object3D, sources: Group[]) {
  const height = (rig: Object3D) => rig.getObjectByName("mixamorigHips")!.position.length();
  const tracks = {} as Record<MoveName, Channel[]>, takes = {} as Record<MoveName, Take>;
  const ratio = height(asset) / height(sources[0]);
  NAMES.forEach((name, i) => {
    takes[name] = readTake(sources[i]);
    const clip = adaptMixamoClip({ source: sources[i], target: asset, name, translationScale: ratio, skipMissingBones: true });
    tracks[name] = clip.tracks.map(track => {
      const dot = track.name.lastIndexOf(".");
      return {
        bone: track.name.slice(0, dot), quaternion: track.name.endsWith("quaternion"),
        sample: (track as KeyframeTrack & { createInterpolant(): Interpolant }).createInterpolant(),
      };
    });
  });
  const saved: { bone: Object3D; turn: Quaternion; at: Vector3 }[] = [];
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

  return {
    takes, ratio,
    restore() {
      for (const { bone, turn, at } of saved) {
        bone.quaternion.copy(turn);
        bone.position.copy(at);
      }
      saved.length = 0;
    },
    /** World metres of one clip unit on this character. */
    scale: (root: Object3D) => ratio * (find(root, "mixamorigHips")?.parent?.getWorldScale(v).y ?? 0),
    apply(root: Object3D, move: Traversal, carrying: boolean) {
      const weight = move.weight(), plan = move.plan;
      if (!plan || weight <= 0) return;
      const t = move.shown;
      for (const { bone: name, quaternion, sample } of tracks[plan.name]) {
        const bone = find(root, name);
        if (!bone || (carrying && CARRY.test(name))) continue;
        saved.push({ bone, turn: bone.quaternion.clone(), at: bone.position.clone() });
        const value = sample.evaluate(t) as unknown as number[];
        if (quaternion) bone.quaternion.slerp(q.fromArray(value), weight);
        else {
          // The lift is upright in the world, whatever axes the rig has.
          bone.parent!.getWorldQuaternion(q).invert();
          up.set(0, move.lift(t) / bone.parent!.getWorldScale(v).y, 0).applyQuaternion(q);
          bone.position.lerp(v.fromArray(value).add(up), weight);
        }
      }
      root.updateWorldMatrix(true, true);
      const top = plan.origin.y + plan.obstacle.height;
      for (const side of ["left", "right"] as const) {
        if (side === "right" && carrying) continue;
        const hold = move.palm(side, palm) * weight;
        if (hold <= 0) continue;
        const bone = side === "left" ? "mixamorigLeft" : "mixamorigRight";
        const arm = find(root, bone + "Arm"), fore = find(root, bone + "ForeArm"), hand = find(root, bone + "Hand");
        if (!arm || !fore || !hand) continue;
        saved.push(...[arm, fore, hand].map(b => ({ bone: b, turn: b.quaternion.clone(), at: b.position.clone() })));
        palm.y = top - move.support + PALM;
        hand.getWorldPosition(v);
        palm.lerpVectors(v, palm, hold);
        // Elbows out and back.
        const { yaw } = plan.obstacle, out = side === "left" ? 1 : -1;
        pole.set(Math.cos(yaw) * out - Math.sin(yaw), .1, -Math.sin(yaw) * out - Math.cos(yaw)).normalize();
        plantWrist(arm, fore, hand, palm, pole);
      }
    },
  };
}

type Poser = ReturnType<typeof traversalPoser>;

function Recordings({ move, model, poser }: { move: Traversal; model: string; poser: RefObject<Poser | null> }) {
  const { scene } = useGLTF(model);
  const sources = useLoader(FBXLoader, URLS) as Group[];
  const ready = useMemo(() => traversalPoser(scene, sources), [scene, sources]);
  useEffect(() => {
    poser.current = ready;
    move.takes = ready.takes;
    return () => {
      ready.restore();
      poser.current = null;
      move.cancel();
      move.takes = undefined;
    };
  }, [move, ready, poser]);
  return null;
}

/**
 * Lays a recorded vault, climb or hurdle over the finished locomotion and
 * weapon pose. Mount in the model group after RiflePose, before the hit
 * reactions. `carrying`: the right hand holds a weapon or a torch.
 *
 * Frame callbacks run in mount order, and the backpack and cloth after this one
 * read the bones it writes. So the callback mounts at once and only the
 * recordings are suspended: do not wrap this component in its own Suspense.
 */
export function TraversalPose({ move, model, carrying }: { move: Traversal; model: string; carrying: boolean }) {
  const anchor = useRef<Group>(null);
  const poser = useRef<Poser>(null);
  useFrame(() => poser.current?.restore(), -5);
  useFrame((_, dt) => {
    const root = anchor.current?.parent;
    if (!root || !poser.current) return;
    if (!move.plan) {
      move.scale = poser.current.scale(root);
      return;
    }
    // Both hands are busy: no shot goes off half way over a wall.
    if (move.active) rifleRuntime.trigger = false;
    move.show(Math.min(dt, .1));
    poser.current.apply(root, move, carrying);
  });
  return <group ref={anchor}>
    <Suspense fallback={null}><Recordings move={move} model={model} poser={poser} /></Suspense>
  </group>;
}

TraversalPose.preload = () => useLoader.preload(FBXLoader, URLS);
