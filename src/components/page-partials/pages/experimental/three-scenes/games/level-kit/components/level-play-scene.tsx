import { CuboidCollider, interactionGroups, Physics, RigidBody, type RigidBodyAutoCollider } from "@react-three/rapier";
import { CharacterController } from "../../../character-controller/controller/character-controller";
import { FootIK } from "../../../character-controller/character-animation/foot-ik";
import { gpuShell } from "../../../character-controller/carry/item-outline-gpu";
import { useFlashlightKey } from "../../../character-controller/carry/flashlight-controls";
import { Flashlight } from "../../../character-controller/character-attachment/flashlight";
import { Cape } from "../../../character-controller/character-attachment/cape";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { LiftPose } from "../../../character-controller/character-animation/lift-pose";
import { PickupSequence } from "../../../character-controller/character-animation/pickup-sequence";
import { LOOSE_ITEM_GROUP, resetCarry, useCarry } from "../../../character-controller/carry/carry-store";
import { LooseItem } from "../../../character-controller/carry/loose-item";
import { CarryController } from "../../../character-controller/carry/carry-controller";
import { TurnInPlaceDriver } from "../../../character-controller/character-animation/turn-in-place";
import { StarterHubCharacter } from "../../starter-hub/starter-hub-character";
import { starterHubCollision } from "../../starter-hub/starter-hub-collision";
import { sampleHubConfig } from "../../starter-hub/sample-hub.config";
import { FLASHLIGHT_DEFAULTS, levelEnvironment } from "../level-environment";
import { spawnFromLevel } from "../level-objects";
import type { LevelObject } from "../level.types";
import { useLevelEditorStore } from "../use-level-editor-store";
import { LevelLighting } from "./level-lighting";
import { DeformableSurface } from "./deformable-surface";
import { GlbModel, isShape, LevelPointLight, ShapeMesh } from "./level-object-view";
import { ObriiPilotCables, ObriiPilotCharacter, type ObriiPilotRig } from "./obrii-pilot-character";
import { obriiPilotRig } from "./obrii-pilot-rig";

/**
 * Level objects: group 1 (what the player's ground / IK / flashlight rays hit).
 * Unlike the starter hub's `world` (filter 0, 2) it also collides with group 1 —
 * otherwise Simulate bodies fall straight through the static floor.
 * Fixed–fixed pairs are skipped by Rapier anyway.
 */
const LEVEL_WORLD_GROUPS = interactionGroups(1, [0, 1, 2, LOOSE_ITEM_GROUP]);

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
  if (object.pickup) {
    return (
      <Suspense fallback={null}>
        <LooseItem id={object.id} url={object.asset!} position={position} rotation={rotation} scale={scale} shell={gpuShell} />
      </Suspense>
    );
  }
  if (object.type === "pointLight") {
    return (
      <group position={position}>
        <LevelPointLight object={object} />
      </group>
    );
  }

  if (object.type === "deformable") {
    // the layer is visual (you sink in); a thin slab at its bottom carries you
    // even where there is no floor under it
    return (
      <>
        <group position={position} scale={scale}>
          <DeformableSurface object={object} />
        </group>
        <RigidBody type="fixed" colliders={false} position={position}>
          <CuboidCollider
            args={[scale[0] / 2, 0.05, scale[2] / 2]}
            position={[0, -0.05, 0]}
            collisionGroups={LEVEL_WORLD_GROUPS}
          />
        </RigidBody>
      </>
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
      collisionGroups={LEVEL_WORLD_GROUPS}
    >
      {visual}
    </RigidBody>
  );
}


/** Flashlight candela at multiplier 1 (with decay 1: ~22 at 4 m, vs ~5 before). */
const FLASHLIGHT_BASE = 90;

export function LevelPlayScene() {
  const level = useLevelEditorStore((s) => s.level);
  const start = level.objects.find((o) => o.type === "playerStart");
  const pickups = useMemo(() => level.objects.filter((o) => o.pickup), [level.objects]);
  const torches = useMemo(() => pickups.filter((o) => o.pickup === "flashlight").map((o) => o.id), [pickups]);
  // A level with a flashlight lying in it starts empty-handed; others keep the torch in hand.
  const pickupIds = useMemo(() => pickups.map((o) => o.id), [pickups]);
  const heldTorch = useCarry((s) => !torches.length || s.held.some((id) => torches.includes(id)));
  const flashlightOn = useLevelEditorStore((s) => s.flashlightOn);
  useFlashlightKey(heldTorch, useLevelEditorStore.getState().toggleFlashlight);
  const sequence = useMemo(() => new PickupSequence(), []);
  useEffect(() => {
    resetCarry();
    return () => {
      sequence.cancel();
      resetCarry();
    };
  }, [sequence]);
  // The torch goes dark while it changes hands, and comes on once it is held.
  const lightOff = useCallback(() => useLevelEditorStore.setState({ flashlightOn: false }), []);
  const onTaken = useCallback(
    (id: string) => torches.includes(id) && useLevelEditorStore.setState({ flashlightOn: true }),
    [torches],
  );
  const env = levelEnvironment(level.environment);
  // a physical light: compensate the world exposure so "darker night" doesn't dim the torch
  const flashlightIntensity =
    (FLASHLIGHT_BASE * (env.flashlightIntensity ?? FLASHLIGHT_DEFAULTS.intensity)) / Math.max(0.05, env.exposure);
  const flashlightRange = env.flashlightRange ?? FLASHLIGHT_DEFAULTS.range;
  const turnDriver = useMemo(() => new TurnInPlaceDriver(), []);
  const character = useLevelEditorStore((s) => s.character);
  const pilot = character === "obrii";
  const [pilotRig, setPilotRig] = useState<ObriiPilotRig | null>(null);

  return (
    <>
      <LevelLighting mode="play" />
      <Physics interpolate gravity={[0, -9.81, 0]} numSolverIterations={8}>
        {/* snowDeformers: these meshes dig into snow / sand */}
        <group userData={{ snowDeformers: true }}>
          {level.objects.map((object) => (
            <PlayObject key={object.id} object={object} />
          ))}
        </group>

        <CharacterController
          // a different rig needs a fresh capsule
          key={character}
          startPosition={spawnFromLevel(level)}
          startModelRotationY={start?.rotation[1] ?? 0}
          gravityScale={3}
          moveSpeed={pilot ? obriiPilotRig.runSpeed : 8}
          walkSpeedMultiplier={pilot ? obriiPilotRig.walkMultiplier : 0.85}
          maxStepHeight={0.32}
          floatHeight={0.4}
          jumpHeight={pilot ? obriiPilotRig.jumpHeight : 2.2}
          {...(pilot && { capsuleHalfHeight: obriiPilotRig.capsuleHalfHeight, capsuleRadius: obriiPilotRig.capsuleRadius })}
          cameraShoulderOffset={flashlightOn ? 0.6 : 0}
          turnToCamera={flashlightOn}
          turnDriver={turnDriver}
          guidedMovement={sequence.drive}
          capsuleCollisionGroups={starterHubCollision.player}
          raycastFilterGroups={[1]}
          raycastMembershipGroup={0}
          renderCharacter={({ modelRef, controllerState }) => (
            <group
              ref={modelRef}
              userData={{ snowDeformers: true }}
              position={[0, pilot ? -obriiPilotRig.centre + 0.005 : sampleHubConfig.modelOffsetY, 0]}
              scale={pilot ? obriiPilotRig.scale : sampleHubConfig.modelScale}
            >
              {pilot ? (
                <ObriiPilotCharacter controllerState={controllerState} onRig={setPilotRig} turnDriver={turnDriver} />
              ) : (
                <StarterHubCharacter controllerState={controllerState} turnDriver={turnDriver} />
              )}
              {/* the lift plays over locomotion, before the feet and the hand-held item */}
              <Suspense fallback={null}>
                <LiftPose sequence={sequence} />
              </Suspense>
              <FootIK
                enabled={controllerState.isGrounded}
                rayGroups={[1]}
              />
              {/* in the air the jump/fall animation owns the arm (aim would cut through the head) */}
              {heldTorch && (
                <Flashlight
                  on={flashlightOn}
                  aim={controllerState.isGrounded}
                  running={pilot ? controllerState.isSprinting : controllerState.isMoving}
                  aimRayGroups={[1]}
                  intensity={flashlightIntensity}
                  distance={flashlightRange}
                  decay={1}
                  angle={0.48}
                />
              )}
              {/* after the IK above: the cape reads the final pose. The pilot trails cables instead. */}
              {!pilot && <Cape />}
            </group>
          )}
        />
        <CarryController items={pickupIds} sequence={sequence} onPick={lightOff} onTaken={onTaken} onThrow={lightOff} />
        {/* world space, after the controller has posed the rig */}
        {pilot && pilotRig && <ObriiPilotCables rig={pilotRig} />}
      </Physics>
    </>
  );
}
