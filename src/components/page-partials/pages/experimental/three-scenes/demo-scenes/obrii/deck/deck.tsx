import { useFrame, useLoader } from "@react-three/fiber";
import { CuboidCollider, RigidBody, TrimeshCollider } from "@react-three/rapier";
import { useEffect, useLayoutEffect, useMemo } from "react";
import { Mesh, TextureLoader, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { starterHubCollision } from "../../../games/starter-hub/starter-hub-collision";
import { usePlayerPositionStore } from "../../../character-controller/physics-world/usePlayerPositionStore";
import { chapters } from "../tour/portfolio-route";
import { Projectors } from "../projectors/projectors";
import { Ventilation } from "./ventilation";
import { deckBarriers } from "./glazing";
import { sillGroups } from "./deck-camera";
import { CableSparks } from "../cables/cable-sparks";
import { Receiver } from "../ship/receiver";
import { PortalConsole } from "../portal/portal-console";
import { DeckAtmosphere } from "./deck-atmosphere";
import { DeckLife } from "./deck-life";
import { DeckDetails } from "./deck-details";
import { ShipPower } from "../ship/ship-power";
import { ShipExtras } from "../ship/ship-extras";
import { deckActivity, fitCollection } from "./equipment";
import { cycleRack, deskLamp, dockSupports, receiverMount } from "./deck-layout";
import { DeskLamp } from "./desk-lamp";
import type { DeckCableWorld } from "../cables/cable-colliders";
import { reader } from "../ship/expedition";
import { Companion } from "../pik/companion";
import { ShipSystems, Terminal, type Systems } from "../ship/ship-systems";
import { type Journey, type Station, placeStations, pose, SEAT } from "../tour/journey";

const folder = "/3d-models/obrii/";
const decor = new Set(["Hull", "CrewDetails", "Planters"]);

export function Deck({
  trip, playing, inspecting, onLoad, systems, cableWorld,
}: { trip: Journey; playing: boolean; inspecting: boolean; onLoad: (stations: Station[]) => void; systems: Systems; cableWorld: DeckCableWorld }) {
  // Use Three's loader directly. The bundled three-stdlib loader normalizes
  // sparse uint16 attributes twice, mirroring the light map coordinates.
  const [source, collection] = useLoader(GLTFLoader, [folder + "deck.glb", folder + "cabin.glb"]);
  const lightMap = useLoader(TextureLoader, folder + "illumination.webp");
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
      <DeskLamp />
      <Receiver trip={trip} />
      <PortalConsole motion={systems.terminal} route={systems.expedition.preview ?? systems.expedition.portal} trip={trip} />
      <Terminal door={systems.expedition.door} />
      <Companion key={playing ? "play" : "intro"} player={actor} link={systems.link} cableWorld={cableWorld}
        expedition={systems.expedition} />
      {playing && <>
        <ShipSystems deck={deck} systems={systems} light={activity.portalLight} />
        <CableSparks trip={trip} ear={ear} />
      </>}
      <Projectors stations={stations} actor={actor} trip={trip} playing={playing} inspecting={inspecting} />
      {playing && <DeckColliders meshes={solids} />}
    </>
  );
}

function DeckColliders({ meshes }: { meshes: Mesh[] }) {
  // The web export interleaves position, UV and vertex colour into 20-byte records.
  // Rapier needs contiguous xyz and 32-bit indices, even when the GLB uses shorts.
  const shapes = useMemo(() => meshes.map(mesh => {
    const attr = mesh.geometry.getAttribute("position");
    const vertices = new Float32Array(attr.count * 3);
    const v = new Vector3();
    for (let i = 0; i < attr.count; i++) v.fromBufferAttribute(attr, i).toArray(vertices, 3 * i);
    return {
      mesh, vertices, indices: new Uint32Array(mesh.geometry.index!.array),
    };
  }), [meshes]);
  return (
    <RigidBody type="fixed" colliders={false} collisionGroups={starterHubCollision.world} friction={0.8}>
      {shapes.map(({ mesh, vertices, indices }) => (
        <TrimeshCollider
          key={mesh.uuid}
          args={[vertices, indices]}
          position={mesh.position}
          quaternion={mesh.quaternion}
          collisionGroups={starterHubCollision.world}
        />
      ))}
      {dockSupports.map(({ position, half }) => (
        <CuboidCollider key={position[0]} position={[...position]} args={[...half]} collisionGroups={starterHubCollision.world} />
      ))}
      <CuboidCollider args={receiverMount.half} position={receiverMount.position} collisionGroups={starterHubCollision.world} />
      <CuboidCollider args={cycleRack.half} position={cycleRack.position} collisionGroups={starterHubCollision.world} />
      <CuboidCollider args={deskLamp.half} position={[deskLamp.position[0], deskLamp.position[1] + deskLamp.half[1], deskLamp.position[2]]} collisionGroups={starterHubCollision.world} />
      <CuboidCollider args={reader.half} position={[reader.x,reader.y,reader.z]} collisionGroups={starterHubCollision.world} />
      {deckBarriers.map(({ half, position, quaternion }) => (
        <CuboidCollider key={position.join(",")} args={half} position={position}
          quaternion={quaternion} collisionGroups={sillGroups} />
      ))}
    </RigidBody>
  );
}
