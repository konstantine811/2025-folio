import { CuboidCollider, RigidBody, useBeforePhysicsStep, useRapier, type RapierRigidBody } from "@react-three/rapier";
import { useFrame } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useRef, type RefObject } from "react";
import { Quaternion, Vector3, type Group } from "three";
import { playerQuery } from "../../../character-controller/ecs";
import type { BloodFx } from "../../../character-controller/rifle/rifle-blood";
import { ShapeMesh } from "../components/level-object-view";
import { MAX_HP, useVitals, type Encounter } from "../enemies/level-combat";
import { SCENERY_GROUPS } from "../physics-layers";
import { usePlaySession } from "../play-session";
import type { LevelObject } from "../level.types";
import { Details } from "./details";
import { onRailcar, type GreenhouseRun } from "./run";
import { FLATBED, relative, rideDeck } from "./deck";
import { VERGE } from "./terrain";
import { SHORE } from "./landmarks";
import { Batch } from "./geometry";
import { BatchGeometry } from "./batch-geometry";
import { RailPack } from "./rail-pack";
import { BunkerWorks } from "./bunker";
import { PumpAssembly } from "./pump-assembly";
import type { PlayAudio } from "../audio/level-play-sounds";

const playing = () => {
  const s = usePlaySession.getState();
  return s.playStatus === "ready" && !s.playMenu;
};

const UP = new Vector3(0,1,0);

function Mechanics({ run, encounter }: { run: GreenhouseRun; encounter: Encounter }) {
  const { world } = useRapier();
  const seen = useRef({ healed: false, checkpoint: false, dead: false, vault: false, surface: false });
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
    const before = run.pose;
    const state = seen.current;
    const alive = useVitals.getState().hp > 0;
    if (state.dead && alive && run.stage === "ride") {
      run.onFoot = false;
      state.vault = false;
    }
    state.dead = !alive;
    run.step(world.timestep, p);
    if (run.stage === "ride") {
      encounter.checkpoint([run.seatX,1.65,run.seatZ]);
    } else if (run.stage === "ascent") {
      // A pursuer can board before the gate closes. Respawn on the moving deck.
      const cage = run.parts.cage!;
      encounter.checkpoint([cage.position[0],cage.position[1]+cage.scale[1]/2+run.lift+1.3,cage.position[2]]);
    }
    if (run.surface && !seen.current.surface) {
      seen.current.surface = true;
      encounter.checkpoint(run.surface);
    }
    if (run.checkpoint && !seen.current.checkpoint) {
      seen.current.checkpoint = true;
      encounter.checkpoint(run.checkpoint);
    }
    if (run.healed && !seen.current.healed) {
      seen.current.healed = true;
      if (useVitals.getState().hp) useVitals.setState({ hp: MAX_HP });
    }
    if (run.freeDeck) {
      const vy = body.linvel().y;
      if (vy > 3) state.vault = true;
      if (vy <= 0 && p.y < 1.8) state.vault = false;
      const next = rideDeck(before, run.pose, p, alive && run.canJumpOff && state.vault);
      if (next) body.setTranslation(next, true);
      else run.onFoot = true;
    } else if (run.onFoot) {
      const {s,side} = run.groundPosition(p);
      // The walkable strip ends at the lake behind us and at the tree line.
      // Do not put invisible shot-blocking walls between the pilot and the pack.
      if (s < run.entrance && (s < SHORE + .6 || Math.abs(side) > VERGE)) {
        const [x,z] = run.route.beside(Math.max(s,SHORE+.6),Math.max(-VERGE,Math.min(VERGE,side)));
        body.setTranslation({x,y:p.y,z},true);
      }
    } else if (run.riding && run.stage !== "done") {
      body.setTranslation({ x:run.seatX, y:p.y, z:run.seatZ }, true);
    }
    const hud = run.hud(p), prev = usePlaySession.getState().greenhouse;
    if (prev?.stage !== hud.stage || prev.action !== hud.action || prev.note !== hud.note ||
        prev.title !== hud.title || prev.kills !== hud.kills || prev.left !== hud.left || prev.onFoot !== hud.onFoot ||
        prev.endless !== hud.endless || prev.distance !== hud.distance || prev.progress !== hud.progress) {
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
    {object === parts.cart && <CuboidCollider position={[FLATBED.center,0,0]}
      args={[FLATBED.length/2,h/2,FLATBED.width/2]} collisionGroups={SCENERY_GROUPS} />}
    <group scale={object.scale}><ShapeMesh object={object} moving /></group>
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

// Match the collider to the top bar so a rising grille never blocks a shot
// while it is still underground.
const GRILLE_HEIGHT = 3.11;
const RETRACT = GRILLE_HEIGHT + .1;

// Leave the entrance clear until both the car and the pilot reach the yard.
function LineStops({ run }: { run: GreenhouseRun }) {
  const body = useRef<RapierRigidBody>(null);
  const grille = useRef<RapierRigidBody>(null);
  const screen = useRef<Group>(null);
  const bars = useMemo(() => {
    const m = new Batch();
    for (let i=-7; i<=7; i++) m.box("#223a40",0,1.5,i*.41,.14,3,.11);
    for (const y of [.18,1.6,3]) m.box("#b76c32",0,y,0,.19,.22,6);
    for (let i=-5; i<=5; i++) m.box("#ffcc65",0,1.6,i*.52,.2,.22,.26);
    return m.build();
  }, []);
  const entry = useMemo(() => run.route.at(run.grille), [run]);
  const stops = useMemo(() => {
    const { barrier } = run.parts;
    const gate = run.route.nearest(barrier.position[0], barrier.position[2]);
    return [entry, run.route.at(gate + 1.3)].map(({ x, z, dx, dz }, i) => ({
      position: [x, i === 0 ? GRILLE_HEIGHT/2 : 2.5, z] as const,
      rotation: [0, Math.atan2(-dz, dx), 0] as const,
    }));
  }, [run, entry]);
  // The bars rise behind the pilot before the trailing camera clears them.
  // Draw them only from the yard side, after the orbit has updated.
  useFrame(({ camera }) => {
    if (screen.current) screen.current.visible = run.secured > 0 && relative(camera.position,entry).along > .2;
  }, 1);
  useBeforePhysicsStep(() => {
    grille.current?.setNextKinematicTranslation({ x:0, y:(run.secured-1)*RETRACT, z:0 });
    body.current?.setNextKinematicTranslation({ x:0, y:onRailcar(run.stage) ? -40 : 0, z:0 });
  });
  return <>
    <RigidBody ref={grille} type="kinematicPosition" position={[0,-RETRACT,0]} colliders={false}>
      <CuboidCollider {...stops[0]} args={[.12,GRILLE_HEIGHT/2,3]} collisionGroups={SCENERY_GROUPS} />
      {bars && <group ref={screen} {...stops[0]} userData={{ camExcludeCollision: true }}>
        <mesh position={[0,-GRILLE_HEIGHT/2,0]} castShadow>
          <BatchGeometry source={bars} />
          <meshStandardMaterial vertexColors />
        </mesh>
      </group>}
    </RigidBody>
    <RigidBody ref={body} type="kinematicPosition" position={[0,-40,0]} colliders={false}>
      <CuboidCollider {...stops[1]} args={[.2,2.6,3.6]} collisionGroups={SCENERY_GROUPS} />
    </RigidBody>
  </>;
}

export function GreenhouseWorks({ run, encounter, audio, blood }: {
  run: GreenhouseRun; encounter: Encounter; audio: RefObject<PlayAudio>; blood: RefObject<BloodFx|null>;
}) {
  const { water, cart, gate, shutter, lift, module, barrier, key, medkit, exitRail } = run.parts;
  return <>
    <Mechanics run={run} encounter={encounter} />
    <Suspense fallback={null}><RailPack run={run} encounter={encounter} audio={audio} blood={blood} /></Suspense>
    {[water,cart,gate,shutter,lift,module,barrier,exitRail].map(object => object && <Machine key={object.id} object={object} run={run} />)}
    <Token object={key} taken={() => run.hasKey} />
    {medkit && <Token object={medkit} taken={() => run.healed} />}
    <SafetyRail run={run} />
    <LineStops run={run} />
    <BunkerWorks run={run} />
  </>;
}

export function StaticDetails({ object }: { object: LevelObject }) {
  const [w,,d] = object.scale;
  return <group position={object.position} rotation={object.rotation}>
    {object.greenhouse === "pump" && object.asset
      ? <Suspense fallback={<Details object={object} />}>
        <PumpAssembly asset={object.asset} baseHeight={object.scale[1]} />
      </Suspense>
      : <Details object={object} />}
    {(object.greenhouse === "fence" || object.greenhouse === "grate") && <RigidBody type="fixed" colliders={false}>
      <CuboidCollider position={[0,1.94,0]} args={[w/2,2,d/2]} collisionGroups={SCENERY_GROUPS} />
    </RigidBody>}
  </group>;
}
