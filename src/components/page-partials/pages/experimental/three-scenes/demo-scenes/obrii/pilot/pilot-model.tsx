import { useAnimations } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import { Group, LoopOnce, MathUtils, Quaternion, Vector3, type AnimationClip, type Object3D } from "three";
import { useLocomotionAnimationDriver } from "../../../character-controller/character-animation/useLocomotionAnimationDriver";
import { PackTurns } from "../../../character-controller/character-animation/pack-turns";
import { TurnInPlaceDriver } from "../../../character-controller/character-animation/turn-in-place";
import type { CharacterControllerState } from "../../../character-controller/store/character-controller-store";
import { SciFiCharacterAnimations, sciFiCharacterConfig } from "../../sci-fi/character/sci-fi.config";
import { type Inspection } from "../tour/portrait-camera";
import { ReaderArm } from "./reader-arm";
import { ReaderMotion } from "./reader-motion";
import { ConsoleMotion } from "./console-motion";
import { TypingHands } from "./typing-hands";
import { APPROACH, SCALE, WALK_CYCLE, WALK_SPEED, pose, type Journey } from "../tour/journey";

const xAxis = new Vector3(1, 0, 0);
const yAxis = new Vector3(0, 1, 0);
export const runSpeed = 4.4;
export const walkMultiplier = .44;

export type ModelProps = { trip: Journey; inspection?: Inspection; model: Object3D; head: Object3D; clips: AnimationClip[] };

export function Model({ trip, controls, inspection, model, head, clips, motion, frozen, turnDriver }: ModelProps & {
  controls?: CharacterControllerState; motion?: ReaderMotion | ConsoleMotion;
  frozen?: boolean;
  /** turning to the camera on the spot steps the feet round (pack turn clips) */
  turnDriver?: TurnInPlaceDriver;
}) {
  const neck = model.getObjectByName("mixamorigNeck")!;
  // Bracket the mixer so even a held keyframe starts with an unmodified arm.
  const poseDriver = useMemo(() => {
    if (!motion) return;
    if (motion instanceof ConsoleMotion) {
      const hands = new TypingHands(model);
      return { restore: () => hands.restore(), step: (dt: number) => motion.update(hands, dt) };
    }
    const arm = new ReaderArm(model);
    return { restore: () => arm.restore(), step: (dt: number) => motion.update(arm, dt) };
  }, [motion, model]);
  useLayoutEffect(() => () => poseDriver?.restore(), [poseDriver]);
  useFrame(() => poseDriver?.restore());
  const { actions, mixer } = useAnimations(clips, model);
  useLayoutEffect(() => {
    mixer.timeScale = frozen ? 0 : 1;
  }, [mixer, frozen]);
  useFrame((_, dt) => poseDriver?.step(dt));
  const current = useRef<string | null>(null);
  const gaze = useMemo(() => new Quaternion(), []);
  const base = useMemo(() => head.quaternion.clone(), [head]);
  const neckBase = useMemo(() => neck.quaternion.clone(), [neck]);
  const walking = !!controls;
  const root = useRef<Group>(null);

  useLocomotionAnimationDriver({
    enabled: walking, actions, currentActionRef: current,
    animationType: SciFiCharacterAnimations, isMoving: controls?.isMoving,
    isGrounded: controls?.isGrounded, isSprinting: controls?.isSprinting,
  });

  useLayoutEffect(() => {
    const idle = actions.Idle!;
    if (walking) {
      idle.reset().play();
      current.current = "Idle";
    } else {
      const stand = actions[sciFiCharacterConfig.animations.sitToStand]!;
      const walk = actions[sciFiCharacterConfig.animations.walk]!;
      stand.reset().setLoop(LoopOnce, 1).play();
      stand.clampWhenFinished = true;
      walk.reset().play();
      idle.reset().play();
      stand.paused = walk.paused = idle.paused = true;
      walk.weight = idle.weight = 0;
    }
    mixer.update(0);
    return () => { mixer.stopAllAction(); };
  }, [actions, mixer, walking]);

  // Evaluate the demo clips at an absolute time, including on backwards scroll.
  useFrame(() => {
    if (controls) {
      // Match the feet to measured travel. Cancel the mixer's automatic time
      // warp between the long Idle and short Run clips as they cross-fade.
      const speed = (controls.animTimeScale ?? 1) * runSpeed * (controls.isSprinting ? 1 : walkMultiplier);
      const walk = actions.Walk!, run = actions.Run!;
      // Travel per loop of pilot.glb at SCALE, measured during foot contact.
      // Keep a nonzero base timescale for Three's crossFadeTo when paused.
      walk.paused = run.paused = speed === 0;
      const strideSpeed = motion?.steppingBack ? -speed : speed;
      walk.setEffectiveTimeScale(speed ? strideSpeed * walk.getClip().duration / 2.6 : 1);
      run.setEffectiveTimeScale(speed ? speed * run.getClip().duration / 2.25 : 1);
      actions.Idle!.setEffectiveTimeScale(1);
      return;
    }
    const { rise, root: distance, blend, stride, rest } = pose(trip.progress);
    root.current!.position.z = -distance;
    const stand = actions[sciFiCharacterConfig.animations.sitToStand]!;
    const walk = actions[sciFiCharacterConfig.animations.walk]!;
    stand.time = rise * stand.getClip().duration;
    stand.setEffectiveWeight(1 - blend);
    walk.time = ((stride / WALK_CYCLE) % 1) * walk.getClip().duration;
    walk.setEffectiveWeight(blend * (1 - rest));
    actions.Idle!.setEffectiveWeight(rest);
  }, -1);

  // SadWalking bows the spine. Lift the gaze towards each projection after the
  // mixer has evaluated the body, before the cables read the head transform.
  useFrame(() => {
    if (trip.audio && !frozen) {
      trip.audio.jump(controls);
      const gait = controls
        ? controls.isGrounded && controls.isMoving && current.current
        : !inspection && sciFiCharacterConfig.animations.walk;
      const action = gait ? actions[gait] : null;
      const pace = controls ? controls.animTimeScale ?? 1 : trip.speed / WALK_SPEED;
      trip.audio.walk(action && action.getEffectiveWeight() > .4 ? action : null, trip.progress, pace);
    }
    if (walking) return;
    const { root: distance, blend, stride, rest } = pose(trip.progress);
    if (blend !== 1) return;
    const lift = MathUtils.smoothstep(stride, 0, 0.6) * (1 - rest);
    let yaw = 0;
    for (const stop of trip.stations) {
      yaw -= stop.side * 0.68 * Math.exp(-(((stop.distance - distance - APPROACH) / 1.5) ** 2));
    }
    neck.quaternion.copy(neckBase).multiply(gaze.setFromAxisAngle(xAxis, -0.26 * lift));
    head.quaternion.copy(base).multiply(gaze.setFromAxisAngle(xAxis, -0.38 * lift))
      .multiply(gaze.setFromAxisAngle(yAxis, yaw * lift));
  });

  return (
    <group ref={root} userData={{ camExcludeCollision: true }}>
      <primitive object={model} dispose={null} rotation-y={walking ? 0 : Math.PI} scale={walking ? 1 : SCALE} />
      {walking && turnDriver && (
        <PackTurns driver={turnDriver} mixer={mixer} target={model} idle={actions.Idle ?? null}
          isMoving={!!controls?.isMoving} isGrounded={!!controls?.isGrounded} />
      )}
    </group>
  );
}
