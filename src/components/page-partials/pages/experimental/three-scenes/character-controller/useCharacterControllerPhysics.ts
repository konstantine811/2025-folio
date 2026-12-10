import { RefObject, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { interactionGroups, useAfterPhysicsStep, useBeforePhysicsStep, useRapier } from "@react-three/rapier";
import { Group, MathUtils, Vector3 } from "three";

import useFollowCamera from "@/components/common/hooks/camera/useFollowCamera";
import { useControlStore } from "@/components/common/game-controller/store/control-game-store";
import { getPivotMovingDirection } from "@/utils/game.utils";
import {
  createFallForce,
  createJumpImpulse,
  createMovementVelocity,
} from "@/components/common/game-controller/utils/physics";
import { usePlayerPositionStore } from "@/components/page-partials/pages/experimental/three-scenes/character-controller/physics-world/usePlayerPositionStore";
import { CharacterControllerState } from "./store/character-controller-store";
import { EntityType } from "./ecs";
import { recoverBelowFloor } from "./physics/ground-support";
import { floatSupport, sampleGroundLine } from "./physics/float-support";
import { createRayCaster, FLAT_NORMAL_Y, isWalkable } from "./physics/ray-cast";
import { findStepUp, probeGround } from "./physics/classic-ground";
import { VisualStepSmoother } from "./physics/visual-step-smoother";

/**
 * Grounded move blend rate. Tuned so at 60 FPS ≈ old fixed `smoothing = 0.25`:
 * `1 - Math.exp(-MOVE_SMOOTH_RATE / 60) ≈ 0.25`.
 * At lower FPS each frame blends harder toward target speed (FPS-independent feel).
 */
const MOVE_SMOOTH_RATE = -60 * Math.log(0.75);
const GROUND_BRAKE_RATE = 14;
const MOVE_ANIM_SPEED_THRESHOLD = 0.42;
/** Vertical speed below which a grounded body is not "rising" (jump checks). */
const RISING_VY = 0.2;

type UseCharacterControllerPhysicsParams = {
  playerRef: RefObject<EntityType | null>;
  modelRef: RefObject<Group | null>;

  capsuleHalfHeight: number;
  capsuleRadius: number;
  minimumGroundY?: number;

  /** Rapier collision group membership for ground/wall raycasts. Default: 0 */
  raycastMembershipGroup?: number;
  /** Rapier groups ground/wall rays may hit. Default: [1, 2] */
  raycastFilterGroups?: readonly number[];

  /** Initial visual Y rotation for modelRef (radians). Default: 0 */
  startModelRotationY?: number;

  /**
   * Treat character as grounded for this many physics frames after mount.
   * Avoids FallingIdle flash and ground-snap jitter on Play.
   */
  spawnGroundGraceFrames?: number;

  /** When false, pivot still tracks the player but camera is driven externally. */
  manageCamera?: boolean;
  cameraMode?: "third-person" | "first-person";

  moveSpeed?: number;
  /** Multiplier applied when not holding sprint. Default 0.35. */
  walkSpeedMultiplier?: number;
  jumpForce?: number;
  /** Jump apex height in metres (mass-independent). Overrides jumpForce. */
  jumpHeight?: number;
  jumpStartDelay?: number;
  movingJumpStartDelay?: number;
  airControl?: number;
  /** Downward gap correction and fall impulse while grounded. Default true. */
  groundSnapEnabled?: boolean;
  /** Highest ledge (m) the character steps onto while walking. 0 disables. Default 0.45. */
  maxStepHeight?: number;
  /** Group between the rigid body and the model, used to ease step teleports visually. */
  stepSmoothRef?: RefObject<Group | null>;
  /**
   * > 0 enables the floating capsule: the collider starts this far above the
   * feet and a spring holds the height from ground rays. Stairs and steps lower
   * than this become a smooth climb (no step-up teleports). Must match the
   * collider set up in CharacterController. Default 0 (classic).
   */
  floatHeight?: number;
};

export function useCharacterControllerPhysics({
  playerRef,
  modelRef,
  capsuleHalfHeight,
  capsuleRadius,
  minimumGroundY,
  raycastMembershipGroup = 0,
  raycastFilterGroups = [1, 2],
  startModelRotationY = 0,
  spawnGroundGraceFrames = 20,
  manageCamera = true,
  cameraMode = "third-person",
  moveSpeed = 9,
  walkSpeedMultiplier = 0.35,
  jumpForce = 2.5,
  jumpHeight,
  jumpStartDelay = 0,
  movingJumpStartDelay = jumpStartDelay,
  airControl = 0.75,
  groundSnapEnabled = true,
  maxStepHeight = 0.45,
  stepSmoothRef,
  floatHeight = 0,
}: UseCharacterControllerPhysicsParams) {
  const floating = floatHeight > 0;
  const supportDistance = capsuleHalfHeight + capsuleRadius;
  const setPlayerPosition = usePlayerPositionStore((s) => s.setPosition);

  const { rapier, world } = useRapier();

  const { forward, backward, rightward, leftward, run, jump } =
    useControlStore();

  const { pivot, followCam, cameraCollisionDetect } = useFollowCamera({
    disableFollowCam: false,
    camInitDis: -5,
    camMaxDis: -7,
    camMinDis: -0.7,
    camUpLimit: 1.5,
    camLowLimit: -1.3,
    camInitDir: { x: 0, y: startModelRotationY },
    camMoveSpeed: 1,
    camZoomSpeed: 1,
    camCollisionOffset: 0.7,
    camCollisionMinDis: -0.15,
    camCollisionSpeedMult: 4,
  });

  const [controllerState, setControllerState] =
    useState<CharacterControllerState>({
      moveSpeed: 0,
      jumpForce: 0,
      airControl: 0,
      isGrounded: true,
      isJumpPreparing: false,
      isMovingJump: false,
      isMoving: false,
      isSprinting: false,
      velocity: { x: 0, y: 0, z: 0 },
    });

  const spawnFrameRef = useRef(0);
  const jumpHeldRef = useRef(false);
  /** True from the jump impulse until landing — only then may vy hide "grounded". */
  const jumpActiveRef = useRef(false);
  const wasGroundedRef = useRef(true);
  /**
   * Classic mode: after a step-up the capsule bottom is on the new step but its
   * center is still over the lower one. Until the center reaches the step (or a
   * timeout) hold the height and don't snap down — otherwise snap and step fight.
   */
  const stepHoldRef = useRef<{ topY: number; time: number } | null>(null);
  /** Blocks repeat step-up teleports while climbing box stairs (hop). */
  const stepUpCooldownRef = useRef(0);
  /** Smoothed walk-speed factor for climbing (1 = flat). */
  const climbFactorRef = useRef(1);
  const movingJumpRef = useRef(false);
  const jumpPreparationRef = useRef<number | null>(null);
  const targetRotation = useRef(startModelRotationY);
  const currentRotation = useRef(startModelRotationY);
  const isMovingRef = useRef(false);

  const pivotPosition = useMemo(() => new Vector3(), []);
  const followCamPosition = useMemo(() => new Vector3(), []);
  const renderBodyPos = useMemo(() => new Vector3(), []);
  const stepSmoother = useMemo(() => new VisualStepSmoother(), []);
  const raycastFilter = useMemo(
    () => interactionGroups(raycastMembershipGroup, [...raycastFilterGroups]),
    [raycastMembershipGroup, raycastFilterGroups],
  );

  /**
   * Render loop: model step smoothing + camera follow.
   */
  useFrame(({ camera }, delta) => {
    if (delta > 1) delta %= 1;
    const body = playerRef.current?.rigidBody;
    if (!body) return;

    const smoothGroup = stepSmoothRef?.current;
    const bodyGroup = smoothGroup?.parent;
    if (smoothGroup && bodyGroup && delta > 0) {
      const v = body.linvel();
      const walking = wasGroundedRef.current && !jumpActiveRef.current && Math.abs(v.y) < 6;
      const offset = stepSmoother.update(
        bodyGroup.getWorldPosition(renderBodyPos).y,
        Math.hypot(v.x, v.z),
        walking,
        delta,
      );
      smoothGroup.position.set(0, offset, 0);
    }

    // Follow the interpolated render transform, not the 60 Hz physics pose.
    if (modelRef.current?.parent) {
      modelRef.current.parent.getWorldPosition(pivotPosition);
    } else {
      const t = body.translation();
      pivotPosition.set(t.x, t.y, t.z);
    }
    pivotPosition.y += capsuleHalfHeight + capsuleRadius / 2;
    pivot.position.lerp(pivotPosition, 1 - Math.exp(-11 * delta));

    if (!manageCamera) return;
    if (cameraMode === "first-person") {
      camera.position.copy(pivotPosition);
      camera.rotation.set(-followCam.rotation.x, pivot.rotation.y + Math.PI, 0, "YXZ");
    } else {
      followCam.getWorldPosition(followCamPosition);
      camera.position.lerp(followCamPosition, 1 - Math.exp(-11 * delta));
      camera.lookAt(pivot.position);
      cameraCollisionDetect(delta);
    }
  });

  useAfterPhysicsStep(() => {
    const body = playerRef.current?.rigidBody;
    if (body && recoverBelowFloor(body, minimumGroundY, capsuleHalfHeight, capsuleRadius)) {
      setPlayerPosition(body.translation());
    }
  });

  /**
   * Physics step: ground → movement → float/step height → jump → publish state.
   */
  useBeforePhysicsStep(() => {
    const body = playerRef.current?.rigidBody;
    if (!body) return;
    recoverBelowFloor(body, minimumGroundY, capsuleHalfHeight, capsuleRadius);
    const delta = world.timestep;
    const pos = body.translation();
    setPlayerPosition(pos);

    const cast = createRayCaster({ rapier, world }, raycastFilter, body);
    const hasMoveInput = forward || backward || leftward || rightward;
    const gravityY = world.gravity.y * body.gravityScale();

    /**
     * 1) Ground
     */
    // long enough to follow the character down a stair step
    const probe = probeGround(cast, pos, Math.max(1.5, supportDistance + maxStepHeight + 0.1));
    const support = probe.center ?? probe.closest;
    let isGrounded =
      !!support &&
      (support.distance <= supportDistance + 0.3 ||
        // walking off a stair step we were standing on a moment ago
        (wasGroundedRef.current &&
          hasMoveInput &&
          !jumpActiveRef.current &&
          body.linvel().y <= 0.5 &&
          support.distance <= supportDistance + maxStepHeight + 0.05));

    // Floating capsule: ground line along the facing direction + spring.
    let floatY: number | null = null;
    let floatHoldVy = 0;
    /** rise/run of the ground along the facing direction (stairs ≈ 0.6–0.9) */
    let groundSlope = 0;
    if (floating) {
      const { ground, fx, fz } = sampleGroundLine(
        cast,
        pos,
        currentRotation.current,
        supportDistance + floatHeight + 0.3,
        floatHeight + 0.05,
      );
      const v0 = body.linvel();
      const result = floatSupport({
        y: pos.y,
        vy: v0.y,
        groundY: ground?.y ?? null,
        supportDistance,
        floatHeight,
        dt: delta,
        gravity: gravityY,
        wasGrounded: wasGroundedRef.current,
        moving: hasMoveInput,
        jumping: jumpActiveRef.current && v0.y > 0,
        slopeVy: ground ? ground.slope * (v0.x * fx + v0.z * fz) : 0,
        solverIterations: world.numSolverIterations,
      });
      isGrounded = result.grounded;
      groundSlope = result.grounded && ground ? ground.slope : 0;
      floatY = result.y;
      floatHoldVy = result.holdVy;
    }
    wasGroundedRef.current = isGrounded;

    let linvel = body.linvel();
    let steppedUp = false;
    if (stepUpCooldownRef.current > 0) stepUpCooldownRef.current -= 1;

    // Classic step hold: keep height until the capsule center is over the new step.
    const stepHold = stepHoldRef.current;
    if (stepHold && !floating) {
      stepHold.time += delta;
      const arrived = (probe.center?.point.y ?? -Infinity) >= stepHold.topY - 0.03;
      if (arrived || stepHold.time > 0.28 || jump || !hasMoveInput) {
        stepHoldRef.current = null;
      } else {
        // Glide over the tread lip without a visible vy kick.
        const antiGravity = -gravityY * delta;
        body.setLinvel({ x: linvel.x, y: Math.min(linvel.y, antiGravity), z: linvel.z }, true);
        linvel = body.linvel();
      }
    }
    const holdingStep = stepHoldRef.current !== null;

    // Walkable slope under the feet (ramps, stairs hulls, terrain)
    const groundNormal = isWalkable(probe.closest) ? probe.closest.normal : null;
    const onSlope = !!groundNormal && groundNormal.y < FLAT_NORMAL_Y;

    const inSpawnGrace = spawnFrameRef.current < spawnGroundGraceFrames;
    spawnFrameRef.current += 1;
    const isGroundedStable = isGrounded || inSpawnGrace;

    if (inSpawnGrace && Math.abs(linvel.y) > 0.02) {
      body.setLinvel({ x: linvel.x, y: 0, z: linvel.z }, true);
      linvel = body.linvel();
    }

    /**
     * 2) Movement state
     */
    const horizontalSpeed = Math.hypot(linvel.x, linvel.z);
    // Hysteresis: a riser contact can zero the speed for a step — keep the clip
    // running while the player still holds a direction.
    const isMoving =
      !inSpawnGrace &&
      (horizontalSpeed > MOVE_ANIM_SPEED_THRESHOLD ||
        (hasMoveInput && isMovingRef.current && isGroundedStable));
    isMovingRef.current = isMoving;
    const isSprinting = isMoving && run && hasMoveInput;

    // Walking (not sprinting) slows down going UP stairs / slopes, like a
    // person does: ~0.55× on typical stairs, untouched on flat and downhill.
    const climbTarget = MathUtils.clamp(1 - 0.55 * Math.max(0, groundSlope), 0.5, 1);
    climbFactorRef.current += (climbTarget - climbFactorRef.current) * (1 - Math.exp(-6 * delta));

    /**
     * 3) Camera-relative movement
     */
    const pivotAngle = getPivotMovingDirection(forward, backward, leftward, rightward, pivot);
    if (pivotAngle !== null) {
      const speed =
        moveSpeed *
        (isGroundedStable ? 1 : airControl) *
        (run ? 1 : walkSpeedMultiplier * climbFactorRef.current);
      const dirX = Math.sin(pivotAngle);
      const dirZ = Math.cos(pivotAngle);

      // Classic step-up: lift the capsule onto a low box step in front.
      if (
        !floating &&
        maxStepHeight > 0 &&
        stepUpCooldownRef.current === 0 &&
        !holdingStep &&
        isGroundedStable &&
        !inSpawnGrace &&
        !jump &&
        linvel.y < 0.35
      ) {
        const step = findStepUp({
          cast,
          pos,
          feetY: pos.y - supportDistance,
          dirX,
          dirZ,
          capsuleRadius,
          supportDistance,
          maxStepHeight,
          horizontalSpeed,
          targetSpeed: speed,
        });
        if (step) {
          body.setTranslation({ x: pos.x, y: pos.y + step.lift, z: pos.z }, true);
          body.setLinvel({ x: dirX * speed, y: Math.max(0, linvel.y), z: dirZ * speed }, true);
          linvel = body.linvel();
          steppedUp = true;
          stepUpCooldownRef.current = 14;
          stepHoldRef.current = { topY: step.topY, time: 0 };
        }
      }

      // A walkable slope in front is not a wall — walk up it.
      const wallRay = cast(pos, { x: dirX, y: 0, z: dirZ }, capsuleRadius * 1.2);
      const wallHit = !!wallRay && !isWalkable(wallRay);

      const velocity = wallHit
        ? createMovementVelocity(0, 0, 0, linvel.y)
        : createMovementVelocity(dirX, dirZ, speed, linvel.y);
      if (!wallHit && isGroundedStable) {
        // Cap so a single hitch (~<20 FPS frame) doesn't snap velocity.
        const smoothing = 1 - Math.exp(-MOVE_SMOOTH_RATE * Math.min(delta, 1 / 20));
        velocity.x = velocity.x * smoothing + linvel.x * (1 - smoothing);
        velocity.z = velocity.z * smoothing + linvel.z * (1 - smoothing);

        // Classic: pick vy so velocity stays tangent to the ground (up a ramp,
        // glued to it going down). Not while jumping.
        if (!floating && onSlope && groundNormal && !jump && linvel.y < 1) {
          velocity.y =
            -(groundNormal.x * velocity.x + groundNormal.z * velocity.z) / groundNormal.y;
        }
      }
      body.setLinvel(velocity, true);
      targetRotation.current = pivotAngle;
    } else {
      const keep = isGroundedStable
        ? Math.exp(-GROUND_BRAKE_RATE * Math.min(delta, 1 / 20))
        : 0.92;
      body.setLinvel({ x: linvel.x * keep, y: linvel.y, z: linvel.z * keep }, true);
    }

    /**
     * 4) Floating capsule: the spring places the height while grounded; the
     * step itself adds no vertical motion (gravity cancelled).
     */
    const floatHeld = floating && floatY !== null;
    if (floatHeld) {
      const p = body.translation();
      body.setTranslation({ x: p.x, y: floatY!, z: p.z }, true);
      const v = body.linvel();
      body.setLinvel({ x: v.x, y: floatHoldVy, z: v.z }, true);
      linvel = body.linvel();
    }

    // Smooth model rotation
    currentRotation.current = MathUtils.lerp(currentRotation.current, targetRotation.current, 0.2);
    if (modelRef.current) modelRef.current.rotation.y = currentRotation.current;

    /**
     * 5) Jump
     */
    // While the float spring holds the body, linvel.y is its gravity-cancelling
    // hold velocity (≈ +0.28), not real rising — treat it as 0 for the checks
    // below (otherwise the jump never fires and a landing never ends the jump).
    let tookOff = false;
    const notRising = () => (floatHeld && !tookOff ? 0 : linvel.y) <= RISING_VY;

    if (isGroundedStable && notRising() && jumpPreparationRef.current === null) {
      movingJumpRef.current = false;
    }
    const jumpPressed = jump && !jumpHeldRef.current;
    jumpHeldRef.current = jump;
    if (jumpPreparationRef.current !== null) {
      // Leaving a ledge during anticipation cancels the queued jump.
      jumpPreparationRef.current = isGroundedStable
        ? Math.max(0, jumpPreparationRef.current - delta)
        : null;
    } else if (jumpPressed && isGroundedStable && !inSpawnGrace && notRising()) {
      // Latch the takeoff mode; releasing movement midair must not start a crouch.
      const movingJump = hasMoveInput && horizontalSpeed > 0.25;
      movingJumpRef.current = movingJump;
      jumpPreparationRef.current = Math.max(0, movingJump ? movingJumpStartDelay : jumpStartDelay);
    }

    if (jumpPreparationRef.current !== null && jumpPreparationRef.current <= 1e-6) {
      jumpPreparationRef.current = null;
      if (jumpHeight !== undefined && jumpHeight > 0) {
        // v = √(2gh): the same apex for any collider mass / float height
        const vy = Math.sqrt(2 * Math.abs(gravityY) * jumpHeight);
        body.setLinvel({ x: linvel.x, y: vy, z: linvel.z }, true);
      } else {
        body.setLinvel({ x: linvel.x, y: 0, z: linvel.z }, true);
        body.applyImpulse(createJumpImpulse(jumpForce, { y: linvel.y }), true);
      }
      jumpActiveRef.current = true;
      tookOff = true;
      // Publish takeoff in the same step so the jump clip continues uninterrupted.
      linvel = body.linvel();
    }

    /**
     * 6) Classic ground snap
     */
    if (
      groundSnapEnabled &&
      !floating &&
      !steppedUp &&
      !holdingStep &&
      stepUpCooldownRef.current === 0 &&
      isGroundedStable &&
      !jump &&
      !inSpawnGrace &&
      linvel.y <= 0
    ) {
      if (linvel.y < -0.12 && !(onSlope && hasMoveInput) && horizontalSpeed < 0.35) {
        body.applyImpulse(createFallForce(0.5), true);
      }
      // snap to the ground right under the center (stairs down: next lower step)
      const snap = probe.center ?? probe.closest;
      if (snap) {
        const targetY = snap.point.y + supportDistance;
        // Only correct a real air gap on the way down — not micro float every frame.
        const gap = pos.y - targetY;
        const maxSnap = hasMoveInput ? Math.max(0.22, maxStepHeight + 0.03) : 0.22;
        const minGap = hasMoveInput ? 0.1 : 0.07;
        if (gap > minGap && gap < maxSnap && linvel.y <= 0.04) {
          body.setTranslation({ x: pos.x, y: targetY, z: pos.z }, true);
        }
      }
    }

    /**
     * 7) Publish state
     */
    if (jumpActiveRef.current && isGrounded && notRising() && jumpPreparationRef.current === null) {
      jumpActiveRef.current = false;
    }
    // Upward speed means "airborne" only after a jump — walking up a slope or
    // over a stair edge also has vy > 0 and must keep the walk/run clip.
    const isGroundedPublished = isGroundedStable && (notRising() || !jumpActiveRef.current);
    const isJumpPreparing = jumpPreparationRef.current !== null;
    // quantized so React re-renders only on real changes
    const animTimeScale = run ? 1 : Math.round(climbFactorRef.current * 20) / 20;

    setControllerState((prev) => {
      const needsVelocity =
        !isGroundedPublished ||
        isJumpPreparing ||
        Math.abs(prev.velocity.y - linvel.y) > 0.12 ||
        Math.abs(linvel.y) > 0.25;

      if (
        prev.isGrounded === isGroundedPublished &&
        prev.isMoving === isMoving &&
        prev.isSprinting === isSprinting &&
        prev.isJumpPreparing === isJumpPreparing &&
        prev.isMovingJump === movingJumpRef.current &&
        (prev.animTimeScale ?? 1) === animTimeScale &&
        !needsVelocity
      ) {
        return prev;
      }

      return {
        moveSpeed,
        jumpForce,
        airControl,
        isGrounded: isGroundedPublished,
        isJumpPreparing,
        isMovingJump: movingJumpRef.current,
        isMoving,
        isSprinting,
        animTimeScale,
        velocity: linvel,
      };
    });
  });

  return {
    controllerState,
  };
}
