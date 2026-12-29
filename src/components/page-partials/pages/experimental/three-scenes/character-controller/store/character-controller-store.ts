import { RefObject } from "react";
import { Group } from "three";

export type CharacterControllerState = {
  isMoving: boolean;
  isSprinting: boolean;
  isGrounded: boolean;
  isJumpPreparing: boolean;
  isMovingJump: boolean;
  /** A recorded vault, climb or hurdle has the whole body. */
  isTraversing?: boolean;
  /** Optional: scale for the locomotion clip (walking slows on stairs). */
  animTimeScale?: number;
  velocity: {
    x: number;
    y: number;
    z: number;
  };
  moveSpeed: number;
  jumpForce: number;
  airControl: number;
};

export type CharacterRenderProps = {
  modelRef: RefObject<Group | null>;
  weaponAttachmentRef: RefObject<Group | null>;
  controllerState: CharacterControllerState;
};
