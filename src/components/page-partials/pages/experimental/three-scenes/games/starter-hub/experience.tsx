import { Physics } from "@react-three/rapier";
import { CharacterController } from "../../character-controller/controller/character-controller";
import { StarterHubCharacter } from "./starter-hub-character";
import { starterHubCollision } from "./starter-hub-collision";
import { StarterZoneGround } from "./starter-zone-ground";
import { sampleHubConfig } from "./sample-hub.config";
import { ToonBalls } from "./toon-balls";

export default function StarterHubExperience() {
  return (
    <>
      <ambientLight intensity={0.55} />
      <directionalLight
        castShadow
        position={[20, 24, 10]}
        intensity={1.35}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-30}
        shadow-camera-right={30}
        shadow-camera-top={30}
        shadow-camera-bottom={-30}
        shadow-camera-far={50}
        shadow-bias={-0.0001}
        shadow-normalBias={0.02}
      />

      <Physics interpolate gravity={[0, -9.81, 0]} positionIterations={8} velocityIterations={6}>
        <CharacterController
          startPosition={[0, 6, 1]}
          gravityScale={3}
          moveSpeed={8}
          walkSpeedMultiplier={0.85}
          capsuleCollisionGroups={starterHubCollision.player}
          raycastFilterGroups={[1]}
          raycastMembershipGroup={0}
          renderCharacter={({ modelRef, controllerState }) => (
            <group
              ref={modelRef}
              position={[0, sampleHubConfig.modelOffsetY, 0]}
              scale={sampleHubConfig.modelScale}
            >
              <StarterHubCharacter controllerState={controllerState} />
            </group>
          )}
        />
        <StarterZoneGround />
        <ToonBalls />
      </Physics>
    </>
  );
}