import type { PoseLayer } from "../../../character-controller/character-animation/pose-corrections";
import { useAnimations, useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import { Color, Group, MeshStandardMaterial, Vector3, type Mesh, type Object3D } from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { PackTurns } from "../../../character-controller/character-animation/pack-turns";
import type { TurnInPlaceDriver } from "../../../character-controller/character-animation/turn-in-place";
import { useLocomotionAnimationDriver } from "../../../character-controller/character-animation/useLocomotionAnimationDriver";
import type { CharacterControllerState } from "../../../character-controller/store/character-controller-store";
import { HelmetCableRopes } from "../../../demo-scenes/sci-fi/character/cables/helmet-cable-ropes";
import { SciFiCharacterAnimations, sciFiCharacterConfig } from "../../../demo-scenes/sci-fi/character/sci-fi.config";
import { useStableWalkAnimations } from "../../../demo-scenes/sci-fi/character/useStableWalkAnimations";
import { CABLE_RADIUS } from "../../../demo-scenes/obrii/cables/cable-colliders";
import { dressPilot, type FieldOutfit } from "../../arah/field-armor";
import { obriiPilotRig } from "./obrii-pilot-rig";

/**
 * The Obrii pilot with either ship or field equipment as a level-kit
 * player. Same rig, clips and stride matching as the free walk on the deck;
 * none of the ship's tour, dock or console logic.
 */
const MODEL = obriiPilotRig.modelPath;
const stable = [sciFiCharacterConfig.animations.walk, "Walk", "Run", "Idle"];
const origin: [number, number, number] = [0, 0, 0];
// On the deck the leads run ~6 m to the dock; free in a level they trail ~2.8 m.
const cablePoints = 22;


/** What the helmet cables need from the posed rig. */
export type ObriiPilotRig = { head: Object3D; hips: Object3D; sockets: Vector3[]; tint: Color; floorAt: (z: number, x: number) => number };

/** The model, inside the controller's moving body. Hands its rig to `onRig`
 *  so the cables can be simulated in world space outside that body. */
export function ObriiPilotCharacter({ controllerState, onRig, turnDriver, corrections, outfit }: {
  outfit?: FieldOutfit;
  corrections?: PoseLayer;
  controllerState: CharacterControllerState;
  onRig: (rig: ObriiPilotRig | null) => void;
  /** turning to the camera on the spot steps the feet round (pack turn clips) */
  turnDriver?: TurnInPlaceDriver;
}) {
  const source = useGLTF(MODEL);
  const model = useMemo(() => {
    const pilot = clone(source.scene);
    pilot.traverse((o) => {
      if ((o as Mesh).isMesh) o.frustumCulled = false;
    });
    return pilot;
  }, [source]);
  const head = model.getObjectByName("mixamorigHead")!;
  const hips = model.getObjectByName("mixamorigHips")!;
  const helmet = model.getObjectByName("Helmet")!;
  const sockets = useMemo(
    () => Array.from({ length: 8 }, (_, i) => helmet.getObjectByName("Port0" + (i + 1))!.position),
    [helmet],
  );
  // The level kit renders with WebGPU, which cannot run the deck's GLSL visor;
  // a silvered standard surface reads the same under the level's sky.
  const tint = useMemo(() => new Color(1, 1, 1), []);
  useLayoutEffect(() => {
    if (outfit) return dressPilot(model, outfit);
    const shell = helmet.getObjectByName("Canopy") as Mesh;
    const fallback = shell.material;
    const material = new MeshStandardMaterial({
      name: "Obrii • silvered polycarbonate (level kit)",
      color: "#b9c8d2", metalness: .85, roughness: .16, transparent: true, opacity: .62, depthWrite: false,
    });
    shell.material = material;
    shell.renderOrder = 2;
    return () => {
      shell.material = fallback;
      material.dispose();
    };
  }, [model, outfit, helmet]);

  const clips = useStableWalkAnimations({
    animations: source.animations,
    walkAnimationNames: stable,
    stableBoneTracks: sciFiCharacterConfig.stableWalkBoneTracks,
  });
  const { actions, mixer } = useAnimations(clips, model);
  const current = useRef<string | null>(null);
  useLocomotionAnimationDriver({
    enabled: true,
    actions,
    currentActionRef: current,
    animationType: SciFiCharacterAnimations,
    isMoving: controllerState.isMoving,
    isGrounded: controllerState.isGrounded,
    isSprinting: controllerState.isSprinting,
  });
  useLayoutEffect(() => {
    actions.Idle?.reset().play();
    current.current = "Idle";
    mixer.update(0);
    return () => {
      mixer.stopAllAction();
    };
  }, [actions, mixer]);

  useFrame(() => {
    if (corrections && current.current) corrections.follow(actions[current.current]);
  });

  // Match the feet to the capsule's travel, as on the deck.
  useFrame(() => {
    const { runSpeed, walkMultiplier } = obriiPilotRig;
    const speed = (controllerState.animTimeScale ?? 1) * runSpeed * (controllerState.isSprinting ? 1 : walkMultiplier);
    const walk = actions.Walk, run = actions.Run;
    if (!walk || !run) return;
    walk.paused = run.paused = speed === 0;
    walk.setEffectiveTimeScale(speed ? (speed * walk.getClip().duration) / 2.6 : 1);
    run.setEffectiveTimeScale(speed ? (speed * run.getClip().duration) / 2.25 : 1);
    actions.Idle?.setEffectiveTimeScale(1);
  }, -1);

  // Cables rest on whatever the pilot stands on: the level has no height
  // field, so the soles' height is the floor near the body.
  const root = useRef<Group>(null);
  const soles = useMemo(() => new Vector3(), []);
  const floor = useRef(0);
  useFrame(() => {
    if (outfit || !root.current || !controllerState.isGrounded) return;
    root.current.getWorldPosition(soles);
    floor.current = soles.y;
  }, -1);
  const floorAt = useMemo(() => () => floor.current, []);
  useLayoutEffect(() => {
    if (outfit) return;
    onRig({ head, hips, sockets, tint, floorAt });
    return () => onRig(null);
  }, [onRig, head, hips, sockets, tint, floorAt, outfit]);

  return (
    // Same as the deck: the controller owns the yaw, the rig needs no flip.
    <group ref={root} userData={{ camExcludeCollision: true }}>
      <primitive object={model} dispose={null} />
      {turnDriver && (
        <PackTurns driver={turnDriver} mixer={mixer} target={model} idle={actions.Idle ?? null}
          isMoving={controllerState.isMoving} isGrounded={controllerState.isGrounded} />
      )}
    </group>
  );
}

/** Mount next to the CharacterController (world space), after it. */
export function ObriiPilotCables({ rig }: { rig: ObriiPilotRig }) {
  const { head, hips, sockets, tint, floorAt } = rig;
  return (
    <HelmetCableRopes
      head={head}
      skeletonRoot={hips}
      bodyProxyCollisionsEnabled
      helmetPosition={origin}
      helmetRotation={origin}
      helmetScale={1}
      sockets={sockets}
      ambient={tint}
      radius={CABLE_RADIUS}
      floorAt={floorAt}
      segments={cablePoints}
      backClearance={0.39}
    />
  );
}
