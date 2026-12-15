import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import { type AnimationAction, type AnimationMixer, LoopOnce, MathUtils, type Object3D } from "three";
import { sampleTurnYaw, type TurnClip, type TurnInPlaceDriver } from "./turn-in-place";

export type TurnClipSet = {
  left90: TurnClip;
  right90: TurnClip;
  left180: TurnClip;
  right180: TurnClip;
};

/** Above this the 180° clip is used (rad). */
const BIG_TURN = MathUtils.degToRad(130);
const FADE_IN = 0.1;
const FADE_OUT = 0.15;
/** Playback speed: natural for a full 90°, a little quicker for smaller turns. */
const SPEED = 1.1;
const MAX_SPEED = 1.4;

type Playing = { action: AnimationAction; turn: TurnClip; scale: number; fadingOut: boolean };

/**
 * Animator half of the turn in place: when the controller asks (driver.request)
 * it plays the matching turn clip (yaw stripped) and reports the clip's root
 * yaw — scaled to the asked angle — in driver.yaw every frame.
 *
 * Call inside the character model component; `idle` is the action the turn
 * blends from / back to (ideally from the same animation pack, so the stance
 * matches the turn's first and last frames).
 */
export function useTurnInPlace({
  driver,
  mixer,
  root,
  clips,
  idle,
  isMoving,
  isGrounded,
}: {
  driver?: TurnInPlaceDriver;
  mixer: AnimationMixer;
  root: Object3D;
  clips: TurnClipSet | null;
  idle: AnimationAction | null;
  isMoving: boolean;
  isGrounded: boolean;
}) {
  const playing = useRef<Playing | null>(null);

  useFrame(() => {
    if (!driver) return;
    driver.ready = !!clips;
    const cur = playing.current;

    if (cur) {
      if (isMoving || !isGrounded || !clips) {
        // walking / falling: let locomotion take over
        cur.action.fadeOut(FADE_IN);
        playing.current = null;
        driver.active = false;
        return;
      }
      const t = Math.min(cur.action.time, cur.turn.clip.duration);
      driver.yaw = sampleTurnYaw(cur.turn, t) * cur.scale;
      const left = (cur.turn.clip.duration - t) / cur.action.timeScale;
      if (!cur.fadingOut && left <= FADE_OUT) {
        // blend back to idle while the last step settles (yaw keeps following)
        cur.fadingOut = true;
        cur.action.fadeOut(FADE_OUT);
        idle?.reset().fadeIn(FADE_OUT).play();
      }
      if (t >= cur.turn.clip.duration - 1e-4) {
        driver.yaw = cur.turn.total * cur.scale;
        playing.current = null;
        driver.active = false;
      }
      return;
    }

    const angle = driver.request;
    if (angle === null || !clips || isMoving || !isGrounded) return;
    driver.request = null;

    const big = Math.abs(angle) > BIG_TURN;
    const turn = angle > 0 ? (big ? clips.left180 : clips.left90) : big ? clips.right180 : clips.right90;
    const scale = angle / turn.total;
    const action = mixer.clipAction(turn.clip, root);
    action.reset();
    action.setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    action.timeScale = Math.min(MAX_SPEED, SPEED / Math.max(0.6, Math.min(1, Math.abs(scale))));
    action.fadeIn(FADE_IN).play();
    idle?.fadeOut(FADE_IN);

    driver.yaw = 0;
    driver.active = true;
    playing.current = { action, turn, scale, fadingOut: false };
  });
}
