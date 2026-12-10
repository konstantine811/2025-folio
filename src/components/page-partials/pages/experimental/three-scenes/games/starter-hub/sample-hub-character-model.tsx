import { useAnimations, useGLTF } from "@react-three/drei";
import { useEffect, useRef } from "react";
import { Group, Mesh } from "three";
import { sampleHubConfig } from "./sample-hub.config";

type SampleHubCharacterModelProps = {
  isMoving: boolean;
  isSprinting: boolean;
  isGrounded: boolean;
  /** extra locomotion clip speed (e.g. slower walk up stairs) */
  animTimeScale?: number;
};

export function SampleHubCharacterModel({
  isMoving,
  isSprinting,
  isGrounded,
  animTimeScale = 1,
}: SampleHubCharacterModelProps) {
  const group = useRef<Group>(null);
  const activeClip = useRef<string | null>(null);
  const { scene, animations } = useGLTF(sampleHubConfig.modelPath);
  const { actions } = useAnimations(animations, group);

  useEffect(() => {
    scene.traverse((child) => {
      if (child instanceof Mesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
  }, [scene]);

  useEffect(() => {
    let targetAnimation = sampleHubConfig.animationNames.idle;
    if (!isGrounded) {
      targetAnimation = sampleHubConfig.animationNames.fall;
    } else if (isMoving) {
      targetAnimation = sampleHubConfig.animationNames.run;
    }

    const runSpeed = (isMoving && isSprinting ? 1.25 : 1) * (isMoving ? animTimeScale : 1);

    if (activeClip.current === targetAnimation) {
      const action = actions[targetAnimation];
      if (action) action.timeScale = runSpeed;
      return;
    }

    const nextAction = actions[targetAnimation];
    if (!nextAction) return;

    const prevName = activeClip.current;
    if (!prevName) {
      nextAction.reset().fadeIn(0.12).play();
      nextAction.timeScale = runSpeed;
      activeClip.current = targetAnimation;
      return;
    }

    const prevAction = actions[prevName];
    if (prevAction) {
      nextAction.reset().fadeIn(0.15).play();
      nextAction.timeScale = runSpeed;
      prevAction.crossFadeTo(nextAction, 0.15, true);
    } else {
      nextAction.reset().fadeIn(0.12).play();
      nextAction.timeScale = runSpeed;
    }
    activeClip.current = targetAnimation;
  }, [actions, isGrounded, isMoving, isSprinting, animTimeScale]);

  return <primitive ref={group} object={scene} />;
}