import { CuboidCollider, RigidBody, useBeforePhysicsStep, useRapier, type RapierRigidBody } from "@react-three/rapier";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { Quaternion, Vector3, type Group } from "three";
import { playerQuery } from "../../../character-controller/ecs";
import { ShapeMesh } from "../components/level-object-view";
import { MAX_HP, useVitals, type Encounter } from "../enemies/level-combat";
import { SCENERY_GROUPS } from "../physics-layers";
import { usePlaySession } from "../play-session";
import type { LevelObject } from "../level.types";
import { Details } from "./details";
import type { GreenhouseRun } from "./run";

const playing = () => {
  const s = usePlaySession.getState();
  return s.playStatus === "ready" && !s.playMenu;
};

const UP = new Vector3(0,1,0);

function Mechanics({ run, encounter }: { run: GreenhouseRun; encounter?: Encounter }) {
  const { world } = useRapier();
  const seen = useRef({ healed: false, checkpoint: false });
  useEffect(() => {
    function interact(e: KeyboardEvent) {
      if (e.code !== "KeyE" || e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.defaultPrevented ||
        !playing() || !useVitals.getState().hp) return;
      const body = playerQuery.first?.rigidBody;
      if (body && run.interact(body.translation(), useVitals.getState().hp < MAX_HP)) e.preventDefault();
    }
    window.addEventListener("keydown", interact, true);
    return () => window.removeEventListener("keydown", interact, true);
  }, [run]);

  useBeforePhysicsStep(() => {
    const body = playerQuery.first?.rigidBody;
    if (!body || !playing()) return;
    const p = body.translation();
    run.step(world.timestep, p);
    if (run.checkpoint && !seen.current.checkpoint) {
      seen.current.checkpoint = true;
      encounter?.checkpoint(run.checkpoint);
    }
    if (run.healed && !seen.current.healed) {
      seen.current.healed = true;
      if (useVitals.getState().hp) useVitals.setState({ hp: MAX_HP });
    }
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
  const turn = useMemo(() => new Quaternion(), []);
  // The junction gate is stored as its sill. In Play the bars stand five metres tall.
  const tall = object === parts.barrier ? 2.6 : object === parts.exitRail ? 2 : h/2;
  useBeforePhysicsStep(() => {
    if (!body.current || !playing()) return;
    const lift = -parts.lift.position[1]-parts.lift.scale[1]/2;
    let px = x, pz = z, dy = 0;
    if (object === parts.water) dy = -(lift+.6)*run.drained;
    if (object === parts.lift) dy = lift*run.raised;
    if (object === parts.gate || object === parts.shutter) dy = (h+.35)*run.open;
    if (object === parts.barrier) dy = 5.5*run.unlocked;
    if (object === parts.exitRail) dy = -4.5 * Math.min(1, Math.abs(run.cartX - parts.cart.position[0]) / 8);
    if (object === parts.module) dy = lift*run.raised + run.cargoHeight;
    if (object === parts.cart || (object === parts.module && run.laden)) {
      const pose = run.pose, lead = object === parts.cart ? 0 : .9;
      px = pose.x + pose.dx*lead;
      pz = pose.z + pose.dz*lead;
      body.current.setNextKinematicRotation(turn.setFromAxisAngle(UP, Math.atan2(-pose.dz, pose.dx)));
    }
    body.current.setNextKinematicTranslation({ x:px,y:y+dy,z:pz });
  });
  return <RigidBody ref={body} type="kinematicPosition" position={object.position} rotation={object.rotation} colliders={false}>
    {object.physics !== "none" && <CuboidCollider position={[0,tall-h/2,0]} args={[w/2,tall,d/2]} collisionGroups={SCENERY_GROUPS} />}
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

// The key and the medkit leave the scene once taken.
function Token({ object, taken }: { object: LevelObject; taken: () => boolean }) {
  const group = useRef<Group>(null);
  useFrame(() => { if (group.current) group.current.visible = !taken(); });
  return <group ref={group} position={object.position} rotation={object.rotation}>
    <group scale={object.scale}><ShapeMesh object={object} /></group>
    <Details object={object} />
  </group>;
}

// While the pilot is on foot the line is closed behind the car and beyond the gate.
function LineStops({ run }: { run: GreenhouseRun }) {
  const body = useRef<RapierRigidBody>(null);
  const stops = useMemo(() => {
    const { barrier } = run.parts;
    const gate = run.route.nearest(barrier.position[0], barrier.position[2]);
    return [gate - 61, gate + 1.3].map(s => {
      const { x, z, dx, dz } = run.route.at(s);
      return { position: [x, 2.5, z] as const, rotation: [0, Math.atan2(-dz, dx), 0] as const };
    });
  }, [run]);
  useBeforePhysicsStep(() => {
    body.current?.setNextKinematicTranslation({ x:0, y:run.riding ? -40 : 0, z:0 });
  });
  return <RigidBody ref={body} type="kinematicPosition" position={[0,-40,0]} colliders={false}>
    {stops.map((stop, i) => <CuboidCollider key={i} {...stop} args={[.2,2.6,3.6]} collisionGroups={SCENERY_GROUPS} />)}
  </RigidBody>;
}

export function GreenhouseWorks({ run, encounter }: { run: GreenhouseRun; encounter?: Encounter }) {
  const { water, cart, gate, shutter, lift, module, barrier, key, medkit, exitRail } = run.parts;
  return <>
    <Mechanics run={run} encounter={encounter} />
    {[water,cart,gate,shutter,lift,module,barrier,exitRail].map(object => object && <Machine key={object.id} object={object} run={run} />)}
    <Token object={key} taken={() => run.hasKey} />
    {medkit && <Token object={medkit} taken={() => run.healed} />}
    <SafetyRail run={run} />
    <LineStops run={run} />
  </>;
}

export function StaticDetails({ object }: { object: LevelObject }) {
  const [w,,d] = object.scale;
  return <group position={object.position} rotation={object.rotation}>
    <Details object={object} />
    {(object.greenhouse === "fence" || object.greenhouse === "grate") && <RigidBody type="fixed" colliders={false}>
      <CuboidCollider position={[0,1.94,0]} args={[w/2,2,d/2]} collisionGroups={SCENERY_GROUPS} />
    </RigidBody>}
  </group>;
}
