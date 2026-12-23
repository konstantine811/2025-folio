import { useFrame, useLoader } from "@react-three/fiber";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import {
  BufferGeometry, DoubleSide, MathUtils, Mesh, MeshBasicMaterial, SRGBColorSpace, TextureLoader,
  type Group, type Texture, Vector3,
} from "three";
import { starterHubCollision } from "../../../games/starter-hub/starter-hub-collision";
import { areaAt, atPortal, canTargetPik, destinations, hatch, isPikNear, reader, type Nearby, type Expedition } from "./expedition";
import type { ConsoleMotion } from "../pilot/console-motion";
import type { Journey } from "../tour/journey";
import { facingNote } from "../tour/keepsakes";
import { shutterGeometry } from "../deck/ship-fixtures";
import { portalField } from "../portal/portal-field";
import type { Crossing } from "../portal/crossing";
import { terminalGeometry, terminalMaterial } from "./airlock-terminal";
import type { PikLink } from "../pik/pik-dialogue";

export type Systems = {
  link: PikLink;
  expedition: Expedition;
  terminal?: ConsoleMotion;
  crossing?: Crossing;
  onEnter: () => void;
  onNearby: (nearby: Nearby) => void;
  onRead: (touched: boolean) => void;
  opened: () => void;
};

export function Terminal({ door }: { door: Expedition["door"] }) {
  const scanTime = useRef(0);
  const atlas = useLoader(TextureLoader, "/3d-models/obrii/reader.webp");
  const geometry = useMemo(terminalGeometry, []);
  const material = useMemo(() => {
    atlas.colorSpace = SRGBColorSpace;
    return terminalMaterial(atlas);
  }, [atlas]);
  useFrame(({ clock }, dt) => {
    const u = material.uniforms;
    u.stage.value = door === "open" ? 2 : door === "opening" ? 1 : 0;
    // Begin the verification sweep under the fingertip on the contact frame.
    u.scan.value = .5 + .47 * Math.sin(door === "opening" ? scanTime.current * 7 : clock.elapsedTime * 2.4);
    scanTime.current = door === "opening" ? scanTime.current + Math.min(dt, .08) : 0;
  });
  return <mesh name="Шлюз 01 · Т-03" position={[reader.x,reader.y,reader.z]} rotation-y={Math.PI}
    geometry={geometry} material={material} />;
}

function Airlock({ systems, atlas }: { systems: Systems; atlas: Texture }) {
  const { expedition: { door }, opened } = systems;
  const group = useRef<Group>(null);
  const progress = useRef(0);
  const leaves = useMemo(() => [-1, 1].map(side => ({ side, geometry: shutterGeometry(side) })), []);
  useEffect(() => () => leaves.forEach(leaf => leaf.geometry.dispose()), [leaves]);
  useFrame((_, dt) => {
    if (door !== "opening" || progress.current >= 1) return;
    progress.current = Math.min(1, progress.current + Math.min(.08, dt) / 1.12);
    const offset = .003 + MathUtils.smootherstep(progress.current, 0, 1) * 1.88;
    group.current!.children[0].position.x = -offset;
    group.current!.children[1].position.x = offset;
    if (progress.current === 1) opened();
  });
  return <>
    {door !== "open" && <>
      <group ref={group} position-z={hatch.z}>
        {leaves.map(({ side, geometry }) => (
          <mesh key={side} geometry={geometry} scale-x={side} position-x={side * .003} name="Transit hatch">
            <meshBasicMaterial map={atlas} side={DoubleSide} />
          </mesh>
        ))}
      </group>
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={hatch.half} position={[hatch.x, hatch.half[1], hatch.z]} collisionGroups={starterHubCollision.world} />
      </RigidBody>
    </>}
  </>;
}

export function InteractionTargets({ pilot, systems, trip }: { pilot: RefObject<Group | null>; systems: Systems; trip: Journey }) {
  const last = useRef<Nearby | null>(null);
  const inside = useRef(false);
  const player = useMemo(() => new Vector3(), []);
  useFrame(() => {
    // The camera can orbit independently. Read the controller's smoothed
    // model yaw even while stationary, after both bodies have been posed.
    if (!pilot.current) return;
    pilot.current.getWorldPosition(player);
    const area = areaAt(player.x, player.z);
    // After a failed crossing keep the trigger latched until the pilot
    // leaves the steps. E can still retry immediately.
    if (systems.crossing) inside.current = true;
    else if (area !== "gate") inside.current = false;
    else if (!inside.current && atPortal(systems.expedition, player.x, player.z)) {
      inside.current = true;
      systems.onEnter();
    }
    const pikInFocus = canTargetPik(player, pilot.current.rotation.y, systems.link.position, last.current?.pikInFocus);
    const pikNear = systems.expedition.online && isPikNear(player, systems.link.position, last.current?.pikNear);
    const note = trip.album && !pikInFocus && (area === "cabins" || area === "hall")
      ? facingNote(trip.album.notes, player.x, player.z, pilot.current.rotation.y, last.current?.note) : undefined;
    if (area !== last.current?.area || pikInFocus !== last.current.pikInFocus || pikNear !== last.current.pikNear || note !== last.current.note) {
      last.current = { area, pikInFocus, pikNear, note };
      systems.onNearby(last.current);
    }
  });
  return null;
}

export function ShipSystems({ deck, systems, light }: { deck: Group; systems: Systems; light: { value: number } }) {
  const { expedition } = systems;
  const { surface, atlas, field } = useMemo(() => {
    const surface = deck.getObjectByName("PortalSurface") as Mesh<BufferGeometry, MeshBasicMaterial>;
    const atlas = surface.material.map!;
    return { surface, atlas, field: portalField() };
  }, [deck]);
  useLayoutEffect(() => {
    const original = surface.material;
    (surface as Mesh).material = field.material;
    return () => { surface.material = original; light.value = 0; field.dispose(); };
  }, [surface, field, light]);
  const route = expedition.preview ?? expedition.portal;
  const image = route === "off" ? undefined : (expedition.routes ?? destinations)[route]?.image;
  useFrame(({ clock }, delta) => {
    const pulse = systems.crossing?.pulse ?? 0;
    field.update(Math.min(.08, delta), image, pulse, systems.crossing?.dive ?? 0);
    light.value = field.energy.value * (.72 + .05 * Math.sin(clock.elapsedTime*2) + 1.65*pulse);
  });
  return <>
    <primitive object={field.sparks} dispose={null} />
    <Airlock systems={systems} atlas={atlas} />
  </>;
}
