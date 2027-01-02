import { RefObject, useMemo, useRef, useState } from "react";
import { useFrame, type Camera } from "@react-three/fiber";
import { interactionGroups, useAfterPhysicsStep, useBeforePhysicsStep, useRapier } from "@react-three/rapier";
import { Group, MathUtils, Vector3, type Object3D } from "three";

import useFollowCamera from "@/components/common/hooks/camera/useFollowCamera";
import { useControlStore } from "@/components/common/game-controller/store/control-game-store";
import { getPivotMovingDirection } from "@/utils/game.utils";
import {
  createFallForce,
  createJumpImpulse,
  createMovementVelocity,
} from "@/components/common/game-controller/utils/physics";
import { playerIntent, usePlayerPositionStore } from "@/components/page-partials/pages/experimental/three-scenes/character-controller/physics-world/usePlayerPositionStore";
import { CharacterControllerState } from "./store/character-controller-store";
import { EntityType } from "./ecs";
import { recoverBelowFloor } from "./physics/ground-support";
import { cameraClearance } from "./physics/camera-clearance";
import { floatSupport, sampleGroundLine } from "./physics/float-support";
import { PlatformRise, platformOf } from "./physics/platform";
import { brakeAtWall, castFromBelow, createRayCaster, FLAT_NORMAL_Y, isWalkable, slideAlongSteep } from "./physics/ray-cast";
import { findStepUp, probeGround } from "./physics/classic-ground";
import { VisualStepSmoother } from "./physics/visual-step-smoother";
import type { TurnInPlaceDriver } from "./character-animation/turn-in-place";
import type { Hang } from "./parkour/hang";
import type { Landing } from "./parkour/landing";
import type { Leap } from "./parkour/leap";
import type { ParkourFlow } from "./parkour/flow";
import type { Gait } from "./character-animation/gait";
import type { Traversal } from "./parkour/traversal";
import { PRONE_TURN, type Stance } from "./stance/stance";

/**
 * Grounded move blend rate. Tuned so at 60 FPS ≈ old fixed `smoothing = 0.25`:
 * `1 - Math.exp(-MOVE_SMOOTH_RATE / 60) ≈ 0.25`.
 * At lower FPS each frame blends harder toward target speed (FPS-independent feel).
 */
const MOVE_SMOOTH_RATE = -60 * Math.log(0.75);
const GROUND_BRAKE_RATE = 14;
const MOVE_ANIM_SPEED_THRESHOLD = 0.42;
const STOP_SPEED = 0.2;
/** Vertical speed below which a grounded body is not "rising" (jump checks). */
const RISING_VY = 0.2;
/** Aiming while standing: turn to the camera past this angle (rad). */
const TURN_TO_CAMERA_DEADZONE = MathUtils.degToRad(30);
/** Turn in place: eased (1/s) and capped (rad/s), instead of the walk snap. */
const TURN_IN_PLACE_RATE = 7;
const TURN_IN_PLACE_MAX_SPEED = MathUtils.degToRad(260);
/**
 * Animated turn: starts later than the eased one so each turn is a real step,
 * not a 30° shuffle at triple speed while the camera keeps sweeping.
 */
const ANIM_TURN_DEADZONE = MathUtils.degToRad(55);

/** Up and down from level with the ground, lying (rad). */
const PRONE_LOOK = MathUtils.degToRad(30);

/** A scene can resolve the requested orbit itself instead of the follow spring. */
/** `pivot` carries the orbit yaw (rotation.y), for a constraint that hands the view back facing a chosen way. */
export type FollowCameraConstraint = (camera: Camera, target: Vector3, delta: number, pivot: Object3D) => void;
export type FollowCameraStart = { snap?: boolean; distance?: number; onReady?: () => void };

/** Optional short world-space interaction, still using the player's dynamic capsule. */
export type GuidedMovement = (
  position: { x: number; z: number }, yaw: number, grounded: boolean, dt: number,
) => { vx: number; vz: number; facing: number } | undefined;

/** The middle of the capsule and its facing while something else moves the body. Nothing when it is free. Gets the facing it has now. */
export type Carried = (yaw: number) => { x: number; y: number; z: number; yaw: number; walking: boolean } | undefined;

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
  cameraStart?: FollowCameraStart;
  cameraCollisionGroups?: number;
  constrainCamera?: FollowCameraConstraint;
  guidedMovement?: GuidedMovement;

  moveSpeed?: number;
  /** Multiplier applied when not holding sprint. Default 0.35. */
  walkSpeedMultiplier?: number;
  wallBrakeTime?: number;
  jumpForce?: number;
  /** Jump apex height in metres (mass-independent). Overrides jumpForce. */
  jumpHeight?: number;
  /** Third-person camera shift to the right (m), smoothed — over the shoulder. */
  cameraShoulderOffset?: number;
  cameraTargetDrop?: number;
  /**
   * Aiming: while standing, turn the character to face the camera once it
   * looks more than TURN_TO_CAMERA_DEADZONE away (moving still faces the
   * movement direction). "always" follows the view during movement too.
   */
  turnToCamera?: boolean | "always";
  /** At a walk the body keeps facing the camera and steps sideways and back. A run turns it. */
  strafe?: boolean;
  /**
   * Turn in place with an animation: the controller asks, the animator plays
   * a turn clip and reports its root yaw, which the model follows exactly.
   * Without it (or if the animator never answers) the turn is just eased.
   */
  turnDriver?: TurnInPlaceDriver;
  /** Recorded ways over an obstacle, tried on the jump key before a plain jump. */
  traversal?: Traversal;
  /** Hanging on an edge that is too high for those, from the ground or in the air. */
  hang?: Hang;
  /** A seat in something that drives. */
  carried?: Carried;
  /** A roll or a heavy landing after a fall. */
  landing?: Landing;
  /** From one block to the next over a gap, tried before everything else on the jump key. */
  leap?: Leap;
  flow?: ParkourFlow;
  /** Recorded starts, stops and turns back. */
  gait?: Gait;
  /** A storm: share of the pace left on that course, and whether it lets the body run. */
  weather?: { heavy: boolean; pace: (yaw: number, run: boolean) => number };
  /** Kneeling and lying down: the capsule, the pace and the height of the camera. */
  stance?: Stance;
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

/** Seconds without ray support before the character counts as airborne. */
const FOOTING_GRACE = 0.18;
/** A press of the jump key in the air looks for an edge this long (s). */
const CATCH_TIME = 0.35;
/** Falling faster than this (m/s) is airborne at once, whatever the grace. */
const FALLING_VY = -3;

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
  cameraStart,
  cameraCollisionGroups,
  constrainCamera,
  guidedMovement,
  moveSpeed = 9,
  walkSpeedMultiplier = 0.35,
  wallBrakeTime = 0,
  jumpForce = 2.5,
  jumpHeight,
  cameraShoulderOffset = 0,
  cameraTargetDrop = 0,
  turnToCamera = false,
  strafe = false,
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
  jumpStartDelay = 0,
  movingJumpStartDelay = jumpStartDelay,
  airControl = 0.75,
  groundSnapEnabled = true,
  maxStepHeight = 0.45,
  stepSmoothRef,
  floatHeight = 0,
}: UseCharacterControllerPhysicsParams) {
  const floating = floatHeight > 0;
  const brakeAtWalls = wallBrakeTime > 0;
  const supportDistance = capsuleHalfHeight + capsuleRadius;
  const setPlayerPosition = usePlayerPositionStore((s) => s.setPosition);

  const { rapier, world, rigidBodyStates } = useRapier();
  const resolveCamera = useMemo(() => cameraCollisionGroups === undefined ? undefined :
    cameraClearance({ rapier, world }, cameraCollisionGroups), [rapier, world, cameraCollisionGroups]);

  const { pivot, followCam, cameraCollisionDetect } = useFollowCamera({
    disableFollowCam: false,
    camInitDis: -(cameraStart?.distance ?? 5),
    camMaxDis: -7,
    camMinDis: -0.7,
    camUpLimit: 1.5,
    camLowLimit: -1.3,
    camInitDir: { x: flow?.retry ? .16 : 0, y: startModelRotationY },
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
  const runHeldRef = useRef(false);
  /** Seconds left to catch an edge in the air. Holding the key goes on asking. */
  const catchRef = useRef(0);
  /** True from the jump impulse until landing — only then may vy hide "grounded". */
  const jumpActiveRef = useRef(false);
  const wasGroundedRef = useRef(true);
  /** The platform underfoot when it moves by itself, such as a lift. */
  const platformRef = useRef<Object3D | null>(null);
  /** seconds spent "in the air" without actually falling (see `resting`) */
  const restTimeRef = useRef(0);
  /** seconds since the ground rays last found support (see `FOOTING_GRACE`) */
  const looseTimeRef = useRef(0);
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
  /** Standing turn toward the camera in progress (smoother than walking turns). */
  /** A lying body crawls backwards. Decided when the key goes down. */
  const feetFirst = useRef<boolean | undefined>(undefined);
  const turningInPlaceRef = useRef(false);
  /** Animated turn in progress: facing when it began (null = none). */
  const animTurnRef = useRef<{ from: number } | null>(null);
  const isMovingRef = useRef(false);
  const seatedRef = useRef(false);
  const wasSprinting = useRef(false);

  const pivotPosition = useMemo(() => new Vector3(), []);
  const followCamPosition = useMemo(() => new Vector3(), []);
  const shoulderShift = useMemo(() => new Vector3(), []);
  const lookTarget = useMemo(() => new Vector3(), []);
  const shoulderRef = useRef(0);
  const dropRef = useRef(0);
  const cameraStarted = useRef(false);
  const renderBodyPos = useMemo(() => new Vector3(), []);
  const stepSmoother = useMemo(() => new VisualStepSmoother(), []);
  const platformRise = useMemo(() => new PlatformRise(), []);
  const raycastFilter = useMemo(
    () => interactionGroups(raycastMembershipGroup, [...raycastFilterGroups]),
    [raycastMembershipGroup, raycastFilterGroups],
  );

  /**
   * Render loop: model step smoothing + camera follow. Continuous aim
   * needs the final camera before the character samples its crosshair ray.
   */
  useFrame(({ camera }, delta) => {
    if (delta > 1) delta %= 1;
    const body = playerRef.current?.rigidBody;
    if (!body) return;

    const rise = platformRise.update(platformRef.current);
    const smoothGroup = stepSmoothRef?.current;
    const bodyGroup = smoothGroup?.parent;
    if (smoothGroup && bodyGroup && delta > 0) {
      const v = body.linvel();
      const walking = wasGroundedRef.current && !jumpActiveRef.current && !traversal?.active && !hang?.active && !leap?.active && !flow?.active && Math.abs(v.y) < 6;
      const offset = stepSmoother.update(
        bodyGroup.getWorldPosition(renderBodyPos).y,
        Math.hypot(v.x, v.z),
        walking,
        delta,
        rise,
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
    pivotPosition.y += capsuleHalfHeight + capsuleRadius / 2 - (stance?.low ? stance.drop : flow?.drop ?? 0);
    // Lying on the chest the head only goes so far back.
    if (stance?.isProne) followCam.rotation.x = MathUtils.clamp(followCam.rotation.x, -PRONE_LOOK, PRONE_LOOK);
    // Level Kit reuses an arbitrary editor camera, sometimes far from spawn.
    // Wait for the orbit to be attached before handing off the first frame.
    if (cameraStart && !followCam.parent) return;
    const snap = !cameraStarted.current && cameraStart?.snap;
    const follow = snap ? 1 : 1 - Math.exp(-11 * delta);
    // The view rides a lift with the pilot. Trailing it, the picture would jump
    // whenever a frame takes longer.
    pivot.position.y += rise;
    pivot.position.lerp(pivotPosition, follow);

    if (!manageCamera) return;
    if (cameraMode === "first-person") {
      camera.position.copy(pivotPosition);
      camera.rotation.set(-followCam.rotation.x, pivot.rotation.y + Math.PI, 0, "YXZ");
    } else {
      followCam.getWorldPosition(followCamPosition);
      if (flow && !constrainCamera) {
        followCamPosition.lerp(pivot.position, -.04 * flow.pull);
        if (flow.drop > 0) {
          followCamPosition.y = MathUtils.lerp(followCamPosition.y, pivot.position.y, MathUtils.smoothstep(flow.drop, 0, .74));
        }
      }
      // over-the-shoulder: slide camera and look target along the camera's right
      shoulderRef.current += (cameraShoulderOffset - shoulderRef.current) * (snap ? 1 : 1 - Math.exp(-6 * delta));
      shoulderShift.subVectors(pivot.position, followCamPosition).setY(0);
      if (shoulderShift.lengthSq() > 1e-6) {
        shoulderShift.normalize().set(-shoulderShift.z, 0, shoulderShift.x).multiplyScalar(shoulderRef.current);
      } else shoulderShift.set(0, 0, 0);
      followCamPosition.add(shoulderShift);
      lookTarget.copy(pivot.position).add(shoulderShift);
      dropRef.current += (cameraTargetDrop - dropRef.current) * (1 - Math.exp(-3 * delta));
      lookTarget.y -= dropRef.current;
      if (constrainCamera || resolveCamera) {
        // Start from the requested zoom every frame. A collision may shorten
        // the rendered view, but must never feed back into the next orbit.
        camera.position.copy(followCamPosition);
        constrainCamera?.(camera, lookTarget, delta, pivot);
        resolveCamera?.(pivotPosition, lookTarget, camera.position, delta);
      } else {
        camera.position.lerp(followCamPosition, follow);
      }
      camera.lookAt(lookTarget);
      if (flow && !constrainCamera) camera.rotateZ(flow.roll);
      if (!constrainCamera && !resolveCamera) cameraCollisionDetect(delta);
    }
    if (!cameraStarted.current) {
      cameraStarted.current = true;
      cameraStart?.onReady?.();
    }
  }, turnToCamera === "always" ? -1 : 0);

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
    // Read input here instead of subscribing, so key presses and clicks do not
    // re-render the controller, the character, the torch and the cape.
    const controls = useControlStore.getState();
    const { forward, backward, rightward, leftward } = controls;
    const delta = world.timestep;
    const pos = body.translation();
    const retry = flow?.retry?.(pos, wasGroundedRef.current && !flow.active && !leap?.active && !traversal?.active && !hang?.active, flow.retryRequested);
    if (retry) {
      flow?.cancel();
      hang?.cancel();
      traversal?.cancel();
      leap?.cancel();
      landing?.cancel();
      gait?.cancel();
      stance?.reset();
      body.setTranslation(retry, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      landing?.settle(retry.y);
      pivot.rotation.y = currentRotation.current = targetRotation.current = retry.yaw;
      cameraStarted.current = false;
      jumpPreparationRef.current = platformRef.current = null;
      jumpActiveRef.current = wasGroundedRef.current = false;
      jumpHeldRef.current = controls.jump;
      looseTimeRef.current = restTimeRef.current = catchRef.current = 0;
      return;
    }
    setPlayerPosition(pos);
    const seat = carried?.(currentRotation.current);
    if (!!seat !== seatedRef.current) {
      seatedRef.current = !!seat;
      for (let i = 0; i < body.numColliders(); i++) body.collider(i).setSensor(!!seat);
      for (const move of [flow, hang, traversal, leap, landing, gait]) move?.cancel();
      stance?.reset();
    }
    if (seat) {
      body.setTranslation(seat, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      landing?.settle(seat.y);
      currentRotation.current = targetRotation.current = seat.yaw;
      if (modelRef.current) modelRef.current.rotation.y = seat.yaw;
      playerIntent.x = playerIntent.z = 0;
      jumpActiveRef.current = isMovingRef.current = wasSprinting.current = false;
      jumpPreparationRef.current = platformRef.current = null;
      jumpHeldRef.current = controls.jump;
      wasGroundedRef.current = true;
      looseTimeRef.current = restTimeRef.current = catchRef.current = 0;
      const { walking } = seat;
      setControllerState(prev => prev.isGrounded && !prev.isSprinting && prev.isMoving === walking && !!prev.isTraversing === !walking ? prev : {
        ...prev, isGrounded: true, isJumpPreparing: false, isMovingJump: false, isMoving: walking,
        isSprinting: false, isTraversing: !walking, velocity: { x: 0, y: 0, z: 0 },
      });
      return;
    }
    const along = forward || backward;
    if (hang?.active || traversal?.active || leap?.active) {
      flow?.rest(leap?.active && controls.run && along ? body.linvel() : undefined);
    }

    // Out of reach it seemed, but the hands got there after all.
    const stretching = leap?.stretching;
    if (stretching !== undefined && hang) {
      const query = { physics: { rapier, world }, filter: raycastFilter, body, at: pos, support: supportDistance };
      if (hang.catches(query, stretching)) {
        leap!.cancel();
        hang.begin(query, { yaw: stretching, speed: 0, air: true });
      }
    }
    if (hang?.active) {
      // Left and right as the player sees them.
      const seen = Math.cos(pivot.rotation.y - (hang.ledge?.yaw ?? 0)) < -.2 ? -1 : 1;
      const facing = hang.step(delta, { side: ((leftward ? 1 : 0) - (rightward ? 1 : 0)) * seen, up: forward, down: backward, jump: controls.jump });
      jumpHeldRef.current = controls.jump;
      landing?.settle(pos.y);
      if (facing !== undefined) {
        const turn = facing - currentRotation.current;
        targetRotation.current = currentRotation.current + Math.atan2(Math.sin(turn), Math.cos(turn));
        currentRotation.current = MathUtils.lerp(currentRotation.current, targetRotation.current, 0.25);
        if (modelRef.current) modelRef.current.rotation.y = currentRotation.current;
        playerIntent.x = playerIntent.z = 0;
        jumpActiveRef.current = isMovingRef.current = wasSprinting.current = false;
        jumpPreparationRef.current = platformRef.current = null;
        wasGroundedRef.current = true;
        looseTimeRef.current = restTimeRef.current = 0;
        setControllerState(prev => prev.isTraversing && !prev.isMoving ? prev : {
          ...prev, isGrounded: true, isJumpPreparing: false, isMovingJump: false, isMoving: false,
          isSprinting: false, isTraversing: true, velocity: { x: 0, y: 0, z: 0 },
        });
        return;
      }
    }
    if (traversal?.active || leap?.active) {
      landing?.settle(leap?.top(pos.y) ?? pos.y);
      const moving = forward || backward || leftward || rightward;
      const pace = moving ? moveSpeed * (controls.run ? 1 : walkSpeedMultiplier) : 0;
      const facing = leap?.active ? leap.step(delta, pace, controls.jump) : traversal!.step(delta, pace);
      jumpHeldRef.current = controls.jump;
      if (facing !== undefined) {
        const turn = facing - currentRotation.current;
        targetRotation.current = currentRotation.current + Math.atan2(Math.sin(turn), Math.cos(turn));
        currentRotation.current = MathUtils.lerp(currentRotation.current, targetRotation.current, 0.2);
        if (modelRef.current) modelRef.current.rotation.y = currentRotation.current;
        // Locomotion goes on underneath, ready to take over at the landing.
        wasGroundedRef.current = isMovingRef.current = true;
        wasSprinting.current = controls.run;
        looseTimeRef.current = restTimeRef.current = 0;
        // A blade has to know that this is a fall: it strikes from above.
        const isGrounded = !leap?.falling;
        setControllerState(prev => prev.isTraversing && prev.isGrounded === isGrounded && prev.isSprinting === controls.run ? prev : {
          ...prev, isGrounded, isJumpPreparing: false, isMovingJump: false, isMoving: true,
          isSprinting: controls.run, isTraversing: true, velocity: { x: 0, y: 0, z: 0 },
        });
        return;
      }
    }

    const castRay = createRayCaster({ rapier, world }, raycastFilter, body);
    const cast = stance?.isProne ? castFromBelow(castRay, stance.rayDrop) : castRay;
    const guided = landing?.guide(delta, wasGroundedRef.current, forward || backward || leftward || rightward)
      ?? guidedMovement?.(pos, currentRotation.current, wasGroundedRef.current && !jumpActiveRef.current, delta);
    const jumpKey = !guided && controls.jump;
    if (stance?.low) {
      if (guided) stance.stand();
      else if (jumpKey && !jumpHeldRef.current) stance.up();
      // Down from a run with Shift still held: only a new press gets up again.
      else if (controls.run && !runHeldRef.current && !stance.isProne && (forward || backward || leftward || rightward)) stance.stand();
    }
    runHeldRef.current = controls.run;
    stance?.step(delta, { physics: { rapier, world }, filter: raycastFilter, body, support: supportDistance,
      yaw: currentRotation.current, grounded: wasGroundedRef.current });
    const low = !!stance?.low;
    const jump = jumpKey && !low;
    const run = !guided && controls.run && !low;
    const hasMoveInput = guided ? !!(guided.vx || guided.vz) : forward || backward || leftward || rightward;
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
        probe.under,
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
    platformRef.current = isGrounded ? platformOf(support?.collider, rigidBodyStates) : null;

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
    // Wedged: the rays found no ground (e.g. the capsule hangs over a narrow gap,
    // held up by the edges on both sides) yet the body isn't falling. Treat it
    // as standing, so the player can walk or jump out instead of being stuck
    // in the fall pose.
    if (!isGrounded && Math.abs(linvel.y) < 0.25 && !(jumpActiveRef.current && linvel.y > 0)) {
      restTimeRef.current += delta;
    } else {
      restTimeRef.current = 0;
    }
    const resting = restTimeRef.current > 0.12;
    const isGroundedStable = isGrounded || inSpawnGrace || resting;
    // On broken rock the rays lose the ground for a few steps at a time while
    // the capsule still rests on it. Until the body has really left the ground
    // it keeps its footing: no fall pose, and a jump still takes off.
    looseTimeRef.current = isGroundedStable ? 0 : looseTimeRef.current + delta;
    const hasFooting = isGroundedStable || (floating && !jumpActiveRef.current &&
      looseTimeRef.current <= FOOTING_GRACE && linvel.y > FALLING_VY);

    const pivotAngle = getPivotMovingDirection(forward, backward, leftward, rightward, pivot);
    const blown = pivotAngle === null ? 1 : weather?.pace(pivotAngle, run) ?? 1;
    if (flow) {
      const facing = flow.step(delta, { physics: { rapier, world }, filter: raycastFilter, body, at: pos, support: supportDistance }, {
        grounded: hasFooting, yaw: pivotAngle ?? currentRotation.current, sprint: run && along, back: backward,
        sideways: (Number(leftward) - Number(rightward)) * (backward ? -1 : 1),
        jump: jump && !jumpHeldRef.current, free: !guided && !low && !inSpawnGrace && jumpPreparationRef.current === null,
      });
      if (facing !== undefined) {
        const turn = facing - currentRotation.current;
        currentRotation.current += Math.atan2(Math.sin(turn), Math.cos(turn));
        targetRotation.current = currentRotation.current;
        if (modelRef.current) modelRef.current.rotation.y = currentRotation.current;
        // Rotate the orbit along a curve. Keep the last tangent on exit.
        if (flow.following) {
          const bend = flow.cameraYaw - pivot.rotation.y;
          pivot.rotation.y += Math.atan2(Math.sin(bend), Math.cos(bend)) * (1 - Math.exp(-18 * delta));
        }
        landing?.settle(pos.y);
        gait?.cancel();
        if (turnDriver) turnDriver.request = null;
        animTurnRef.current = null;
        playerIntent.x = Math.sin(facing);
        playerIntent.z = Math.cos(facing);
        jumpHeldRef.current = controls.jump;
        jumpActiveRef.current = movingJumpRef.current = false;
        isMovingRef.current = wasSprinting.current = true;
        jumpPreparationRef.current = platformRef.current = null;
        looseTimeRef.current = restTimeRef.current = catchRef.current = 0;
        setControllerState(prev => prev.isTraversing && prev.isMoving && prev.isSprinting ? prev : {
          ...prev, isGrounded: true, isJumpPreparing: false, isMovingJump: false, isMoving: true,
          isSprinting: true, isTraversing: true, velocity: { x: 0, y: 0, z: 0 },
        });
        return;
      }
    }

    if (inSpawnGrace) landing?.settle(pos.y);
    else landing?.watch({ physics: { rapier, world }, filter: raycastFilter, body, at: pos, support: supportDistance }, hasFooting,
      getPivotMovingDirection(forward, backward, leftward, rightward, pivot), currentRotation.current);

    if (inSpawnGrace && Math.abs(linvel.y) > 0.02) {
      body.setLinvel({ x: linvel.x, y: 0, z: linvel.z }, true);
      linvel = body.linvel();
    }

    /**
     * 2) Movement state
     */
    const horizontalSpeed = Math.hypot(linvel.x, linvel.z);
    // Classic step-ups can briefly zero speed. With predictive braking, input
    // alone must never sustain a walk cycle against a stationary wall.
    const sustainGait = hasMoveInput && isMovingRef.current && isGroundedStable &&
      (!brakeAtWalls || horizontalSpeed > STOP_SPEED);
    const isMoving =
      (!inSpawnGrace || (brakeAtWalls && hasMoveInput && isGrounded)) &&
      (horizontalSpeed > MOVE_ANIM_SPEED_THRESHOLD || sustainGait);
    isMovingRef.current = isMoving;
    // Coast out of a sprint without restarting Walk for a few frames on key-up.
    const isSprinting = isMoving && (hasMoveInput ? run : brakeAtWalls && wasSprinting.current);
    wasSprinting.current = isSprinting;

    // Walking (not sprinting) slows down going UP stairs / slopes, like a
    // person does: ~0.55× on typical stairs, untouched on flat and downhill.
    const climbTarget = MathUtils.clamp(1 - 0.55 * Math.max(0, groundSlope), 0.5, 1);
    climbFactorRef.current += (climbTarget - climbFactorRef.current) * (1 - Math.exp(-6 * delta));

    /**
     * 3) Camera-relative movement
     */
    playerIntent.x = playerIntent.z = 0;
    const sidestep = strafe && !run && !stance?.isProne;
    // Going up or down, crouching or facing the sights the looped steps do it all.
    const lead = gait?.step(delta, {
      facing: currentRotation.current, velocity: linvel, wanted: pivotAngle, run,
      cruise: moveSpeed * (run ? flow?.multiplier ?? 1 : walkSpeedMultiplier) * blown,
      ahead: pivotAngle !== null && (!sidestep || Math.cos(pivotAngle - pivot.rotation.y) > .8),
      free: !guided && !low && !jump && !(weather?.heavy && !run) && isGroundedStable && !inSpawnGrace && !jumpActiveRef.current && jumpPreparationRef.current === null
        && turnToCamera !== "always" && Math.abs(groundSlope) < .12 && !onSlope && (hang?.pace ?? 1) * (leap?.pace ?? 1) === 1,
      clear: (yaw, metres) => {
        const x = Math.sin(yaw), z = Math.cos(yaw);
        return !cast(pos, { x, y: 0, z }, metres + capsuleRadius)
          && [.5, 1].every(part => {
            const floor = cast({ x: pos.x + x * metres * part, y: pos.y, z: pos.z + z * metres * part }, { x: 0, y: -1, z: 0 }, supportDistance + .3);
            return !!floor && floor.distance > supportDistance - .2;
          });
      },
    });
    if (lead) {
      turningInPlaceRef.current = false;
      if (pivotAngle !== null) { playerIntent.x = Math.sin(pivotAngle); playerIntent.z = Math.cos(pivotAngle); }
      if (turnDriver) turnDriver.request = null;
      animTurnRef.current = null;
      feetFirst.current = undefined;
      const angle = lead.facing - currentRotation.current;
      targetRotation.current = currentRotation.current + Math.atan2(Math.sin(angle), Math.cos(angle));
      // A turn is the recording's own; a stop only finishes the way the body was turning.
      if (pivotAngle !== null) currentRotation.current = targetRotation.current;
      body.setLinvel({ x: lead.vx, y: linvel.y, z: lead.vz }, true);
    } else if (guided) {
      const pace = Math.hypot(guided.vx, guided.vz);
      if (pace > 0) { playerIntent.x = guided.vx / pace; playerIntent.z = guided.vz / pace; }
      turningInPlaceRef.current = false;
      const angle = guided.facing - currentRotation.current;
      targetRotation.current = currentRotation.current + Math.atan2(Math.sin(angle), Math.cos(angle));
      body.setLinvel({ x: guided.vx, y: linvel.y, z: guided.vz }, true);
    } else if (pivotAngle !== null) {
      turningInPlaceRef.current = false;
      // walking cancels an animated turn (the animator fades its clip out)
      if (animTurnRef.current && turnDriver) turnDriver.request = null;
      animTurnRef.current = null;
      const cruise =
        moveSpeed *
        (isGroundedStable ? 1 : airControl) *
        (run ? flow?.multiplier ?? 1 : walkSpeedMultiplier * climbFactorRef.current) *
        (hang?.pace ?? 1) * (leap?.pace ?? 1) * blown;
      // On the ground, back is feet first: the body does not turn round for it.
      if (!stance?.isProne || !backward) feetFirst.current = undefined;
      else feetFirst.current ??= Math.cos(pivotAngle - currentRotation.current) < 0;
      // Nobody walks back or sideways as fast as ahead.
      const slower = sidestep ? 1 - .22 * (.5 - .5 * Math.cos(pivotAngle - pivot.rotation.y)) : 1;
      const speed = Math.min(gait?.cap ?? Infinity, (low ? stance!.pace(cruise, feetFirst.current) : cruise) * slower);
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
      const braking = brakeAtWalls && isGroundedStable;
      const wallRay = braking ? null : cast(pos, { x: dirX, y: 0, z: dirZ }, capsuleRadius * 1.2);
      const wallHit = !!wallRay && !isWalkable(wallRay);

      playerIntent.x = dirX; playerIntent.z = dirZ;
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
      const heading = (sidestep ? pivot.rotation.y : pivotAngle + (feetFirst.current ? Math.PI : 0)) - currentRotation.current;
      targetRotation.current = sidestep || feetFirst.current ? currentRotation.current + Math.atan2(Math.sin(heading), Math.cos(heading)) : pivotAngle;
      if (braking && brakeAtWall(world, body, raycastFilter, velocity, speed, wallBrakeTime)) {
        const remaining = Math.hypot(velocity.x, velocity.z);
        if (remaining < STOP_SPEED) {
          // A near-normal approach to a tilted frame must not drift while idle.
          velocity.x = velocity.z = 0;
        } else if (remaining > MOVE_ANIM_SPEED_THRESHOLD && !sidestep) {
          // Face the remaining travel on a diagonal approach, keeping the same yaw branch.
          targetRotation.current += Math.atan2(
            velocity.x * dirZ - velocity.z * dirX, velocity.x * dirX + velocity.z * dirZ,
          );
        }
      }
      // Without predictive braking nothing else keeps the capsule off a steep face.
      if (!braking && floating && slideAlongSteep(world, body, raycastFilter, velocity, delta) &&
        !jumpActiveRef.current && velocity.y > 0) velocity.y = 0;
      body.setLinvel(velocity, true);
    } else {
      feetFirst.current = undefined;
      const keep = isGroundedStable
        ? Math.exp(-GROUND_BRAKE_RATE * Math.min(delta, 1 / 20))
        : 0.92;
      body.setLinvel({ x: linvel.x * keep, y: linvel.y, z: linvel.z * keep }, true);
      if (turnToCamera === true && isGroundedStable && !animTurnRef.current) {
        // shortest way from where we face to where the camera looks
        const diff = Math.atan2(
          Math.sin(pivot.rotation.y - targetRotation.current),
          Math.cos(pivot.rotation.y - targetRotation.current),
        );
        const animated = !!turnDriver?.ready;
        if (Math.abs(diff) > (animated ? ANIM_TURN_DEADZONE : TURN_TO_CAMERA_DEADZONE)) {
          if (animated && turnDriver && !turnDriver.active) {
            turnDriver.request = diff;
            turnDriver.yaw = 0;
            animTurnRef.current = { from: currentRotation.current };
          } else if (!animated) {
            // no turn clips (yet): plain eased turn
            targetRotation.current += diff;
            turningInPlaceRef.current = true;
          }
        }
      }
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

    // Model rotation
    if (turnToCamera === "always" && !guided) {
      // Keep the movement vector camera-relative while facing the sights.
      if (turnDriver) turnDriver.request = null;
      animTurnRef.current = null;
      turningInPlaceRef.current = false;
      const yaw = currentRotation.current - pivot.rotation.y;
      currentRotation.current = pivot.rotation.y + Math.atan2(Math.sin(yaw), Math.cos(yaw));
      targetRotation.current = pivot.rotation.y;
    }
    const animTurn = animTurnRef.current;
    if (animTurn && turnDriver) {
      // follow the turn clip's root yaw exactly → the feet don't slide
      currentRotation.current = animTurn.from + turnDriver.yaw;
      targetRotation.current = currentRotation.current;
      // waiting for the animator to pick the request up, or playing
      if (turnDriver.request === null && !turnDriver.active) {
        animTurnRef.current = null; // finished (or cancelled by the animator)
      }
    }
    const turnError = targetRotation.current - currentRotation.current;
    if (animTurnRef.current) {
      // rotation set above
    } else if (turningInPlaceRef.current) {
      const maxStep = TURN_IN_PLACE_MAX_SPEED * delta;
      const step = turnError * (1 - Math.exp(-TURN_IN_PLACE_RATE * delta));
      currentRotation.current += MathUtils.clamp(step, -maxStep, maxStep);
      if (Math.abs(turnError) < 0.01) turningInPlaceRef.current = false;
    } else {
      const most = stance?.isProne ? PRONE_TURN * delta : Infinity;
      currentRotation.current += MathUtils.clamp(turnError * 0.2, -most, most);
    }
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
    // A jump reserved for the lip must not start a competing gap jump.
    const jumpPressed = !flow?.pendingWall && ((jump && !jumpHeldRef.current) || (!guided && !low && !!leap?.takeQueued()));
    if (hasFooting) catchRef.current = 0;
    else if (jumpPressed) catchRef.current = CATCH_TIME;
    else catchRef.current = jumpKey && catchRef.current > 0 ? CATCH_TIME : catchRef.current - delta;
    if (catchRef.current > 0 && hang?.begin(
      { physics: { rapier, world }, filter: raycastFilter, body, at: body.translation(), support: supportDistance },
      { yaw: pivotAngle ?? currentRotation.current, speed: 0, air: true },
    )) catchRef.current = 0;
    const takeOver = () => {
      const query = { physics: { rapier, world }, filter: raycastFilter, body, at: body.translation(), support: supportDistance };
      const yaw = pivotAngle ?? currentRotation.current;
      return hasFooting && notRising() && (
        // A higher edge across a gap comes before the way down into it.
        !!hang?.begin(query, { yaw, speed: horizontalSpeed, air: false, gap: true })
        || !!leap?.begin(query, { yaw, speed: horizontalSpeed, wish: hang?.sight(query, { yaw, speed: horizontalSpeed })?.point })
        || !!traversal?.begin(query, { yaw, speed: horizontalSpeed, sprint: run && hasMoveInput })
        || !!hang?.begin(query, { yaw, speed: horizontalSpeed, air: false }));
    };
    jumpHeldRef.current = jumpKey;
    if (jumpPreparationRef.current !== null) {
      // Leaving a ledge during anticipation cancels the queued jump.
      jumpPreparationRef.current = hasFooting
        ? Math.max(0, jumpPreparationRef.current - delta)
        : null;
    } else if (jumpPressed && !inSpawnGrace && takeOver()) {
      // The next step carries the body over the obstacle or up to the edge.
      if (turnDriver) turnDriver.request = null;
      animTurnRef.current = null;
      turningInPlaceRef.current = false;
    } else if (jumpPressed && hasFooting && !inSpawnGrace && notRising()) {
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
    if (jumpActiveRef.current && (isGrounded || resting) && notRising() && jumpPreparationRef.current === null) {
      jumpActiveRef.current = false;
    }
    // Upward speed means "airborne" only after a jump — walking up a slope or
    // over a stair edge also has vy > 0 and must keep the walk/run clip.
    const isGroundedPublished = hasFooting && (notRising() || !jumpActiveRef.current);
    const isJumpPreparing = jumpPreparationRef.current !== null;
    // quantized so React re-renders only on real changes
    const gaitRate = brakeAtWalls
      ? Math.min(1, horizontalSpeed / Math.max(.01, moveSpeed * (isSprinting ? 1 : walkSpeedMultiplier)))
      : run ? 1 : climbFactorRef.current;
    const animTimeScale = Math.round(gaitRate * 20) / 20;

    // Vertical speed only matters in the air (jump and fall clips, landing
    // sounds). On the ground it is zero, so walking over dunes and slopes does
    // not re-render the character on every physics step. In the air it is
    // published in 0.5 m/s steps, a few renders per jump instead of one per step.
    const airborne = !isGroundedPublished || isJumpPreparing;
    const vy = airborne ? linvel.y : 0;
    setControllerState((prev) => {
      const needsVelocity = Math.abs(prev.velocity.y - vy) > (airborne ? 0.5 : 0);

      if (
        !prev.isTraversing &&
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
        velocity: { x: linvel.x, y: vy, z: linvel.z },
      };
    });
  });

  return {
    controllerState,
  };
}
