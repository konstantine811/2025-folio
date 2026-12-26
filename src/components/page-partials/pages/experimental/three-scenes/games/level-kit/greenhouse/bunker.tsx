import { CuboidCollider, RigidBody, useAfterPhysicsStep, useBeforePhysicsStep, type RapierRigidBody } from "@react-three/rapier";
import { useFrame } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useRef, type ReactNode } from "react";
import { Color, DirectionalLight, FogExp2, HemisphereLight, MathUtils, type MeshBasicMaterial, type PointLight, type Scene } from "three";
import { playerQuery } from "../../../character-controller/ecs";
import { ShapeMesh } from "../components/level-object-view";
import { SCENERY_GROUPS } from "../physics-layers";
import { depthsLook, EDITOR_FOG_SCALE, type LevelEnvironment } from "../level-environment";
import type { LevelObject } from "../level.types";
import { useLevelSource } from "../play-session";
import { Details } from "./details";
import { liftThreshold } from "./cabin";
import { DEPTH } from "./landmarks";
import { Batch } from "./geometry";
import { IndustrialFinish } from "./industrial-finish";
import { Victim } from "./victim";
import { Armory } from "./armory";
import { underground, type GreenhouseRun } from "./run";

/** A part of the level that slides vertically in Play from its stored place. */
function Slider({ object, rise, tall, children, run }: {
  object: LevelObject; rise: () => number; tall?: number; children?: ReactNode; run?: GreenhouseRun;
}) {
  const body = useRef<RapierRigidBody>(null);
  const [w,h,d] = object.scale, [x,y,z] = object.position, half = tall ?? h/2;
  useBeforePhysicsStep(() => body.current?.setNextKinematicTranslation({ x, y:y+rise(), z }));
  return <RigidBody ref={body} type="kinematicPosition" position={object.position} rotation={object.rotation} colliders={false}>
    <CuboidCollider position={[0,half-h/2,0]} args={[w/2,half,d/2]} collisionGroups={SCENERY_GROUPS} />
    {object.greenhouse !== "cage" && object.greenhouse !== "hoist" && <group scale={object.scale}><ShapeMesh object={object} moving /></group>}
    <Details object={object} run={run} />
    {children}
  </RigidBody>;
}

// A flush sill over the gap between the concrete floor and the moving deck.
function Sill({ vault, cage }: { vault: LevelObject; cage: LevelObject }) {
  const { hallEdge, deckEdge, z, width } = liftThreshold(vault,cage);
  const gap = deckEdge - hallEdge;
  if (gap <= 0 || width <= 0) return null;
  return <RigidBody type="fixed" colliders={false}
    position={[(hallEdge+deckEdge)/2, vault.position[1]+vault.scale[1]/2-.1, z]}>
    <CuboidCollider args={[gap/2,.1,width/2]} collisionGroups={SCENERY_GROUPS} />
    <mesh receiveShadow><boxGeometry args={[gap,.2,width]} /><meshStandardMaterial color="#514b42" roughness={.7} metalness={.34} /></mesh>
  </RigidBody>;
}

// The platform carries its lamp, and a gate that shuts the hall side once it leaves the floor.
function Cage({ object, run }: { object: LevelObject; run: GreenhouseRun }) {
  const [w,h,d] = object.scale, [x,y,z] = object.position;
  const gate = useRef<RapierRigidBody>(null);
  const lamp = useRef<PointLight>(null);
  const bulb = useRef<MeshBasicMaterial>(null);
  useFrame(() => {
    const power = MathUtils.smoothstep(run.lift, .1, 2);
    const standby = MathUtils.smoothstep(run.doorOpen,0,.55);
    if (lamp.current) lamp.current.intensity = 68*standby + 27*power;
    bulb.current?.color.set("#fff0ce").multiplyScalar(standby+power);
  });
  const last = useRef(0);
  const bars = useMemo(() => {
    const m = new Batch();
    // Keep a sightline from the trailing camera through the centre of the gate.
    for (let i=0; i<5; i++) m.box("#524634",0,.55,(i-2)*d/4,.055,1.1,.055);
    for (const level of [.13,.58,1.08]) m.box("#c59237",0,level,0,.08,.07,d);
    return m.build();
  }, [d]);
  useBeforePhysicsStep(() => {
    const shut = run.stage === "ascent" || run.lift > 0;
    gate.current?.setNextKinematicTranslation({ x:x-w/2-.12, y:shut ? y+h/2+run.lift : y-200, z });
  });
  // The capsule floats on a spring over the deck. Lift it together with the deck, once the
  // step has moved it: carried any earlier, the spring pulls the pilot back to the old height.
  useAfterPhysicsStep(() => {
    const climbed = run.lift - last.current;
    last.current = run.lift;
    if (climbed <= 0) return;
    const body = playerQuery.first?.rigidBody;
    if (!body) return;
    const p = body.translation();
    if (Math.abs(p.x-x) < w/2 && Math.abs(p.z-z) < d/2 && p.y > y+run.lift-climbed-.5) {
      body.setTranslation({ x:p.x, y:p.y+climbed, z:p.z }, true);
    }
  });
  return <>
    <Slider object={object} rise={() => run.lift}>
      <pointLight ref={lamp} position={[.7,h/2+3.05,0]} color="#ffebc7" intensity={0} distance={11} decay={2} />
      <mesh position={[w/2-.33,h/2+3.435,0]}><boxGeometry args={[.16,.08,2.2]} /><meshBasicMaterial ref={bulb} color="black" toneMapped={false} /></mesh>
    </Slider>
    <RigidBody ref={gate} type="kinematicPosition" position={[x-w/2-.12,y-200,z]} colliders={false}>
      <CuboidCollider position={[0,1.5,0]} args={[.08,1.5,d/2]} collisionGroups={SCENERY_GROUPS} />
      {bars && <mesh userData={{ camExcludeCollision: true }}>
        <IndustrialFinish source={bars} metal />
      </mesh>}
    </RigidBody>
  </>;
}

// Rock on every side of the shaft. The hall's doorway stays open below the lintel.
function Shaft({ cage, doorway }: { cage: LevelObject; doorway: number }) {
  const [w,h,d] = cage.scale, [x,y,z] = cage.position;
  const depth = -(y + h/2), t = .25;
  const walls: [position: [number,number,number], args: [number,number,number]][] = [
    [[x,-depth/2,z-d/2-t], [w/2+2*t,depth/2,t]],
    [[x,-depth/2,z+d/2+t], [w/2+2*t,depth/2,t]],
    [[x+w/2+t,-depth/2-.2,z], [t,depth/2-.2,d/2]],
    [[x-w/2-t,-(depth-doorway)/2,z], [t,(depth-doorway)/2,d/2]],
  ];
  return <RigidBody type="fixed" colliders={false}>
    {walls.map(([position,args], i) => <CuboidCollider key={i} position={position} args={args} collisionGroups={SCENERY_GROUPS} />)}
  </RigidBody>;
}

const DARK = new Color("#060b0d"), MIST=new Color("#566e6b");

// Daylight does not reach the bunker. Fade the sky's light, fog and backdrop with
// the camera's depth, and hand them back at the lip of the shaft. The editor
// passes its World Settings: there they change while the camera is below.
export function Gloom({ run, editor }: { run: GreenhouseRun; editor?: LevelEnvironment }) {
  const rig = useRef<{ scene: Scene; sky: Color; fog: number; env: number; hemi?: HemisphereLight; sun?: DirectionalLight;
    hemiBase: number; sunBase: number }>(undefined);
  const restore = () => {
    const r = rig.current;
    if (!r) return;
    if (r.hemi) r.hemi.intensity = r.hemiBase;
    if (r.sun) r.sun.intensity = r.sunBase;
    r.scene.environmentIntensity = r.env;
    if (r.scene.background instanceof Color) r.scene.background.copy(r.sky);
    if (r.scene.fog instanceof FogExp2) { r.scene.fog.color.copy(r.sky); r.scene.fog.density = r.fog; }
  };
  useEffect(() => restore, []);
  const known = useRef(editor);
  const { level } = useLevelSource(), fill = depthsLook(level.environment).fill;
  useFrame(({ scene, camera }, dt) => {
    if (!(scene.background instanceof Color)) return;
    if (!rig.current || known.current !== editor) {
      let hemi: HemisphereLight | undefined, sun: DirectionalLight | undefined;
      scene.traverse(o => {
        if (o instanceof HemisphereLight) hemi ??= o;
        if (o instanceof DirectionalLight) sun ??= o;
      });
      rig.current = { scene, sky: scene.background.clone(), fog: scene.fog instanceof FogExp2 ? scene.fog.density : 0, env: scene.environmentIntensity,
        hemi, sun, hemiBase: hemi?.intensity ?? 0, sunBase: sun?.intensity ?? 0 };
      if (editor) Object.assign(rig.current, { sky: new Color(editor.skyColor), fog: editor.fogDensity*EDITOR_FOG_SCALE, env: editor.envIntensity,
        hemiBase: editor.ambientIntensity, sunBase: editor.sunIntensity });
      known.current = editor;
    }
    const r = rig.current;
    const k = Math.max(0, Math.min(1, (-camera.position.y - 4) / 9));
    // In the editor the camera itself rides up the shaft.
    const lift = editor ? Math.max(0, camera.position.y+DEPTH-9) : run.lift;
    if (!k && (editor || !underground(run.stage))) {
      if (r.scene.environmentIntensity !== r.env) restore();
      return;
    }
    // Leave just enough reflected light for outlines. Once the cabin
    // climbs, the shaft returns to its usual fill and then to daylight.
    const dark = run.horde ? 1-MathUtils.smoothstep(lift,0,5) : 0;
    const well=MathUtils.smoothstep(lift,0,10);
    if (r.hemi) r.hemi.intensity = r.hemiBase * MathUtils.lerp(1,MathUtils.lerp(.16+.16*well,.016*fill,dark),k);
    if (r.sun) r.sun.intensity = r.sunBase * (1 - k);
    scene.environmentIntensity = r.env * MathUtils.lerp(1,MathUtils.lerp(.08,.006*fill,dark),k);
    scene.background.copy(r.sky).lerp(DARK, k).lerp(MIST,k*well);
    if (!(scene.fog instanceof FogExp2)) return;
    scene.fog.color.copy(scene.background);
    const density = r.fog + (.017 - r.fog) * k;
    scene.fog.density += (density - scene.fog.density) * Math.min(1, dt*3);
  });
  return null;
}

/** `still` is the editor's: nothing moves and it dims the sky by itself. */
export function BunkerWorks({ run, still=false }: { run: GreenhouseRun; still?: boolean }) {
  const { hatch, cage, hoist, headRail } = run.parts;
  const depth = run.depth;
  return <>
    {hatch && <Slider object={hatch} rise={() => (hatch.scale[1]+.1)*run.doorOpen} />}
    {cage && <Cage object={cage} run={run} />}
    {hoist && <Slider object={hoist} run={run} rise={() => run.lift} />}
    {run.horde && <Sill vault={run.horde.site.vault} cage={run.horde.site.cage} />}
    {run.horde && <Suspense fallback={null}><Victim horde={run.horde} /></Suspense>}
    {run.horde && <Armory cell={run.horde.site.cell} />}
    {cage && <Shaft cage={cage} doorway={8} />}
    {headRail && <Slider object={headRail} tall={2} rise={() => depth ? -4.5*Math.max(0, Math.min(1, (run.lift-depth+3)/3)) : 0} />}
    {cage && !still && <Gloom run={run} />}
  </>;
}
