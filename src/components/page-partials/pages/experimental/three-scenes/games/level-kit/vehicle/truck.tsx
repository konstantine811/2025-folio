import { useFrame } from "@react-three/fiber";
import { CuboidCollider, RigidBody, useBeforePhysicsStep, useRapier, type RapierRigidBody } from "@react-three/rapier";
import { useCallback, useEffect, useMemo, useRef, type RefObject } from "react";
import type { Group, Object3D } from "three";
import { useControlStore } from "@/components/common/game-controller/store/control-game-store";
import { useCarry } from "../../../character-controller/carry/carry-store";
import { playerQuery } from "../../../character-controller/ecs";
import { gameMenu, typing } from "../../../character-controller/hud/use-game-menu";
import type { PlayAudio } from "../audio/level-play-sounds";
import { useLoot } from "../enemies/weapon-loot";
import type { LevelObject } from "../level.types";
import { SCENERY_GROUPS } from "../physics-layers";
import { usePlaySession } from "../play-session";
import { BOARDING, ride, useRide, type Vehicle } from "./ride";
import { TRUCK } from "./truck-drive";
import { TruckModel } from "./truck-model";
import { TyreTracks } from "./tyre-tracks";

const MASS = {
  mass: TRUCK.mass, centerOfMass: { x: TRUCK.balance[0], y: TRUCK.balance[1] - TRUCK.hull[0].at[1], z: TRUCK.balance[2] },
  principalAngularInertia: { x: TRUCK.inertia[0], y: TRUCK.inertia[1], z: TRUCK.inertia[2] }, angularInertiaLocalFrame: { x: 0, y: 0, z: 0, w: 1 },
};
const pedals = () => {
  const { forward, backward, leftward, rightward, jump } = useControlStore.getState();
  return { gas: +forward - +backward, turn: +leftward - +rightward, brake: jump };
};

/** The 4x4 in Play. It stands as placed, like any solid object, until somebody takes the wheel. */
export function Truck({ object }: { object: LevelObject }) {
  const body = useRef<RapierRigidBody>(null), group = useRef<Group>(null), parts = useRef<Record<string, Object3D> | null>(null);
  const truck = useRef<Vehicle | null>(null);
  const { world, rapier } = useRapier();
  const onParts = useCallback((found: Record<string, Object3D>) => { parts.current = found; }, []);

  useEffect(() => {
    const mine: Vehicle = truck.current = { id: object.id, group: group.current!, body: body.current!, world, rapier: rapier as unknown as Vehicle["rapier"], rest: 0 };
    return () => {
      if (ride.truck === mine) ride.drop();
      if (useRide.getState().near === object.id) useRide.setState({ near: undefined });
      mine.drive?.dispose();
      truck.current = null;
    };
  }, [object.id, world, rapier]);

  useBeforePhysicsStep(() => {
    const mine = truck.current;
    if (!mine) return;
    if (ride.truck === mine) ride.drive(world.timestep, pedals());
    else ride.settle(mine, world.timestep);
  });

  // Before the camera and the pose of the driver, which follow what is drawn here.
  useFrame(() => {
    const mine = truck.current;
    if (!mine) return;
    if (parts.current) ride.dress(mine, parts.current);
    const at = !ride.active && playerQuery.first?.rigidBody?.translation();
    const { busy, focus } = useCarry.getState();
    const near = !!at && !busy && !focus && !useLoot.getState().focus && !!ride.door(mine.group, at);
    const was = useRide.getState().near;
    if (near ? was !== object.id : was === object.id) useRide.setState({ near: near ? object.id : undefined });
  }, -1.9);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const mine = truck.current;
      if (!mine || e.code !== "KeyE" || e.repeat || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing(e) || gameMenu.open) return;
      const { near, phase } = useRide.getState(), { playMenu, playStatus } = usePlaySession.getState();
      if (playMenu || playStatus !== "ready") return;
      if (ride.truck === mine) { if (phase === "drive") ride.leave(); }
      else {
        const at = near === object.id && playerQuery.first?.rigidBody?.translation();
        if (!at) return;
        ride.enter(mine, at, ride.facing);
      }
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", key, { capture: true });
    return () => window.removeEventListener("keydown", key, { capture: true });
  }, [object.id]);

  // Rendered once: every render gives the body back its first type and place.
  const solid = useMemo(() => <RigidBody ref={body} type="fixed" colliders={false} position={object.position} rotation={object.rotation} friction={.5} userData={{ camExcludeCollision: true }}>
    {TRUCK.hull.map(({ half, at }, i) => <CuboidCollider key={i} args={[...half]} position={[...at]} collisionGroups={SCENERY_GROUPS}
      {...(i ? { density: 0 } : { massProperties: MASS })} />)}
    <group ref={group}><TruckModel onParts={onParts} /></group>
  </RigidBody>, [object, onParts]);
  return <>
    {solid}
    <TyreTracks truck={truck} />
  </>;
}

/** The engine from the key to the stop, and the doors. */
export function TruckSound({ audio }: { audio: RefObject<PlayAudio> }) {
  const was = useRef({ on: false, doors: [0, 0] });
  useFrame(() => {
    const { sfx } = audio.current, { phase } = useRide.getState(), { playMenu, playStatus } = usePlaySession.getState(), { current: last } = was;
    const play = !playMenu && playStatus === "ready";
    // Whoever jumps out of a rolling truck brakes first, with the engine on.
    const on = phase === "drive" || phase === "exit" && ride.time === BOARDING;
    const { gas, brake } = pedals(), drive = phase === "drive";
    sfx?.motor(play && on ? { speed: ride.speed, gas: drive ? gas : 0, brake: brake || !drive, ground: !!ride.truck?.drive?.wheels.some(wheel => wheel.ground) } : undefined, play && on !== last.on);
    if (play) last.on = on;
    ride.doors().forEach((open, i) => {
      const before = last.doors[i], body = ride.truck?.body.translation();
      if (body && play && (open > 0 && !before || open < .1 && before >= .1)) sfx?.truckDoor(!before, body);
      last.doors[i] = open;
    });
  });
  useEffect(() => () => audio.current.sfx?.motor(), [audio]);
  return null;
}
