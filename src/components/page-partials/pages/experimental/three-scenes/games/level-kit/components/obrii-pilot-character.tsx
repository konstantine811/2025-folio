import type { PoseLayer } from "../../../character-controller/character-animation/pose-corrections";
import { useAnimations, useGLTF } from "@react-three/drei";
import { useFrame, useLoader } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import { Color, Group, MeshStandardMaterial, Vector3, type Mesh, type Object3D, type SkinnedMesh } from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { trackGroundSpeed } from "../../../character-controller/character-animation/ground-speed";
import { PackTurns } from "../../../character-controller/character-animation/pack-turns";
import type { Gait } from "../../../character-controller/character-animation/gait";
import { readMotion, type Motion, type Source } from "../../../character-controller/parkour/recorded";
import type { TurnInPlaceDriver } from "../../../character-controller/character-animation/turn-in-place";
import { useLocomotionAnimationDriver } from "../../../character-controller/character-animation/useLocomotionAnimationDriver";
import type { CharacterControllerState } from "../../../character-controller/store/character-controller-store";
import { HelmetCableRopes } from "../../../demo-scenes/sci-fi/character/cables/helmet-cable-ropes";
import { SciFiCharacterAnimations, sciFiCharacterConfig } from "../../../demo-scenes/sci-fi/character/sci-fi.config";
import { useStableWalkAnimations } from "../../../demo-scenes/sci-fi/character/useStableWalkAnimations";
import { CABLE_RADIUS } from "../../../demo-scenes/obrii/cables/cable-colliders";
import { dressPilot, type FieldOutfit } from "../../arah/field-armor";
import { RoninPack } from "../inventory/ronin-pack";
import type { Worn } from "../inventory/items";
import type { LevelHero } from "../level.types";
import { heroModels } from "./hero-models";
import { obriiPilotRig, pilotClips } from "./obrii-pilot-rig";

/**
 * Mixamo players share the pilot's locomotion driver and sprint stride.
 * Only the ship outfit has cable sockets on its helmet.
 */
const stableGait = [sciFiCharacterConfig.animations.walk, "Walk", "Run"];
const stable = [...stableGait, "Idle"];
const origin: [number, number, number] = [0, 0, 0];
// On the deck the leads run ~6 m to the dock; free in a level they trail ~2.8 m.
const cablePoints = 22;


/** What the helmet cables need from the posed rig. */
export type ObriiPilotRig = { head: Object3D; hips: Object3D; sockets: Vector3[]; tint: Color; floorAt: (z: number, x: number) => number };

/** The model, inside the controller's moving body. Hands its rig to `onRig`
 *  so the cables can be simulated in world space outside that body. */
export function ObriiPilotCharacter({ hero, controllerState, onRig, turnDriver, gait, corrections, outfit, ronin, storm, sprintSpeed = obriiPilotRig.runSpeed }: {
  /** Against a storm the steps are shorter than the recorded ones. */
  storm?: { stride: number };
  hero: Exclude<LevelHero, "hub">;
  sprintSpeed?: number;
  outfit?: FieldOutfit;
  ronin?: Worn;
  corrections?: PoseLayer;
  controllerState: CharacterControllerState;
  onRig: (rig: ObriiPilotRig | null) => void;
  /** turning to the camera on the spot steps the feet round (pack turn clips) */
  turnDriver?: TurnInPlaceDriver;
  /** Recorded starts, stops and turns, after which the loops go on with the same foot. */
  gait?: Gait;
}) {
  const source = useGLTF(heroModels[hero]);
  const model = useMemo(() => {
    const pilot = clone(source.scene);
    pilot.traverse((o) => {
      if (!(o as Mesh).isMesh) return;
      o.frustumCulled = false;
      if (hero === "ronin" || hero === "viter") o.castShadow = o.receiveShadow = true;
    });
    return pilot;
  }, [source, hero]);
  const head = model.getObjectByName("mixamorigHead")!;
  const hips = model.getObjectByName("mixamorigHips")!;
  const helmet = hero === "obrii" && model.getObjectByName("Helmet");
  const sockets = useMemo(
    () => helmet ? Array.from({ length: 8 }, (_, i) => helmet.getObjectByName("Port0" + (i + 1))!.position) : [],
    [helmet],
  );
  // The level kit renders with WebGPU, which cannot run the deck's GLSL visor;
  // a silvered standard surface reads the same under the level's sky.
  const tint = useMemo(() => new Color(1, 1, 1), []);
  useLayoutEffect(() => {
    if (outfit) return dressPilot(model, outfit);
    if (!helmet) return;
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

  const pack = useRef<RoninPack | null>(null);
  useLayoutEffect(() => {
    if (!ronin?.back) return;
    const mount = new RoninPack(model.getObjectByName("Rucksack") as SkinnedMesh);
    model.add(mount);
    pack.current = mount;
    return () => { mount.dispose(); pack.current = null; };
  }, [model, ronin?.back]);
  // Apply the hand-off after RiflePose and the other full-body layers.
  useFrame(() => pack.current?.updateTransfer(), .1);

  const sprint = useLoader(FBXLoader, obriiPilotRig.runClip);
  const animations = useMemo(() => pilotClips(source.scene, source.animations, sprint), [source, sprint]);
  const clips = useStableWalkAnimations({
    animations,
    // Viter needs the idle neck and head tracks to keep his gaze level as the chest tilts back.
    walkAnimationNames: hero === "viter" ? stableGait : stable,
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

  // Sample the horizontal travel after physics and before the animation mixer.
  // This also covers acceleration, uphill motion and braking against a wall.
  const groundSpeed = useMemo(trackGroundSpeed, []);
  const loops = useRef<Record<string, Motion>>({}), handoff = useRef(gait?.handoff);
  useFrame((_, dt) => {
    const { runSpeed, walkMultiplier, travel } = obriiPilotRig;
    const speed = groundSpeed(model, dt, sprintSpeed);
    const walk = actions.Walk, run = actions.Run;
    if (!walk || !run) return;
    walk.paused = run.paused = speed === 0;
    // Match the supporting leg on the first frame of a cross-fade. Walk
    // contains two left/right cycles, Run contains one.
    if (walk.isRunning() && run.isRunning()) {
      if (current.current === "Run" && run.time === 0) {
        run.time = (2 * walk.time / walk.getClip().duration % 1) * run.getClip().duration;
      } else if (current.current === "Walk" && walk.time === 0) {
        walk.time = run.time / run.getClip().duration * walk.getClip().duration / 2;
      }
    }
    // Cap the outgoing walk during the cross-fade to Shift.
    const pace = Math.min(speed, runSpeed * walkMultiplier);
    walk.setEffectiveTimeScale(speed ? pace * walk.getClip().duration / (travel.Walk * (storm?.stride ?? 1)) : 1);
    run.setEffectiveTimeScale(speed ? speed * run.getClip().duration / travel.Run : 1);
    actions.Idle?.setEffectiveTimeScale(1);
    if (gait && gait.handoff !== handoff.current) {
      handoff.current = gait.handoff;
      for (const action of [walk, run]) {
        const clip = action.getClip();
        loops.current[clip.name] ??= readMotion(source.scene as unknown as Source, clip,
          source.scene.getObjectByName("mixamorigHips")!.getWorldPosition(new Vector3()).y);
        action.time = gait.match(loops.current[clip.name], action.getEffectiveTimeScale()) * clip.duration;
      }
    }
  }, -1);

  // Cables rest on whatever the pilot stands on: the level has no height
  // field, so the soles' height is the floor near the body.
  const root = useRef<Group>(null);
  const floor = useRef(0);
  const soles = useMemo(() => new Vector3(), []);
  useFrame(() => {
    if (!helmet || !root.current || !controllerState.isGrounded) return;
    root.current.getWorldPosition(soles);
    floor.current = soles.y;
  }, -1);
  const floorAt = useMemo(() => () => floor.current, []);
  useLayoutEffect(() => {
    if (!helmet) return;
    onRig({ head, hips, sockets, tint, floorAt });
    return () => onRig(null);
  }, [onRig, head, hips, sockets, tint, floorAt, helmet]);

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

ObriiPilotCharacter.preload = () => useLoader.preload(FBXLoader, obriiPilotRig.runClip);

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
