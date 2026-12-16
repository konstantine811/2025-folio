import { useAnimations, useGLTF } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Color, Group, LoopOnce, MathUtils, PerspectiveCamera, Quaternion, Vector3, type AnimationClip, type DirectionalLight, type HemisphereLight, type Mesh, type Object3D, type PointLight } from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { isMobileDevice } from "@/utils/device-capabilities";
import { pilotDissolve } from "./pilot-dissolve";
import { FootIK } from "../../character-controller/character-animation/foot-ik";
import { useLocomotionAnimationDriver } from "../../character-controller/character-animation/useLocomotionAnimationDriver";
import { CharacterController } from "../../character-controller/controller/character-controller";
import type { CharacterControllerState } from "../../character-controller/store/character-controller-store";
import { starterHubCollision } from "../../games/starter-hub/starter-hub-collision";
import { HelmetCableRopes } from "../sci-fi/character/cables/helmet-cable-ropes";
import { CableRopeStateContext, type RopeState } from "../sci-fi/character/cables/cable-rope-state";
import { SciFiCharacterAnimations, sciFiCharacterConfig } from "../sci-fi/character/sci-fi.config";
import { useStableWalkAnimations } from "../sci-fi/character/useStableWalkAnimations";
import { PortraitCamera, type Inspection } from "./portrait-camera";
import { visorMaterial } from "./visor";
import { pilotRadius } from "./expedition";
import { InteractionTargets, type Systems } from "./ship-systems";
import { ReaderArm } from "./reader-arm";
import { ReaderMotion } from "./reader-motion";
import { ConsoleMotion } from "./console-motion";
import { TypingHands } from "./typing-hands";
import { windowShot } from "./ship-view";
import { ContactShadows } from "./contact-shadows";
import { createDeckCamera } from "./deck-camera";
import { deckLight, inPassage } from "./deck-light";
import { CABLE_RADIUS, cableFloorAt, type DeckCableWorld } from "./cable-colliders";
import { createCableDock, plugGeometry } from "./cable-dock";
import { CableCrown } from "./cable-crown";
import { APPROACH, CAMERA_DISTANCE, CAMERA_FOV, END, LIFT, SCALE, SEAT, WALK_CYCLE, WALK_SPEED, advance, tourFraming, pose, type Journey } from "./journey";

const stable = [sciFiCharacterConfig.animations.walk, "Walk", "Run", "Idle"];
const origin: [number, number, number] = [0, 0, 0];
const xAxis = new Vector3(1, 0, 0);
const yAxis = new Vector3(0, 1, 0);
const ground = [1];
const cablePoints = 48; // one socket, a free 15 cm taper and 46 regular links to the deck
const centre = 0.89;
const runSpeed = 4.4;
const walkMultiplier = .44;
const spawn: [number, number, number] = [0, centre + 0.006, -END];

type PilotProps = { systems: Systems; trip: Journey; inspection?: Inspection; cableWorld: DeckCableWorld; playing: boolean };
type ModelProps = { trip: Journey; inspection?: Inspection; model: Object3D; head: Object3D; clips: AnimationClip[] };

// The pilot, visor and companion share the same bounce as the static bake.
// Sample at shoulder height, independent of which side the camera is on.
function ActorLights({ head, tint, inspection, trip }: { head: Object3D; tint: Color; inspection?: Inspection; trip: Journey }) {
  const sky = useRef<HemisphereLight>(null);
  const key = useRef<DirectionalLight>(null);
  const sample = useMemo(() => new Color(), []);
  const p = useMemo(() => new Vector3(), []);
  const direction = useMemo(() => new Vector3(), []);
  const incident = useMemo(() => new Vector3(), []);
  const base = useMemo(() => new Color(), []);
  useFrame((_, dt) => {
    if (inspection) {
      tint.setRGB(1,1,1);
      return;
    }
    head.getWorldPosition(p);
    p.y -= .22;
    const gallery = p.z < 0;
    const fill = gallery ? .23 : .004;
    deckLight(sample,p.x,p.y,p.z,direction).multiplyScalar(1-fill).addScalar(fill);
    const k = 1 - Math.exp(-12*dt);
    base.lerp(sample,k);
    tint.copy(base);
    const sun = key.current!, ambient = sky.current!;
    sun.position.normalize().lerp(direction,k).normalize();
    sun.intensity = gallery ? 1.55 : 2.15;
    ambient.intensity = gallery ? 1.26 : .68;
    ambient.color.copy(base);
    ambient.groundColor.copy(base).multiplyScalar(.32);
    const arc = trip.arc;
    if (arc.w > 0 && inPassage(p.x,p.z)) {
      incident.set(arc.x,arc.y,arc.z).sub(p);
      const d2 = incident.lengthSq();
      const flash = arc.w * Math.max(0, 1-d2/11)**2 / (.32+d2);
      sample.setRGB(.52,.79,1).multiplyScalar(flash);
      sun.position.lerp(incident.normalize(), Math.min(1,flash*15)).normalize();
      tint.add(sample);
      ambient.color.add(sample.multiplyScalar(.28));
    }
    sun.color.copy(tint);
  });
  if (inspection) return <>
    <hemisphereLight args={["#fff8f3", "#bbbec9", 1.48]} />
    <directionalLight key="portrait" position={[3, 4, -3]} color="#fff7e7" intensity={1.45} />
  </>;
  return <>
    <hemisphereLight ref={sky} intensity={1.26} />
    <directionalLight ref={key} position={[-3, 5, 2]} intensity={1.55} />
  </>;
}

function PilotRig({ trip, inspection, cableWorld, playing, systems }: PilotProps) {
  const cables = useRef<Group>(null);
  const dock = useMemo(() => createCableDock(trip), [trip]);
  const plug = useMemo(plugGeometry, []);
  useLayoutEffect(() => () => plug.dispose(), [plug]);
  const { crossing } = systems;
  const effect = useRef<ReturnType<typeof pilotDissolve> | null>(null);
  const scene = useThree(state => state.scene);
  const camera = useThree(state => state.camera);
  const source = useGLTF("/3d-models/obrii/pilot.glb");
  const model = useMemo(() => {
    const pilot = clone(source.scene);
    pilot.traverse(o => { if ((o as Mesh).isMesh) o.frustumCulled = false; });
    return pilot;
  }, [source]);
  const head = model.getObjectByName("mixamorigHead")!;
  const helmet = model.getObjectByName("Helmet")!;
  const tint = useMemo(() => new Color(), []);
  const sockets = useMemo(() => Array.from({ length: 8 }, (_, i) =>
    helmet.getObjectByName("Port0" + (i + 1))!.position), [helmet]);
  useLayoutEffect(() => {
    helmet.visible = inspection !== "face";
  }, [helmet, inspection]);
  useLayoutEffect(() => {
    const shell = helmet.getObjectByName("Canopy") as Mesh;
    const fallback = shell.material;
    const material = visorMaterial(tint);
    shell.material = material;
    shell.renderOrder = 2;
    return () => {
      shell.material = fallback;
      material.dispose();
    };
  }, [helmet, tint]);
  const hips = model.getObjectByName("mixamorigHips")!;
  // Prepare only for a player who has reached the console. Keep the same
  // buffers across previews, retunes and retries after a failed crossing.
  const armed = playing && (!!systems.terminal || systems.expedition.portal !== "off");
  useLayoutEffect(() => {
    if (!armed || !cables.current) return;
    const fx = pilotDissolve(model, cables.current, isMobileDevice);
    effect.current = fx;
    scene.add(fx.cloud);
    return () => {
      scene.remove(fx.cloud);
      effect.current = null;
      fx.dispose();
    };
  }, [armed, model, scene]);
  useLayoutEffect(() => {
    const fx = effect.current;
    if (!crossing || !fx) return;
    crossing.startAt(camera);
    fx.start();
    return fx.reset;
  }, [crossing, scene, camera, armed, model]);
  useFrame(({ gl, size, viewport }, dt) => {
    if (!crossing) {
      effect.current?.warm(gl, camera, scene);
      return;
    }
    crossing.advance(dt);
    effect.current?.update(crossing.time, size.height * viewport.dpr);
  }, -1);
  // Looking out of the bow window: the pilot and the cables would block the view.
  useFrame(() => {
    const hidden = windowShot.mix > .35;
    if (model.visible === hidden) model.visible = !hidden;
    if (cables.current) cables.current.visible = !hidden && inspection !== "face";
  });
  const clips = useStableWalkAnimations({
    animations: source.animations, walkAnimationNames: stable,
    stableBoneTracks: sciFiCharacterConfig.stableWalkBoneTracks,
  });
  const actor = { trip, model, head, clips };
  // Equal-priority frame callbacks run in subscription order. Mount the
  // cables after the mixer, gaze, feet and controller have posed this rig.
  return (
    <>
      {playing ? <FreePilot {...actor} systems={systems} /> : (
        <group position-y={0.005}>
          <Model {...actor} inspection={inspection} />
        </group>
      )}
      <ActorLights head={head} tint={tint} inspection={inspection} trip={trip} />
      <ContactShadows model={model} crossing={crossing} />
      {inspection && <PortraitCamera head={head} mode={inspection} />}
      <HelmetCableRopes
        frozen={!!crossing} cablesRef={cables}
        plug={plug} tether={playing ? undefined : dock.tether}
        head={head} skeletonRoot={hips} bodyProxyCollisionsEnabled
        helmetPosition={origin} helmetRotation={origin} helmetScale={1}
        sockets={sockets} ambient={tint} radius={CABLE_RADIUS} visible={inspection !== "face"}
        world={cableWorld} floorAt={(z, x) => cableFloorAt(z, x, trip.stations)}
        segments={cablePoints} backClearance={0.39}
      />
      <CableCrown dock={dock} />
    </>
  );
}

function Model({ trip, controls, inspection, model, head, clips, motion, frozen }: ModelProps & {
  controls?: CharacterControllerState; motion?: ReaderMotion | ConsoleMotion;
  frozen?: boolean;
}) {
  const neck = model.getObjectByName("mixamorigNeck")!;
  // Bracket the mixer so even a held keyframe starts with an unmodified arm.
  const poseDriver = useMemo(() => {
    if (!motion) return;
    if (motion instanceof ConsoleMotion) {
      const hands = new TypingHands(model);
      return { restore: () => hands.restore(), step: (dt: number) => motion.update(hands, dt) };
    }
    const arm = new ReaderArm(model);
    return { restore: () => arm.restore(), step: (dt: number) => motion.update(arm, dt) };
  }, [motion, model]);
  useLayoutEffect(() => () => poseDriver?.restore(), [poseDriver]);
  useFrame(() => poseDriver?.restore());
  const { actions, mixer } = useAnimations(clips, model);
  useLayoutEffect(() => {
    mixer.timeScale = frozen ? 0 : 1;
  }, [mixer, frozen]);
  useFrame((_, dt) => poseDriver?.step(dt));
  const current = useRef<string | null>(null);
  const gaze = useMemo(() => new Quaternion(), []);
  const base = useMemo(() => head.quaternion.clone(), [head]);
  const neckBase = useMemo(() => neck.quaternion.clone(), [neck]);
  const walking = !!controls;
  const root = useRef<Group>(null);

  useLocomotionAnimationDriver({
    enabled: walking, actions, currentActionRef: current,
    animationType: SciFiCharacterAnimations, isMoving: controls?.isMoving,
    isGrounded: controls?.isGrounded, isSprinting: controls?.isSprinting,
  });

  useLayoutEffect(() => {
    const idle = actions.Idle!;
    if (walking) {
      idle.reset().play();
      current.current = "Idle";
    } else {
      const stand = actions[sciFiCharacterConfig.animations.sitToStand]!;
      const walk = actions[sciFiCharacterConfig.animations.walk]!;
      stand.reset().setLoop(LoopOnce, 1).play();
      stand.clampWhenFinished = true;
      walk.reset().play();
      idle.reset().play();
      stand.paused = walk.paused = idle.paused = true;
      walk.weight = idle.weight = 0;
    }
    mixer.update(0);
    return () => { mixer.stopAllAction(); };
  }, [actions, mixer, walking]);

  // Evaluate the demo clips at an absolute time, including on backwards scroll.
  useFrame(() => {
    if (controls) {
      // Match the feet to measured travel. Cancel the mixer's automatic time
      // warp between the long Idle and short Run clips as they cross-fade.
      const speed = (controls.animTimeScale ?? 1) * runSpeed * (controls.isSprinting ? 1 : walkMultiplier);
      const walk = actions.Walk!, run = actions.Run!;
      // Travel per loop of pilot.glb at SCALE, measured during foot contact.
      // Keep a nonzero base timescale for Three's crossFadeTo when paused.
      walk.paused = run.paused = speed === 0;
      const strideSpeed = motion?.steppingBack ? -speed : speed;
      walk.setEffectiveTimeScale(speed ? strideSpeed * walk.getClip().duration / 2.6 : 1);
      run.setEffectiveTimeScale(speed ? speed * run.getClip().duration / 2.25 : 1);
      actions.Idle!.setEffectiveTimeScale(1);
      return;
    }
    const { rise, root: distance, blend, stride, rest } = pose(trip.progress);
    root.current!.position.z = -distance;
    const stand = actions[sciFiCharacterConfig.animations.sitToStand]!;
    const walk = actions[sciFiCharacterConfig.animations.walk]!;
    stand.time = rise * stand.getClip().duration;
    stand.setEffectiveWeight(1 - blend);
    walk.time = ((stride / WALK_CYCLE) % 1) * walk.getClip().duration;
    walk.setEffectiveWeight(blend * (1 - rest));
    actions.Idle!.setEffectiveWeight(rest);
  }, -1);

  // SadWalking bows the spine. Lift the gaze towards each projection after the
  // mixer has evaluated the body, before the cables read the head transform.
  useFrame(() => {
    if (trip.audio && !frozen) {
      trip.audio.jump(controls);
      const gait = controls
        ? controls.isGrounded && controls.isMoving && current.current
        : !inspection && sciFiCharacterConfig.animations.walk;
      const action = gait ? actions[gait] : null;
      const pace = controls ? controls.animTimeScale ?? 1 : trip.speed / WALK_SPEED;
      trip.audio.walk(action && action.getEffectiveWeight() > .4 ? action : null, trip.progress, pace);
    }
    if (walking) return;
    const { root: distance, blend, stride, rest } = pose(trip.progress);
    if (blend !== 1) return;
    const lift = MathUtils.smoothstep(stride, 0, 0.6) * (1 - rest);
    let yaw = 0;
    for (const stop of trip.stations) {
      yaw -= stop.side * 0.68 * Math.exp(-(((stop.distance - distance - APPROACH) / 1.5) ** 2));
    }
    neck.quaternion.copy(neckBase).multiply(gaze.setFromAxisAngle(xAxis, -0.26 * lift));
    head.quaternion.copy(base).multiply(gaze.setFromAxisAngle(xAxis, -0.38 * lift))
      .multiply(gaze.setFromAxisAngle(yAxis, yaw * lift));
  });

  return (
    <group ref={root} userData={{ camExcludeCollision: true }}>
      <primitive object={model} dispose={null} rotation-y={walking ? 0 : Math.PI} scale={walking ? 1 : SCALE} />
    </group>
  );
}

function FreePilot({ systems, ...actor }: ModelProps & { systems: Systems }) {
  const { rapier, world } = useRapier();
  const limitCamera = useMemo(() => createDeckCamera({ rapier, world }), [rapier, world]);
  const { expedition: { door }, onRead, terminal } = systems;
  const usingReader = door === "approaching" || door === "opening";
  const motion = useMemo(() => usingReader ? new ReaderMotion(onRead) : terminal, [usingReader, onRead, terminal]);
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
    camera.position.set(0, MathUtils.lerp(1.7, 1.64, t), -END + MathUtils.lerp(CAMERA_DISTANCE, 5, t));
    camera.lookAt(0, MathUtils.lerp(1.35, 1.64, t), -END - 0.8 * (1 - t));
    if (t >= 1) setReady(true);
  });
  return (
    <CharacterController
      startPosition={spawn}
      startModelRotationY={Math.PI}
      manageCamera={ready}
      guidedMovement={motion?.drive}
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
          <Model {...actor} controls={controllerState} motion={motion} frozen={!!systems.crossing} />
          <FootIK enabled={controllerState.isGrounded} rayGroups={ground} />
        </group>
      )}
    />
  );
}

export function Pilot(props: PilotProps) {
  const { trip, playing, inspection } = props;
  const cables = useRef<RopeState[] | null>(null);
  const key = useRef<Group>(null);
  const couplerLight = useRef<PointLight>(null);
  useFrame(({ camera, size }, delta) => {
    if (playing) return;
    if (!inspection) advance(trip, delta);
    const { rise, root } = pose(trip.progress);
    const t = MathUtils.smoothstep(rise, 0.08, 1);
    const distance = MathUtils.lerp(SEAT, root, t);
    key.current!.position.set(0, 0, -distance);
    if (inspection) return;
    // Reuse the portrait light for the cool spill from the dock until release.
    const contact = 1 - MathUtils.smoothstep(trip.progress, LIFT + .32, LIFT + .96);
    const lamp = couplerLight.current!;
    lamp.position.set(2.2 * (1-contact), 2.9 - .23 * contact, 1.7 - .93 * contact);
    lamp.color.setRGB(1 - .44 * contact, .922 + .06 * contact, .799 + .201 * contact);
    const { x, y, fov } = tourFraming(trip.stations, trip.progress, size.width / size.height);
    if (camera instanceof PerspectiveCamera && camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    camera.position.set(0, 1.7, -distance + CAMERA_DISTANCE);
    camera.lookAt(x, y, -distance - 0.8);
  }, -2);
  return (
    <CableRopeStateContext.Provider value={cables}>
      {!playing && <group ref={key}>
        <pointLight ref={couplerLight} color="#fff6e7" intensity={8} distance={9} position={[2.2, 2.9, 1.7]} />
        <pointLight color={inspection ? "#f4f7ff" : "#aac8c4"} intensity={inspection ? 12 : 23} distance={7} position={[-1.3, 2.1, -1.3]} />
      </group>}
      <PilotRig key={playing ? "play" : "tour"} {...props} />
    </CableRopeStateContext.Provider>
  );
}
