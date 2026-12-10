import { Physics, RigidBody, type RigidBodyAutoCollider } from "@react-three/rapier";
import { CharacterController } from "../../../character-controller/controller/character-controller";
import { FootIK } from "../../../character-controller/character-animation/foot-ik";
import { StarterHubCharacter } from "../../starter-hub/starter-hub-character";
import { starterHubCollision } from "../../starter-hub/starter-hub-collision";
import { sampleHubConfig } from "../../starter-hub/sample-hub.config";
import { spawnFromLevel } from "../level-objects";
import type { LevelObject } from "../level.types";
import { useLevelEditorStore } from "../use-level-editor-store";
import { LevelLighting } from "./level-lighting";
import { GlbModel, isShape, LevelPointLight, ShapeMesh } from "./level-object-view";

function colliderFor(object: LevelObject): RigidBodyAutoCollider {
  switch (object.type) {
    case "box":
      return "cuboid";
    case "sphere":
      return "ball";
    case "glb":
      return object.physics === "dynamic" ? "hull" : "trimesh";
    default:
      // ramp, stairs (smooth slope for the character), cylinder
      return "hull";
  }
}

function PlayObject({ object }: { object: LevelObject }) {
  const { position, rotation, scale, physics } = object;

  if (object.type === "playerStart") return null;
  if (object.type === "pointLight") {
    return (
      <group position={position}>
        <LevelPointLight object={object} />
      </group>
    );
  }

  const visual = (
    <group scale={scale}>
      {isShape(object) && <ShapeMesh object={object} />}
      {object.type === "glb" && <GlbModel asset={object.asset} />}
    </group>
  );

  if (physics === "none") {
    return (
      <group position={position} rotation={rotation}>
        {visual}
      </group>
    );
  }

  return (
    <RigidBody
      type={physics === "dynamic" ? "dynamic" : "fixed"}
      position={position}
      rotation={rotation}
      colliders={colliderFor(object)}
      friction={0.8}
      collisionGroups={starterHubCollision.world}
    >
      {visual}
    </RigidBody>
  );
}

export function LevelPlayScene() {
  const level = useLevelEditorStore((s) => s.level);
  const start = level.objects.find((o) => o.type === "playerStart");

  return (
    <>
      <LevelLighting />
      <Physics interpolate gravity={[0, -9.81, 0]} numSolverIterations={8}>
        {level.objects.map((object) => (
          <PlayObject key={object.id} object={object} />
        ))}

        <CharacterController
          startPosition={spawnFromLevel(level)}
          startModelRotationY={start?.rotation[1] ?? 0}
          gravityScale={3}
          moveSpeed={8}
          walkSpeedMultiplier={0.85}
          maxStepHeight={0.32}
          floatHeight={0.4}
          jumpHeight={2.2}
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
              <FootIK
                enabled={controllerState.isGrounded}
                rayGroups={[1]}
              />
            </group>
          )}
        />
      </Physics>
    </>
  );
}
