import { useFrame } from "@react-three/fiber";
import { Suspense, useEffect, useLayoutEffect, useMemo } from "react";
import { Mesh, Vector3 } from "three";
import { useDeckLight, useShipModels } from "./stream";
import { Companion, DeckColliders, PlayWorld, ShipSystems, Terminal } from "./game-parts";
import type { Systems } from "../ship/ship-systems";
import { usePlayerPositionStore } from "../../../character-controller/physics-world/usePlayerPositionStore";
import { chapters } from "../tour/portfolio-route";
import { Projectors } from "../projectors/projectors";
import { Ventilation } from "./ventilation";
import { CableSparks } from "../cables/cable-sparks";
import { Receiver } from "../ship/receiver";
import { PortalConsole } from "../portal/portal-console";
import { DeckAtmosphere } from "./deck-atmosphere";
import { DeckLife } from "./deck-life";
import { DeckDetails } from "./deck-details";
import { ShipPower } from "../ship/ship-power";
import { ShipExtras } from "../ship/ship-extras";
import { deckActivity, fitCollection } from "./equipment";
import { DeskLamp } from "./desk-lamp";
import type { DeckCableWorld } from "../cables/cable-colliders";
import { type Journey, type Station, placeStations, pose, SEAT } from "../tour/journey";

const decor = new Set(["Hull", "CrewDetails", "Planters"]);

export function Deck({
  trip, playing, inspecting, onLoad, systems, cableWorld, ready,
}: { ready: boolean; trip: Journey; playing: boolean; inspecting: boolean; onLoad: (stations: Station[]) => void; systems: Systems; cableWorld: DeckCableWorld }) {
  // Use Three's loader directly. The bundled three-stdlib loader normalizes
  // sparse uint16 attributes twice, mirroring the light map coordinates.
  const [source, collection] = useShipModels();
  const lightMap = useDeckLight();
  const actor = useMemo(() => new Vector3(), []);
  const ear = useMemo(() => ({ x: 0, y: 1.5, z: -SEAT, rightX: 1, rightZ: 0 }), []);
  useFrame(({ camera }) => {
    const player = playing && usePlayerPositionStore.getState().position;
    if (player) actor.set(player.x, player.y, player.z);
    else actor.set(0, 0, -pose(trip.progress).root);
    // Listen from the pilot, with the view's stereo orientation. The scroll
    // camera itself trails by 10 m and can even be in the preceding room.
    ear.x = actor.x;
    ear.y = player ? player.y + .64 : 1.52;
    ear.z = actor.z;
    ear.rightX = camera.matrixWorld.elements[0];
    ear.rightZ = camera.matrixWorld.elements[8];
  }, -.5);
  // Read PIK's pose after Rapier (-.25) and the animated rig (-.1).
  useFrame(() => {
    const { expedition, link } = systems;
    const portalPowered = playing && (expedition.portal !== "off" || expedition.terminal === "choose");
    trip.audio?.update(ear, portalPowered, playing && expedition.online ? link : undefined);
  }, -.05);
  const { deck, stations, solids, activity, personal } = useMemo(() => {
    const deck = source.scene.clone(true);
    const personal = fitCollection(deck, collection.scene);
    const stations = placeStations(deck, chapters);
    for (const object of deck.children) {
      if (decor.has(object.name)) object.userData.camExcludeCollision = true;
    }
    const solids = deck.children.filter((o): o is Mesh =>
      o instanceof Mesh && !decor.has(o.name));
    return { deck, stations, solids, personal, activity: deckActivity(deck, lightMap, personal.art, trip.arc) };
  }, [source, collection, lightMap, trip]);

  useEffect(() => activity.dispose, [activity]);
  useEffect(() => personal.dispose, [personal]);
  useFrame(({ clock }) => { activity.time.value = clock.elapsedTime; });

  useLayoutEffect(() => {
    trip.album = personal.album;
    trip.stations = stations;
    onLoad(stations);
    return () => { trip.album = undefined; };
  }, [stations, trip, onLoad, personal]);

  const companion = <Companion player={actor} link={systems.link} cableWorld={cableWorld} expedition={systems.expedition} />;
  return (
    <>
      <color attach="background" args={[inspecting ? "#15171d" : "#060908"]} />
      <fogExp2 attach="fog" args={inspecting ? ["#15171d", 0.27] : ["#827e71", 0.005]} />
      <primitive object={deck} dispose={null} />
      <primitive object={personal.art} dispose={null} />
      <Ventilation />
      <DeckAtmosphere />
      <DeckLife deck={deck} actor={actor} inspecting={inspecting} trip={trip} />
      <DeckDetails deck={deck} actor={actor} trip={trip} playing={playing} />
      <ShipPower materials={activity.materials} trip={trip} playing={playing} />
      <ShipExtras actor={actor} playing={playing} trip={trip} />
      {ready && <Suspense fallback={null}>
        <DeskLamp />
        <Receiver trip={trip} />
      </Suspense>}
      <PortalConsole motion={systems.terminal} route={systems.expedition.preview ?? systems.expedition.portal} trip={trip} />
      {ready && !playing && <Suspense fallback={null}>
        <Terminal door={systems.expedition.door} />
        <PlayWorld paused>{companion}</PlayWorld>
      </Suspense>}
      {playing && <>
        {companion}
        <Terminal door={systems.expedition.door} />
        <ShipSystems deck={deck} systems={systems} light={activity.portalLight} />
        <CableSparks trip={trip} ear={ear} />
      </>}
      <Projectors stations={stations} actor={actor} trip={trip} playing={playing} inspecting={inspecting} />
      {playing && <DeckColliders meshes={solids} stations={stations} />}
    </>
  );
}
