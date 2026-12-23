import { CuboidCollider, RigidBody, useBeforePhysicsStep, useRapier, type RapierRigidBody } from "@react-three/rapier";
import { useEffect, useRef } from "react";
import { playerQuery } from "../../../character-controller/ecs";
import { ShapeMesh } from "../components/level-object-view";
import { useVitals } from "../enemies/level-combat";
import { SCENERY_GROUPS } from "../physics-layers";
import { usePlaySession } from "../play-session";
import type { LevelObject } from "../level.types";
import { Details } from "./details";
import type { GreenhouseRun } from "./run";

const playing = () => {
  const s = usePlaySession.getState();
  return s.playStatus === "ready" && !s.playMenu;
};

function Mechanics({ run }: { run: GreenhouseRun }) {
  const { world } = useRapier();
  useEffect(() => {
    function interact(e: KeyboardEvent) {
      if (e.code !== "KeyE" || e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.defaultPrevented ||
        !playing() || !useVitals.getState().hp) return;
      const body = playerQuery.first?.rigidBody;
      if (body && run.interact(body.translation())) e.preventDefault();
    }
    window.addEventListener("keydown", interact, true);
    return () => window.removeEventListener("keydown", interact, true);
  }, [run]);

  useBeforePhysicsStep(() => {
    const body = playerQuery.first?.rigidBody;
    if (!body || !playing()) return;
    const p = body.translation();
    run.step(world.timestep, p);
    // The player's capsule is frictionless. Carry the standing passenger with
    // the platform while keeping vertical support and foot IK live.
    if (run.riding) body.setTranslation({ x:run.seatX, y:p.y, z:run.seatZ }, true);
    const hud = run.hud(p), prev = usePlaySession.getState().greenhouse;
    if (prev?.stage !== hud.stage || prev.action !== hud.action || prev.note !== hud.note ||
        prev.distance !== hud.distance || prev.progress !== hud.progress) {
      usePlaySession.setState({ greenhouse:hud, ...(run.stage === "done" ? {playStatus:"finished"} : {}) });
    }
    if (run.stage === "done" && document.pointerLockElement) document.exitPointerLock();
  });
  return null;
}

function Machine({ object, run }: { object: LevelObject; run: GreenhouseRun }) {
  const body = useRef<RapierRigidBody>(null);
  const [w,h,d] = object.scale;
  const [x,y,z] = object.position;
  const parts = run.parts;
  useBeforePhysicsStep(() => {
    if (!body.current || !playing()) return;
    const lift = -parts.lift.position[1]-parts.lift.scale[1]/2;
    let dx = 0, dy = 0;
    if (object === parts.water) dy = -(lift+.6)*run.drained;
    if (object === parts.lift) dy = lift*run.raised;
    if (object === parts.gate || object === parts.shutter) dy = (h+.35)*run.open;
    if (object === parts.module) { dx = run.cargoTravel; dy = lift*run.raised + run.cargoHeight; }
    if (object === parts.cart) dx = run.cartX-x;
    body.current.setNextKinematicTranslation({ x:x+dx,y:y+dy,z });
  });
  return <RigidBody ref={body} type="kinematicPosition" position={object.position} rotation={object.rotation} colliders={false}>
    {object.physics !== "none" && <CuboidCollider args={[w/2,h/2,d/2]} collisionGroups={SCENERY_GROUPS} />}
    <group scale={object.scale}><ShapeMesh object={object} /></group>
    <Details object={object} />
  </RigidBody>;
}

// Safety rails stay locked around the pit until the lift is level with the floor.
function SafetyRail({ run }: { run: GreenhouseRun }) {
  const lift = run.parts.lift;
  const [x,,z] = lift.position, [w,,d] = lift.scale;
  const body = useRef<RapierRigidBody>(null);
  useBeforePhysicsStep(() => {
    body.current?.setNextKinematicTranslation({ x, y:-4*Math.max(0,(run.raised-.8)*5), z });
  });
  return <RigidBody ref={body} type="kinematicPosition" position={[x,0,z]} colliders={false}>
    {[-1,1].flatMap(s => [0,1].map(axis => {
      const width = axis ? w : .12, depth = axis ? .12 : d;
      return <group key={s+"-"+axis} position={[axis ? 0 : s*w/2,0,axis ? s*d/2 : 0]}>
        <CuboidCollider position={[0,1.7,0]} args={[width/2,1.7,depth/2]} collisionGroups={SCENERY_GROUPS} />
        <mesh position={[0,.52,0]}><boxGeometry args={[width,1.04,depth]} /><meshStandardMaterial color="#397078" transparent opacity={.4} /></mesh>
        <mesh position={[0,1.04,0]}><boxGeometry args={[width,.102,depth]} /><meshStandardMaterial color="#f69f32" /></mesh>
      </group>;
    }))}
  </RigidBody>;
}

export function GreenhouseWorks({ run }: { run: GreenhouseRun }) {
  const { water, cart, gate, shutter, lift, module } = run.parts;
  return <>
    <Mechanics run={run} />
    {[water,cart,gate,shutter,lift,module].map(object => <Machine key={object.id} object={object} run={run} />)}
    <SafetyRail run={run} />
  </>;
}

export function StaticDetails({ object }: { object: LevelObject }) {
  const [w,,d] = object.scale;
  return <group position={object.position} rotation={object.rotation}>
    <Details object={object} />
    {object.greenhouse === "fence" && <RigidBody type="fixed" colliders={false}>
      <CuboidCollider position={[0,1.94,0]} args={[w/2,2,d/2]} collisionGroups={SCENERY_GROUPS} />
    </RigidBody>}
  </group>;
}
