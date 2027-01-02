import { CapsuleCollider, RigidBody, useRapier } from "@react-three/rapier";
import { ReactNode, useMemo, useRef } from "react";
import { Group } from "three";

import { useCharacterControllerPhysics, type Carried, type FollowCameraConstraint, type FollowCameraStart, type GuidedMovement } from "../useCharacterControllerPhysics";
import { capsuleVolume } from "../physics/float-support";
import { Component, Entity, EntityType } from "../ecs";
import { WeaponSensor } from "../character-attachment/weapon-sensor";
import type { TurnInPlaceDriver } from "../character-animation/turn-in-place";
import type { Hang } from "../parkour/hang";
import type { Landing } from "../parkour/landing";
import type { Leap } from "../parkour/leap";
import type { ParkourFlow } from "../parkour/flow";
import type { Gait } from "../character-animation/gait";
import type { Traversal } from "../parkour/traversal";
import type { Stance } from "../stance/stance";
import { CharacterRenderProps } from "../store/character-controller-store";

const DEFAULT_CAPSULE_HALF_HEIGHT = 0.8;
const DEFAULT_CAPSULE_RADIUS = 0.4;

type CharacterControllerProps = {
  startPosition?: [number, number, number];
  modelPosition?: [number, number, number];
  modelScale?: number;

  /** Rapier capsule half-height (cylinder section). Default: 0.8 */
  capsuleHalfHeight?: number;
  /** Rapier capsule radius. Default: 0.4 */
  capsuleRadius?: number;

  hasWeaponSensor?: boolean;

  /** Rapier collision groups for the player capsule (from interactionGroups). */
  capsuleCollisionGroups?: number;
  /** Groups ground/wall raycasts may hit. Default: [1, 2] */
  raycastFilterGroups?: readonly number[];
  /** Rapier membership group for ground/wall raycasts. Default: 0 */
  raycastMembershipGroup?: number;

  /** Initial visual Y rotation for modelRef (radians). Default: 0 */
  startModelRotationY?: number;

  /** When false, external code drives the main camera during play. */
  manageCamera?: boolean;
  cameraMode?: "third-person" | "first-person";
  cameraStart?: FollowCameraStart;
  /** Optional Rapier scenery query for third-person wall and door clearance. */
  cameraCollisionGroups?: number;
  constrainCamera?: FollowCameraConstraint;
  guidedMovement?: GuidedMovement;

  /** Optional ground plane safety net, scoped to flat levels. */
  minimumGroundY?: number;
  gravityScale?: number;
  moveSpeed?: number;
  walkSpeedMultiplier?: number;
  /** Seconds to brake from cruising speed before a wall. Zero retains the short wall ray. */
  wallBrakeTime?: number;
  jumpForce?: number;
  /** Jump apex height in metres (mass-independent). Overrides jumpForce. */
  jumpHeight?: number;
  /** Third-person camera shift to the right (m), e.g. over the shoulder while aiming. */
  cameraShoulderOffset?: number;
  cameraTargetDrop?: number;
  /** True turns in place beyond a threshold. "always" also faces the view while strafing. */
  turnToCamera?: boolean | "always";
  /** At a walk the body faces the camera and steps sideways and back. */
  strafe?: boolean;
  /** Animated turn in place (see TurnInPlaceDriver). */
  turnDriver?: TurnInPlaceDriver;
  /** Recorded ways over an obstacle (see Traversal). Needs TraversalPose on the model. */
  traversal?: Traversal;
  /** Hanging on edges, and falls from a height. Each needs its RecordedPose on the model. */
  hang?: Hang;
  carried?: Carried;
  landing?: Landing;
  leap?: Leap;
  flow?: ParkourFlow;
  /** Recorded starts, stops and turns back. */
  gait?: Gait;
  /** A storm the body walks against (see StormWalk). */
  weather?: Parameters<typeof useCharacterControllerPhysics>[0]["weather"];
  /** Kneeling and lying down (see Stance). Needs the same stance in RiflePose. */
  stance?: Stance;
  /** Seconds of anticipation animation before the takeoff impulse. */
  jumpStartDelay?: number;
  /** Optional anticipation override for jumps initiated while moving. */
  movingJumpStartDelay?: number;
  airControl?: number;
  groundSnapEnabled?: boolean;
  /** Highest ledge (m) the character walks up without jumping — stairs. Default 0.45. */
  maxStepHeight?: number;
  /**
   * Floating capsule (m): the collider bottom sits this far above the feet and
   * a spring holds the height — smooth stairs/slopes. 0 = classic. Try 0.4.
   */
  floatHeight?: number;
  friction?: number;
  linearDamping?: number;

  renderCharacter: (props: CharacterRenderProps) => ReactNode;
};

export function CharacterController({
  startPosition = [0, 6, 1],
  capsuleHalfHeight = DEFAULT_CAPSULE_HALF_HEIGHT,
  capsuleRadius = DEFAULT_CAPSULE_RADIUS,
  hasWeaponSensor = false,
  capsuleCollisionGroups,
  raycastFilterGroups,
  raycastMembershipGroup,
  startModelRotationY = 0,
  manageCamera = true,
  cameraMode = "third-person",
  cameraStart,
  cameraCollisionGroups,
  constrainCamera,
  guidedMovement,
  minimumGroundY,
  gravityScale = 3,
  moveSpeed,
  walkSpeedMultiplier,
  wallBrakeTime,
  jumpForce,
  jumpHeight,
  cameraShoulderOffset,
  cameraTargetDrop,
  turnToCamera,
  strafe,
  turnDriver,
  traversal,
  hang,
  carried,
  landing,
  leap,
  flow,
  gait,
  weather,
  stance,
  jumpStartDelay,
  movingJumpStartDelay,
  airControl,
  groundSnapEnabled,
  maxStepHeight,
  floatHeight = 0,
  friction = 0.5,
  linearDamping = 1,
  renderCharacter,
}: CharacterControllerProps) {
  const playerRef = useRef<EntityType>(null);
  const modelRef = useRef<Group>(null);
  const weaponAttachmentRef = useRef<Group>(null);
  /** Eases the visual model after step-up / step-down teleports of the capsule. */
  const stepSmoothRef = useRef<Group>(null);
  // Rapier reapplies transforms when userData changes. A fresh object on each
  // controller-state render rewinds physics to the interpolated visual position.
  const rigidBodyUserData = useMemo(
    () => ({ camExcludeCollision: true, type: "player" }),
    [],
  );

  const { controllerState } = useCharacterControllerPhysics({
    playerRef,
    modelRef,
    capsuleHalfHeight,
    capsuleRadius,
    minimumGroundY,
    raycastMembershipGroup,
    raycastFilterGroups,
    startModelRotationY,
    manageCamera,
    cameraMode,
    cameraStart,
    cameraCollisionGroups,
    constrainCamera,
    guidedMovement,
    moveSpeed,
    walkSpeedMultiplier,
    wallBrakeTime,
    jumpForce,
    jumpHeight,
    cameraShoulderOffset,
    cameraTargetDrop,
    turnToCamera,
    strafe,
    turnDriver,
    traversal,
    hang,
    carried,
    landing,
    leap,
    flow,
    gait,
    weather,
    stance,
    jumpStartDelay,
    movingJumpStartDelay,
    airControl,
    groundSnapEnabled,
    maxStepHeight,
    stepSmoothRef,
    floatHeight,
  });
  // Floating: same top, bottom raised by floatHeight (radius kept)
  const { rapier } = useRapier();
  const colliderHalfHeight = Math.max(0.05, capsuleHalfHeight - floatHeight / 2);
  const colliderOffsetY = floatHeight / 2;
  // Rapier derives mass from collider volume: keep it equal to the classic
  // capsule, otherwise the same jump impulse throws a lighter body higher.
  const colliderDensity =
    capsuleVolume(capsuleHalfHeight, capsuleRadius) /
    capsuleVolume(colliderHalfHeight, capsuleRadius);
  return (
    <>
      <Entity isPlayer ref={playerRef}>
        <Component name="rigidBody">
          <RigidBody
            colliders={false}
            mass={10}
            position={startPosition}
            enabledRotations={[false, false, false]}
            lockRotations
            gravityScale={gravityScale}
            friction={friction}
            linearDamping={linearDamping}
            angularDamping={1}
            restitution={0}
            ccd={true}
            type="dynamic"
            userData={rigidBodyUserData}
          >
            <CapsuleCollider
              args={[colliderHalfHeight, capsuleRadius]}
              position={[0, colliderOffsetY, 0]}
              density={colliderDensity}
              // A frictionless floating capsule must slide off a lip even
              // when the block has friction (Rapier averages by default).
              {...(floatHeight > 0 && friction === 0 && {
                friction: 0, frictionCombineRule: rapier.CoefficientCombineRule.Min,
              })}
              collisionGroups={capsuleCollisionGroups}
            />

            <group ref={stepSmoothRef}>
              {renderCharacter({
                modelRef,
                weaponAttachmentRef,
                controllerState,
              })}
            </group>
          </RigidBody>
        </Component>
      </Entity>

      <WeaponSensor
        enabled={hasWeaponSensor}
        weaponAttachmentRef={weaponAttachmentRef}
        position={[0.6, 1.05, 0.68]}
        size={[0.6, 0.07, 0.07]}
        collisionGroups={[2]}
      />
    </>
  );
}
