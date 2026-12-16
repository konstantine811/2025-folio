import { useFrame, useThree } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MathUtils, PerspectiveCamera, Vector3 } from "three";
import { FootIK } from "../../../character-controller/character-animation/foot-ik";
import { CharacterController } from "../../../character-controller/controller/character-controller";
import type { GuidedMovement } from "../../../character-controller/useCharacterControllerPhysics";
import { LiftPose } from "../../../character-controller/character-animation/lift-pose";
import { TurnInPlaceDriver } from "../../../character-controller/character-animation/turn-in-place";
import { PickupSequence } from "../../../character-controller/character-animation/pickup-sequence";
import { Flashlight } from "../../../character-controller/character-attachment/flashlight";
import { resetCarry, useCarry } from "../../../character-controller/carry/carry-store";
import { useFlashlightKey } from "../../../character-controller/carry/flashlight-controls";
import { LooseItem } from "../../../character-controller/carry/loose-item";
import { CarryController } from "../../../character-controller/carry/carry-controller";
import { berthTorch, carriedItems } from "./berth-torch";
import { torchBeam } from "../deck/equipment";
import { deckTheme } from "../deck/palette";
import { starterHubCollision } from "../../../games/starter-hub/starter-hub-collision";
import { sciFiCharacterConfig } from "../../sci-fi/character/sci-fi.config";
import { pilotRadius } from "../ship/expedition";
import { InteractionTargets, type Systems } from "../ship/ship-systems";
import { ReaderMotion } from "./reader-motion";
import { windowShot } from "../ship/ship-view";
import { createDeckCamera } from "../deck/deck-camera";
import { SeatPose, SeatStart } from "./seat-start";
import { usePlayerPositionStore } from "../../../character-controller/physics-world/usePlayerPositionStore";
import { CAMERA_DISTANCE, CAMERA_FOV, LIFT, SCALE, SEAT, START, pose } from "../tour/journey";
import { Model, runSpeed, walkMultiplier, type ModelProps } from "./pilot-model";

const ground = [1];
const centre = 0.89;

export function FreePilot({ systems, reach, ...actor }: ModelProps & { systems: Systems; reach: { progress: number } }) {
  const { rapier, world } = useRapier();
  const limitCamera = useMemo(() => createDeckCamera({ rapier, world }), [rapier, world]);
  const { expedition: { door }, onRead, terminal } = systems;
  const usingReader = door === "approaching" || door === "opening";
  const motion = useMemo(() => usingReader ? new ReaderMotion(onRead) : terminal, [usingReader, onRead, terminal]);
  // The flashlight on the berth desk: E takes it, G throws it, F switches it.
  const pickup = useMemo(() => new PickupSequence(), []);
  // Play starts where the tour stopped: seated in the chair, mid-hall, or at the window.
  const standClip = actor.clips.find(c => c.name === sciFiCharacterConfig.animations.sitToStand)!;
  const [start] = useState(() => {
    const { rise, root } = pose(actor.trip.progress);
    const seat = new SeatStart(rise, standClip.duration);
    // the tour camera's distance (see Pilot), and the capsule: where StandUp ends
    const view = MathUtils.lerp(SEAT, root, MathUtils.smoothstep(rise, .08, 1));
    return { seat, view, z: seat.active ? -START : -root };
  });
  const seat = start.seat;
  // The cable dock's progress: the rise, then the distance walked from where StandUp ends.
  useFrame(() => {
    const at = usePlayerPositionStore.getState().position;
    const progress = seat.active ? LIFT * seat.time / seat.duration
      : at ? LIFT + Math.hypot(at.x, at.z + START) : reach.progress;
    // once let go, a lead stays free: walking back to the chair does not plug it in again
    reach.progress = Math.max(reach.progress, progress);
  });
  // seated → landing (the clip has ended, FootIK takes the feet) → up
  const [stage, setStage] = useState<"seated" | "landing" | "up">(seat.active ? "seated" : "up");
  useEffect(() => {
    seat.onLanding = () => setStage("landing");
    seat.onDone = () => setStage("up");
    return () => void (seat.onLanding = seat.onDone = undefined);
  }, [seat]);
  const turnDriver = useMemo(() => new TurnInPlaceDriver(), []);
  const guided = useCallback<GuidedMovement>((...args) => seat.drive(...args) ?? pickup.drive(...args) ?? motion?.drive(...args), [seat, pickup, motion]);
  const torch = useCarry(s => s.held.includes(berthTorch.id));
  const torchOn = useCarry(s => s.light);
  useEffect(() => {
    resetCarry();
    return () => {
      pickup.cancel();
      resetCarry();
    };
  }, [pickup]);
  const lightOff = useCallback(() => useCarry.setState({ light: false }), []);
  const lightOn = useCallback(() => useCarry.setState({ light: true }), []);
  const toggleLight = useCallback(() => useCarry.setState(s => ({ light: !s.light })), []);
  // F also works ship controls: those come first (they mark the event handled).
  useFlashlightKey(torch, toggleLight);
  const aiming = torch && torchOn;
  // The deck is baked and unlit: its shader draws the beam from these.
  const beam = useCallback((lens: Vector3, direction: Vector3, level: number) => {
    torchBeam.position.set(lens.x, lens.y, lens.z, 2.6 * level);
    torchBeam.direction.set(direction.x, direction.y, direction.z, Math.cos(.5));
  }, []);
  useEffect(() => {
    if (!torch) torchBeam.position.w = 0;
    return () => void (torchBeam.position.w = 0);
  }, [torch]);
  // Compile every material in the ship while the camera glides in: three
  // otherwise compiles each one the first time it comes into view — a stall
  // at the first turns of the camera.
  const gl = useThree(s => s.gl);
  const scene = useThree(s => s.scene);
  const compiled = useRef(false);
  useFrame(({ camera }) => {
    if (compiled.current) return;
    compiled.current = true;
    gl.compile(scene, camera);
  });
  // Give the shared follow pivot time to settle at the window before taking the camera.
  const elapsed = useRef(0);
  const camera = useThree(s => s.camera);
  const [initialFov] = useState(() => camera instanceof PerspectiveCamera ? camera.fov : CAMERA_FOV);
  const [ready, setReady] = useState(false);
  useFrame(({ camera }, dt) => {
    if (ready) return;
    elapsed.current += Math.min(dt, 0.1);
    const t = MathUtils.smoothstep(elapsed.current, 0, 1.1);
    if (camera instanceof PerspectiveCamera) {
      camera.fov = MathUtils.lerp(initialFov, 48, t);
      camera.updateProjectionMatrix();
    }
    camera.position.set(0, MathUtils.lerp(1.7, 1.64, t), MathUtils.lerp(-start.view + CAMERA_DISTANCE, start.z + 5, t));
    camera.lookAt(0, MathUtils.lerp(1.35, 1.64, t), MathUtils.lerp(-start.view - 0.8, start.z, t));
    if (t >= 1) setReady(true);
  });
  return (<>
    <Suspense fallback={null}>
      <LooseItem {...berthTorch} glow={deckTheme.primary} />
    </Suspense>
    <CarryController items={carriedItems} sequence={pickup} enabled={!motion && !systems.crossing && stage === "up"}
      onPick={lightOff} onTaken={lightOn} onThrow={lightOff} />
    <CharacterController
      startPosition={[0, centre + 0.006, start.z]}
      startModelRotationY={Math.PI}
      manageCamera={ready}
      guidedMovement={guided}
      turnToCamera={aiming}
      turnDriver={turnDriver}
      constrainCamera={(camera, target, dt) => limitCamera(camera, target, dt,
        systems.crossing ?? motion ?? (windowShot.active ? windowShot : undefined))}
      capsuleHalfHeight={0.60}
      capsuleRadius={pilotRadius}
      capsuleCollisionGroups={starterHubCollision.player}
      raycastFilterGroups={ground}
      raycastMembershipGroup={0}
      gravityScale={3}
      moveSpeed={runSpeed}
      walkSpeedMultiplier={walkMultiplier}
      wallBrakeTime={.46}
      maxStepHeight={0.32}
      floatHeight={0.4}
      jumpHeight={0.82}
      renderCharacter={({ modelRef, controllerState }) => (
        <group ref={modelRef} rotation-y={Math.PI} position={[0, -centre + 0.005, 0]} scale={SCALE}>
          <InteractionTargets pilot={modelRef} systems={systems} trip={actor.trip} />
          <Model {...actor} controls={controllerState} motion={motion} frozen={!!systems.crossing} turnDriver={turnDriver} />
          {/* the lift plays over locomotion, before the feet and the hand-held torch */}
          {stage !== "up" && <SeatPose seat={seat} clip={standClip} floor={0.005} />}
          <Suspense fallback={null}>
            <LiftPose sequence={pickup} />
          </Suspense>
          <FootIK enabled={controllerState.isGrounded && stage !== "seated"} rayGroups={ground} />
          {torch && <Flashlight on={torchOn} aim={controllerState.isGrounded} running={controllerState.isSprinting}
            aimRayGroups={ground} spotLight={false} onBeam={beam} />}
        </group>
      )}
    />
  </>);
}
