import type { CharacterControllerState } from "../../character-controller/store/character-controller-store";
import { SampleHubCharacterModel } from "./sample-hub-character-model";

export function StarterHubCharacter({
  controllerState,
}: {
  controllerState: CharacterControllerState;
}) {
  return (
    <SampleHubCharacterModel
      isMoving={controllerState.isMoving}
      isSprinting={controllerState.isSprinting}
      animTimeScale={controllerState.animTimeScale}
      isGrounded={controllerState.isGrounded}
    />
  );
}