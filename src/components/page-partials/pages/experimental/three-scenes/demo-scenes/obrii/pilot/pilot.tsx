import { useShipModels } from "../deck/stream";
import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import { Color, Group, MathUtils, PerspectiveCamera, type Mesh, type PointLight } from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { isMobileDevice } from "@/utils/device-capabilities";
import { pilotDissolve } from "./pilot-dissolve";
import { HelmetCableRopes } from "../../sci-fi/character/cables/helmet-cable-ropes";
import { CableRopeStateContext, type RopeState } from "../../sci-fi/character/cables/cable-rope-state";
import { sciFiCharacterConfig } from "../../sci-fi/character/sci-fi.config";
import { useStableWalkAnimations } from "../../sci-fi/character/useStableWalkAnimations";
import { PortraitCamera, type Inspection } from "../tour/portrait-camera";
import { mountHelmet, type HelmetStyle } from "./prism-helmet";
import { visorMaterial } from "./visor";
import { type Systems } from "../ship/ship-systems";
import { windowShot } from "../ship/ship-view";
import { ContactShadows } from "../deck/contact-shadows";
import { CABLE_RADIUS, cableFloorAt, type DeckCableWorld } from "../cables/cable-colliders";
import { createCableDock, plugGeometry } from "../cables/cable-dock";
import { CableCrown } from "../cables/cable-crown";
import { CAMERA_DISTANCE, LIFT, SEAT, advance, tourFraming, pose, type Journey } from "../tour/journey";
import { ActorLights } from "./actor-lights";
import { Model } from "./pilot-model";
import { FreePilot } from "../deck/game-parts";

const stable = [sciFiCharacterConfig.animations.walk, "Walk", "Run", "Idle"];
const origin: [number, number, number] = [0, 0, 0];
const cablePoints = 48; // one socket, a free 15 cm taper and 46 regular links to the deck

type PilotProps = { helmetStyle: HelmetStyle; systems: Systems; trip: Journey; inspection?: Inspection; cableWorld: DeckCableWorld; playing: boolean };

function PilotRig({ helmetStyle, trip, inspection, cableWorld, playing, systems }: PilotProps) {
  const cables = useRef<Group>(null);
  // Play keeps the leads plugged in until the pilot has stood up and walked off.
  const reach = useMemo(() => ({ progress: trip.progress }), [trip]);
  const dock = useMemo(() => createCableDock(trip, playing ? () => reach.progress : undefined), [trip, playing, reach]);
  const plug = useMemo(plugGeometry, []);
  useLayoutEffect(() => () => plug.dispose(), [plug]);
  const { crossing } = systems;
  const effect = useRef<ReturnType<typeof pilotDissolve> | null>(null);
  const scene = useThree(state => state.scene);
  const camera = useThree(state => state.camera);
  const [, , source] = useShipModels();
  const model = useMemo(() => {
    const pilot = clone(source.scene);
    pilot.traverse(o => { if ((o as Mesh).isMesh) o.frustumCulled = false; });
    return pilot;
  }, [source]);
  const head = model.getObjectByName("mixamorigHead")!;
  const helmet = model.getObjectByName("Helmet")!;
  useLayoutEffect(() => mountHelmet(helmet, helmetStyle), [helmet, helmetStyle]);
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
      {playing ? <FreePilot {...actor} systems={systems} reach={reach} /> : (
        <group position-y={0.005}>
          <Model {...actor} inspection={inspection} />
        </group>
      )}
      <ActorLights head={head} tint={tint} inspection={inspection} trip={trip} />
      <ContactShadows model={model} crossing={crossing} />
      {inspection && <PortraitCamera head={head} mode={inspection} />}
      <HelmetCableRopes
        frozen={!!crossing} cablesRef={cables}
        plug={plug} tether={dock.tether}
        head={head} skeletonRoot={hips} bodyProxyCollisionsEnabled
        helmetPosition={origin} helmetRotation={origin} helmetScale={1}
        sockets={sockets} ambient={tint} radius={CABLE_RADIUS} visible={inspection !== "face"}
        world={cableWorld} floorAt={(z, x) => cableFloorAt(z, x, trip.stations)}
        segments={cablePoints} backClearance={0.39}
      />
      <CableCrown dock={dock} cables={cables} count={cablePoints} />
    </>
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
      {/* The tour's lamps stay in the scene in play, dark: a change in the
          number of lights recompiles every lit material as it first comes
          into view — a stall at each turn of the camera. */}
      <group ref={key}>
        <pointLight ref={couplerLight} color="#fff6e7" intensity={playing ? 0 : 8} distance={9} position={[2.2, 2.9, 1.7]} />
        <pointLight color={inspection ? "#f4f7ff" : "#aac8c4"} intensity={playing ? 0 : inspection ? 12 : 23} distance={7} position={[-1.3, 2.1, -1.3]} />
      </group>
      <PilotRig key={playing ? "play" : "tour"} {...props} />
    </CableRopeStateContext.Provider>
  );
}
