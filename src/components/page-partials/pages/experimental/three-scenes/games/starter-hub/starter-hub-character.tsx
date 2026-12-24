import type { PoseLayer } from "../../character-controller/character-animation/pose-corrections";
import type { TurnInPlaceDriver } from "../../character-controller/character-animation/turn-in-place";
import type { CharacterControllerState } from "../../character-controller/store/character-controller-store";
import { SampleHubCharacterModel } from "./sample-hub-character-model";

export function StarterHubCharacter({
  controllerState,
  sprintSpeed,
  corrections,
  turnDriver,
}: {
  controllerState: CharacterControllerState;
  sprintSpeed?: number;
  corrections?: PoseLayer;
  /** animated turn in place (Locomotion Pack) */
  turnDriver?: TurnInPlaceDriver;
}) {
  return (
    <SampleHubCharacterModel
      sprintSpeed={sprintSpeed}
      isMoving={controllerState.isMoving}
      isSprinting={controllerState.isSprinting}
      animTimeScale={controllerState.animTimeScale}
      isGrounded={controllerState.isGrounded}
      turnDriver={turnDriver}
      corrections={corrections}
    />
  );
}
