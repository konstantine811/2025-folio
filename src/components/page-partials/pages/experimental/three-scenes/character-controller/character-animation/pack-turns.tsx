import { useFBX } from "@react-three/drei";
import { Suspense, useEffect, useMemo, useState } from "react";
import type { AnimationAction, AnimationMixer, Object3D } from "three";
import { createTurnClip, type TurnInPlaceDriver } from "./turn-in-place";
import { type TurnClipSet, useTurnInPlace } from "./use-turn-in-place";

/** Mixamo Locomotion Pack turns (FBX): any Mixamo-named rig steps round with them. */
const PACK = "/3d-models/animations-pack/Locomotion Pack/";
const FILES = {
  left90: "left turn 90.fbx",
  right90: "right turn 90.fbx",
  left180: "left turn.fbx",
  right180: "right turn.fbx",
};
const url = (file: string) => encodeURI(PACK + file);

function TurnClipLoader({ target, idle, onLoad }: { target: Object3D; idle: AnimationAction | null; onLoad: (clips: TurnClipSet) => void }) {
  const left90 = useFBX(url(FILES.left90));
  const right90 = useFBX(url(FILES.right90));
  const left180 = useFBX(url(FILES.left180));
  const right180 = useFBX(url(FILES.right180));
  const clips = useMemo<TurnClipSet>(() => {
    // the turns start at the idle's hips height
    const base = idle?.getClip();
    return {
      left90: createTurnClip(left90, target, "PACK_TURN_L90", base),
      right90: createTurnClip(right90, target, "PACK_TURN_R90", base),
      left180: createTurnClip(left180, target, "PACK_TURN_L180", base),
      right180: createTurnClip(right180, target, "PACK_TURN_R180", base),
    };
  }, [left90, right90, left180, right180, target, idle]);
  useEffect(() => onLoad(clips), [clips, onLoad]);
  return null;
}

/**
 * Turn in place for a character with its own locomotion clips: when the
 * controller asks (CharacterController turnDriver, e.g. turning to the camera
 * while aiming) the feet step round with the pack's turn clips instead of the
 * body sliding on the spot. Mount next to the character's animated model,
 * with its mixer; `idle` is the action the turn blends from and back to.
 */
export function PackTurns({
  driver,
  mixer,
  target,
  idle,
  isMoving,
  isGrounded,
}: {
  driver: TurnInPlaceDriver;
  mixer: AnimationMixer;
  target: Object3D;
  idle: AnimationAction | null;
  isMoving: boolean;
  isGrounded: boolean;
}) {
  const [clips, setClips] = useState<TurnClipSet | null>(null);
  useTurnInPlace({ driver, mixer, root: target, clips, idle, isMoving, isGrounded });
  return (
    <Suspense fallback={null}>
      <TurnClipLoader target={target} idle={idle} onLoad={setClips} />
    </Suspense>
  );
}
