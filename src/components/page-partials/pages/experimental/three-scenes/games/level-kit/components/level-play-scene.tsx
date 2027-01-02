import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { PoseLayer, type Motion } from "../../../character-controller/character-animation/pose-corrections";
import type { GeneratedMotion } from "../../../character-controller/character-animation/generated-motion";
import { CuboidCollider, CylinderCollider, Physics, RigidBody, useRapier, type RigidBodyAutoCollider } from "@react-three/rapier";
import { CharacterController } from "../../../character-controller/controller/character-controller";
import { FootIK } from "../../../character-controller/character-animation/foot-ik";
import { gpuShell } from "../../../character-controller/carry/item-outline-gpu";
import { useFlashlightKey } from "../../../character-controller/carry/flashlight-controls";
import { useTorch } from "../../../character-controller/carry/torch";
import { Flashlight } from "../../../character-controller/character-attachment/flashlight";
import { heroRig } from "../level.types";
import { heroModels } from "./hero-models";
import { WindExposure } from "../../arah/field-wind";
import { PlayMantle } from "../../arah/storm-mantle";
import { Cape } from "../../../character-controller/character-attachment/cape";
import { use, memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { storm, stormHeading } from "../storm";
import { StormWalk, type StormPose } from "../../../character-controller/character-animation/storm-walk";
import { StormLean, StormStep } from "../../../character-controller/character-animation/storm-walk-pose";
import { LevelPlaySounds, type PlayAudio } from "../audio/level-play-sounds";
import { useGLTF } from "@react-three/drei";
import { LiftPose } from "../../../character-controller/character-animation/lift-pose";
import { BracePose } from "../../../character-controller/character-animation/brace-pose";
import { PickupSequence } from "../../../character-controller/character-animation/pickup-sequence";
import { resetCarry, useCarry } from "../../../character-controller/carry/carry-store";
import { LooseItem } from "../../../character-controller/carry/loose-item";
import { CarryController } from "../../../character-controller/carry/carry-controller";
import { TurnInPlaceDriver } from "../../../character-controller/character-animation/turn-in-place";
import { Hang, HANG_CLIPS, MIRRORED } from "../../../character-controller/parkour/hang";
import { Landing, LANDING_CLIPS } from "../../../character-controller/parkour/landing";
import { Gait, GAIT_TAKES } from "../../../character-controller/character-animation/gait";
import { Leap, LEAP_CLIPS } from "../../../character-controller/parkour/leap";
import { ParkourFlow } from "../../../character-controller/parkour/flow";
import { FLOW_TAKES } from "../../../character-controller/parkour/flow-pose";
import { courseRetries, isFlowCourse } from "../flow-course";
import { selectWardrobe, useInventory } from "../inventory/inventory-store";
import { RoninWardrobe } from "../inventory/ronin-wardrobe";
import { ViterGear } from "./viter-gear";
import { SprintEffects } from "./sprint-effects";
import { outfitOf } from "../inventory/items";
import { portraitCamera } from "../inventory/portrait-camera";
import { PortraitRoom } from "../inventory/portrait-view";
import { RecordedPose } from "../../../character-controller/parkour/recorded-pose";
import { Traversal } from "../../../character-controller/parkour/traversal";
import { KNEEL, stance } from "../../../character-controller/stance/stance";
import { useStanceKeys } from "../../../character-controller/stance/use-stance-keys";
import { TraversalPose } from "../../../character-controller/parkour/traversal-pose";
import { RIFLE } from "../../../character-controller/rifle/rifle-config";
import { boot } from "../../../character-controller/rifle/boot-kick";
import { useRifleControls } from "../../../character-controller/rifle/rifle-controls";
import { RiflePose } from "../../../character-controller/rifle/rifle-pose";
import { RifleShots, type Surface } from "../../../character-controller/rifle/rifle-shots";
import type { BloodFx } from "../../../character-controller/rifle/rifle-blood";
import { swordDrive } from "../../../character-controller/rifle/sword-lunge";
import { useControlStore } from "@/components/common/game-controller/store/control-game-store";
import { isBlade, isSwordLook, loaded, swordWeight, WEAPONS } from "../../../character-controller/rifle/weapons";
import { PackedTorch, PackedWeapons } from "../../../character-controller/rifle/packed-weapons";
import { equipWeapon, rifleRuntime, toggleRifle, useRifle } from "../../../character-controller/rifle/rifle-store";
import { StarterHubCharacter } from "../../starter-hub/starter-hub-character";
import { FOUNDRY_URL } from "../foundry-model";
import { FoundryLine } from "../enemies/foundry-line";
import { OperatingFoundry, Banner } from "./foundry";
import { LevelEnemies } from "../enemies/level-enemies";
import { ENEMY_KINDS, enemyKindOf } from "../enemies/enemy-kinds";
import { Encounter, useVitals } from "../enemies/level-combat";
import { holdTorch, packed, resetLoadout, weaponKey, torchKey, useLoadout } from "../player-loadout";
import { FieldWeapons, type Nozzle } from "./field-weapons";
import { FALL_URLS, fallClips, playerFall } from "../enemies/player-fall";
import { starterHubCollision } from "../../starter-hub/starter-hub-collision";
import { sampleHubConfig } from "../../starter-hub/sample-hub.config";
import { FLASHLIGHT_DEFAULTS, levelEnvironment } from "../level-environment";
import { Quaternion, Vector3, type Group, type Object3D } from "three";
import { requestField } from "../landscape/desert-loader";
import { reliefOf } from "../landscape/reliefs";
import { type DesertField, liftSpawn, desertDefaults, desertLayout, isHeightfield } from "../landscape/desert";
import { DesertTrail, trackFootfalls } from "../landscape/desert-tracks";
import { StalkerTracks } from "../landscape/stalker-tracks";
import { bindFlashlightCasters, FLASHLIGHT_SHADOW_MASK, TERRAIN_SHADOW_MASK } from "../landscape/shadow-layers";
import { landingCamera } from "./arah-landing";
import { ArahRuins } from "./arah-ruins";
import { useBunkerTiles } from "../greenhouse/wall/tiles";
import { hallRoom } from "../greenhouse/wall/hall";
import { GreenhouseCanopy } from "../greenhouse/canopy";
import { startRoom } from "../greenhouse/wall/start-room";
import { masonry, MasonryField } from "../greenhouse/wall/fracture";
import { BunkerSurface, Rubble } from "../greenhouse/wall/masonry";
import { bunkerBlackout, GREENHOUSE_SPRINT, onRailcar, startGreenhouse } from "../greenhouse/run";
import { GreenhouseWorks, StaticDetails } from "../greenhouse/works";
import { GreenhouseOutland, SurfaceWorld, LandmarkMesh } from "../greenhouse/outland";
import { greenhouseDrive, isMover, railCamera } from "../greenhouse/railcar";
import { isProp } from "../greenhouse/landmarks";
import { RockMesh } from "../landscape/rock-mesh";
import { inRooms, useRoofs } from "../landscape/roofs";
import { Rooms } from "../landscape/rooms";
import { CragBody, CragMesh } from "../landscape/crag-mesh";
import { TreeBrush, TRUNK } from "../landscape/spruce";
import { ride, useRide } from "../vehicle/ride";
import { Truck, TruckSound } from "../vehicle/truck";
import { ExpeditionBeacon } from "./expedition-beacon";
import { DesertWindow } from "../landscape/desert-mesh";
import { SPAWN_CAPSULE_LIFT, spawnFromLevel } from "../level-objects";
import { SCENERY_GROUPS, SCENERY_QUERY } from "../physics-layers";
import { yawOf } from "../yaw";
import type { LevelDocument, LevelObject } from "../level.types";
import { useLevelSource, usePlaySession } from "../play-session";
import { isStill, StillShapes } from "./still-shapes";
import { WeaponRack } from "./weapon-rack";
import { DeformableSurface } from "./deformable-surface";
import { GlbModel, isShape, LevelPointLight, ShapeMesh } from "./level-object-view";
import { ObriiPilotCables, ObriiPilotCharacter, type ObriiPilotRig } from "./obrii-pilot-character";
import { obriiPilotRig } from "./obrii-pilot-rig";

/**
 * Level objects are scenery (what the player's ground / IK / flashlight rays
 * hit). Unlike the starter hub's `world` they also collide with scenery, or
 * Simulate bodies fall through the static floor. Rapier skips fixed–fixed pairs.
 */
const LEVEL_WORLD_GROUPS = SCENERY_GROUPS;
// Human bind heights in metres at the common 0.92 model scale.

/** How much of the storm reaches the hero: less behind a rock or a wall, none under a roof. */
function StormSense({ walk, model, heading }: { walk: StormWalk; model: RefObject<Group | null>; heading: number }) {
  const { world, rapier } = useRapier();
  const exposure = useMemo(() => new WindExposure(world, rapier, heading), [world, rapier, heading]);
  const head = useRef<Object3D | undefined>(undefined);
  useFrame((_, dt) => {
    const root = model.current?.parent;
    if (!head.current?.parent) head.current = root?.getObjectByName("mixamorigHead");
    if (!head.current || dt <= 0) return;
    // No wind behind the glass.
    storm.open = ride.active ? 0 : exposure.update(head.current, dt);
    walk.feel({ wind: storm.power * storm.open, gust: storm.gust, x: storm.x, z: storm.z }, Math.min(dt, .1));
  }, -3.9);
  return null;
}

function startPlaying(arah: boolean) {
  const state = usePlaySession.getState();
  if (state.playStatus !== "loading") return;
  const intro = arah && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  usePlaySession.setState({ playStatus: intro ? "landing" : "ready" });
}

function colliderFor(object: LevelObject): RigidBodyAutoCollider {
  switch (object.type) {
    case "box":
      return "cuboid";
    case "sphere":
      return "ball";
    case "glb":
      return object.physics === "dynamic" ? "hull" : "trimesh";
    default:
      // ramp, stairs (smooth slope for the character), cylinder
      return "hull";
  }
}

// Resolve the bunker module and textures before building all the meshes.
let bunker: Promise<typeof import("../greenhouse/wall/interior")> | undefined;
function BunkerAssets({ children }: { children: (module:typeof import("../greenhouse/wall/interior"))=>ReactNode }) {
  const interiors=bunker ??= import("../greenhouse/wall/interior");
  useBunkerTiles();
  return children(use(interiors));
}

export const PlayObject = memo(function PlayObject({ object, field }: { object: LevelObject; field?: MasonryField }) {
  const { position, rotation, scale, physics } = object;

  if (object.type === "playerStart" || object.type === "enemy" || object.type === "foundry") return null;
  if (object.type === "rocks") {
    return <group position={position} rotation={rotation}><RockMesh object={object} play /></group>;
  }
  if (object.type === "weaponRack") return <WeaponRack object={object} />;
  if (object.type === "beacon") return <group position={position} rotation={rotation} scale={scale}>
    <ExpeditionBeacon station={object} />
    {physics !== "none" && <RigidBody type="fixed" colliders={false}>
      <CuboidCollider args={[.33, 1.36, .33]} position={[0, 1.36, 0]} collisionGroups={SCENERY_GROUPS} />
    </RigidBody>}
  </group>;
  if (object.type === "banner") return <group position={position} rotation={rotation} scale={scale}><Banner /></group>;
  // The gorge and the hall draw these together: see `Chasm` and `Barrels`.
  if (isProp(object.landmark)) return null;
  if (object.landmark === "cliff") return <group position={position} rotation={rotation}>
    <group scale={scale}><CragMesh variant={object.variant} /></group>
    {physics !== "none" && <CragBody variant={object.variant} scale={scale} />}
  </group>;
  if (object.landmark === "truck") return <Truck object={object} />;
  if (object.type === "landmark") return <group position={position} rotation={rotation} scale={scale} userData={{ camExcludeCollision: true }}>
    <LandmarkMesh landmark={object.landmark} variant={object.variant} color={object.color} />
    {object.landmark === "spruce" && physics !== "none" && <RigidBody type="fixed" colliders={false}>
      <CylinderCollider args={[TRUNK.height / 2, TRUNK.radius]} position={[0, TRUNK.height / 2, 0]} collisionGroups={SCENERY_GROUPS} />
    </RigidBody>}
  </group>;
  if (object.pickup) {
    return (
      <Suspense fallback={null}>
        <LooseItem id={object.id} url={object.asset!} position={position} rotation={rotation} scale={scale} shell={gpuShell} />
      </Suspense>
    );
  }
  if (object.type === "pointLight") {
    return (
      <group position={position}>
        <LevelPointLight object={object} />
      </group>
    );
  }

  if (object.type === "deformable") {
    // the layer is visual (you sink in); a thin slab at its bottom carries you
    // even where there is no floor under it
    return (
      <>
        <group position={position} scale={scale}>
          <DeformableSurface object={object} />
        </group>
        <RigidBody type="fixed" colliders={false} position={position}>
          <CuboidCollider
            args={[scale[0] / 2, 0.05, scale[2] / 2]}
            position={[0, -0.05, 0]}
            collisionGroups={LEVEL_WORLD_GROUPS}
          />
        </RigidBody>
      </>
    );
  }

  const visual = (
    <group scale={scale}>
      {field && masonry(object)
        ? <BunkerSurface field={field} object={object} />
        : isShape(object) && <ShapeMesh object={object} />}
      {object.type === "glb" && <GlbModel asset={object.asset} ground={physics !== "dynamic"} />}
    </group>
  );

  if (physics === "none") {
    return (
      <group position={position} rotation={rotation}>
        {visual}
      </group>
    );
  }

  return (
    <RigidBody
      type={physics === "dynamic" ? "dynamic" : "fixed"}
      position={position}
      rotation={rotation}
      colliders={colliderFor(object)}
      friction={0.8}
      collisionGroups={LEVEL_WORLD_GROUPS}
    >
      {visual}
    </RigidBody>
  );
});

/** Flashlight candela at multiplier 1 (with decay 1: ~22 at 4 m, vs ~5 before). */
const FLASHLIGHT_BASE = 90;

const HANG_TAKES = { urls: HANG_CLIPS, mirrored: MIRRORED }, LANDING_TAKES = { urls: LANDING_CLIPS }, LEAP_TAKES = { urls: LEAP_CLIPS };
const SEAT_TAKES = { urls: { sit: "/3d-models/render-target-model/animations/Sitting.fbx" } };

// Add impact after the player's IK and remove it before the next animation
// sample, including before restoring saved Studio adjustments at priority -3.
function PlayerDamage({ encounter, grounded, model }: { encounter: Encounter; grounded: boolean; model: string }) {
  const anchor = useRef<Group>(null);
  const { reaction, bite } = encounter;
  const { scene } = useGLTF(model);
  const sources = useLoader(FBXLoader, FALL_URLS);
  const { world, rapier } = useRapier();
  const fall = useMemo(() => {
    const origin = new Vector3(), path = new Vector3(), rotation = new Quaternion();
    const probe = new rapier.Ball(.22);
    return playerFall(fallClips(scene, sources), (feet,head) => {
      origin.copy(feet).y += .36;
      path.subVectors(head,feet).setY(0);
      return !world.castShape(origin,rotation,path,probe,0,1,false,rapier.QueryFilterFlags.EXCLUDE_SENSORS,SCENERY_QUERY);
    });
  }, [scene, sources, world, rapier]);
  useFrame(() => { fall.restore(); bite.restore(); reaction.restore(); }, -4);
  useLayoutEffect(() => () => { fall.reset(); bite.reset(); reaction.reset(); }, [reaction, bite, fall]);
  useFrame((_, dt) => {
    const root = anchor.current?.parent;
    if (!root) return;
    if (encounter.down) fall.apply(root, encounter.fatalDirection, encounter.deathTime, stance.at);
    else {
      fall.reset();
      const step = usePlaySession.getState().playMenu ? 0 : dt;
      reaction.apply(root, step, 1, grounded);
      bite.apply(root, step, grounded);
    }
  });
  return <group ref={anchor} />;
}

const walkingInput = () => {
  const { forward, backward, leftward, rightward } = useControlStore.getState();
  return forward || backward || leftward || rightward;
};
const holdPosition = (_position: unknown, facing: number) => ({ vx: 0, vz: 0, facing });

function FreePose({ corrections, motion, clip }: { corrections: PoseLayer; motion: Motion; clip?: GeneratedMotion }) {
  const ref = useRef<Group>(null);
  const time = useRef(0);
  useFrame((_, dt) => {
    const root = ref.current?.parent;
    if (!root) return;
    if (clip && motion === "idle") {
      const session = usePlaySession.getState();
      if (!session.playMenu && session.playStatus === "ready") time.current += Math.min(dt, .1);
      corrections.apply(root, clip.id, time.current * 30 / (clip.frames - 1) % 1, undefined, clip);
    } else {
      time.current = 0;
      corrections.apply(root, `free.${motion}`, corrections.phase);
    }
  });
  return <group ref={ref} />;
}

export function LevelPlayScene() {
  // Fetch the animation pack alongside physics and the level geometry.
  const { level, character } = useLevelSource();
  useEffect(() => {
    RiflePose.preload();
    if (level.scenery === "greenhouse" || level.objects.some(o => o.type === "enemy" || o.type === "foundry"))
      useLoader.preload(FBXLoader, FALL_URLS);
    if (character !== "hub") ObriiPilotCharacter.preload();
  }, [character, level]);
  const [ready,setReady]=useState<{level: LevelDocument; spawn: LevelDocument["spawn"]; fields: Map<string, Map<string, DesertField>>}>();
  const hasDesert=level.objects.some(isHeightfield);
  useEffect(()=>{
    if (!hasDesert || ready?.level===level) return;
    // Start physics only when the whole initial window can support bodies,
    // including loose objects and spawns exactly on a tile boundary.
    const spawn = [...spawnFromLevel(level)] as LevelDocument["spawn"];
    const origin = new Vector3(...spawn);
    const fields=new Map<string, Map<string, DesertField>>();
    const cancel: (()=>void)[]=[];
    let pending=0;
    for (const object of level.objects) {
      if (!isHeightfield(object)) continue;
      const layout=desertLayout(object);
      const [cx,cz]=layout.locate(origin);
      const tiles=new Map<string, DesertField>();
      fields.set(object.id,tiles);
      const r=layout.radius;
      for (let z=cz-r;z<=cz+r;z++) for (let x=cx-r;x<=cx+r;x++) {
        pending++;
        cancel.push(requestField([layout.width,layout.depth,layout.settings,x,z,reliefOf(object)],0,field=>{
          // Tile mounts consume the initial map. Save the adjusted spawn now,
          // before a scene refresh can ask an already-mounted tile for it.
          if (x===cx && z===cz) liftSpawn(spawn,layout.tile(x,z),field,SPAWN_CAPSULE_LIFT);
          tiles.set(x+","+z,field);
          if (--pending===0) setReady({level,fields,spawn});
        }));
      }
    }
    return ()=>cancel.forEach(stop=>stop());
  },[level,hasDesert,ready]);
  // Solid GLBs must be loaded before their RigidBody mounts: Rapier builds
  // auto colliders once, and a still-loading model would leave the wireframe
  // placeholder's 1 m cube as the floor (the player falls through the rest).
  const solid = useMemo(() => [...new Set(level.objects.flatMap(o =>
    o.type === "foundry" ? [FOUNDRY_URL] : o.type === "glb" && o.asset && !o.pickup && o.physics !== "none" ? [o.asset] : []))], [level.objects]);
  if (hasDesert && ready?.level!==level) return null;
  const props={level,fields:ready?.fields,liftedSpawn:hasDesert ? ready?.spawn : undefined};
  const inside=level.id==="gh9-wall-review" || level.objects.some(o=>o.greenhouse==="cage");
  const scene = inside ? <BunkerAssets>{interior=><ReadyPlayScene {...props} interior={interior}/>}</BunkerAssets> : <ReadyPlayScene {...props} />;
  return solid.length ? <Suspense fallback={null}><SolidAssets urls={solid}>{scene}</SolidAssets></Suspense> : scene;
}

/**
 * Rapier gets a static object's auto collider one render after the body
 * (useEffect → setState), so a player spawned in the same commit falls for a
 * few steps with nothing below. On a slow first frame (shader compiles) that
 * is long enough to drop through a thin floor. Hold the player back until a
 * ray from the start hits the world; over empty space, give up after 2 s.
 */
function SpawnGate({ spawn, onReady }: { spawn: readonly number[]; onReady: (ready: boolean) => void }) {
  const { world, rapier } = useRapier();
  const gate = useMemo(() => ({
    ray: new rapier.Ray({ x: spawn[0], y: spawn[1] + 0.5, z: spawn[2] }, { x: 0, y: -1, z: 0 }),
    filter: SCENERY_QUERY,
    waited: 0,
    done: false,
  }), [rapier, spawn]);
  useFrame((_, delta) => {
    if (gate.done) return;
    gate.waited += Math.min(delta, 0.1);
    if (world.castRay(gate.ray, 1000, true, undefined, gate.filter) || gate.waited > 2) {
      gate.done = true;
      onReady(true);
    }
  });
  return null;
}

function SolidAssets({ urls, children }: { urls: string[]; children: ReactNode }) {
  useGLTF(urls);
  return children;
}

function ReadyPlayScene({level,fields,liftedSpawn,interior}: {
  interior?: typeof import("../greenhouse/wall/interior");
  liftedSpawn?: LevelDocument["spawn"];
  level: LevelDocument;
  fields?: Map<string, Map<string, DesertField>>;
}) {
  useRoofs(level.objects);
  const landing = usePlaySession(s => s.playStatus === "landing");
  const descend = useMemo(() => landingCamera(() => {
    if (usePlaySession.getState().playStatus === "landing") usePlaySession.setState({ playStatus: "ready" });
  }), []);
  const [cameraReady, setCameraReady] = useState(false);
  const [rifleReady, setRifleReady] = useState(false);
  const onRifleReady = useCallback(() => setRifleReady(true), []);
  const { character, testPose } = useLevelSource();
  const showcase = level.desertStyle === "twin-suns" && character === "viter";
  const playCamera = useMemo(() => ({
    snap: true, distance: showcase ? 3.55 : undefined,
    onReady: () => setCameraReady(true),
  }), [showcase]);
  const worldRef = useRef<Group>(null);
  useLayoutEffect(() => {
    if (worldRef.current) return bindFlashlightCasters(worldRef.current);
  }, []);
  const anchor = useRef<Group>(null);
  const footOrigin = useMemo(() => new Vector3(),[]);
  const { deserts, onPose, spawn, tracks } = useMemo(() => {
    const origin = new Vector3(...spawnFromLevel(level));
    const spawn = liftedSpawn ?? origin.toArray();
    const trails: DesertTrail[] = [];
    const deserts = level.objects.filter(isHeightfield).map(object => {
      const layout = desertLayout(object);
      const initial=fields!.get(object.id)!;
      const trail = layout.settings.trackDelay ? new DesertTrail(layout.settings) : undefined;
      if (trail) trails.push(trail);
      return {object, play:{initial,anchor,spawn:origin,groups:LEVEL_WORLD_GROUPS,trail}};
    });
    const fieldsOfSand = level.objects.filter(o => o.type === "deformable" && o.surface === "sand");
    const tracks = (trails.length || fieldsOfSand.length) && level.objects.some(o => o.type === "enemy" && ENEMY_KINDS[enemyKindOf(o)].footprints)
      ? new StalkerTracks(trails, fieldsOfSand) : undefined;
    return { deserts, onPose: trails.length ? trackFootfalls(trails) : undefined, spawn, tracks };
  }, [level,fields,liftedSpawn]);
  useEffect(() => () => tracks?.dispose(), [tracks]);
  const start = level.objects.find((o) => o.type === "playerStart");
  const pickups = useMemo(() => level.objects.filter((o) => o.pickup), [level.objects]);
  const torches = useMemo(() => pickups.filter((o) => o.pickup === "flashlight").map((o) => o.id), [pickups]);
  // A level with a flashlight lying in it starts without one; elsewhere it waits on the pack.
  const pickupIds = useMemo(() => pickups.map((o) => o.id), [pickups]);
  const begin = useCallback(() => startPlaying(level.id === "arah"), [level.id]);
  const handsBusy = useCarry(s => s.busy || s.held.some(id => !torches.includes(id)));
  const hasTorch = useCarry(s => s.held.some(id => torches.includes(id))
    || (testPose ? /^(lit|torch)\./.test(testPose) : !torches.length));
  const greenhouse = useMemo(() => startGreenhouse(level), [level]);
  const blackout = usePlaySession(s => bunkerBlackout(s.greenhouse?.stage ?? greenhouse?.stage));
  const flashlightOn = usePlaySession((s) => s.flashlightOn) && !blackout;
  useFlashlightKey(hasTorch && !blackout, torchKey);
  const sequence = useMemo(() => new PickupSequence(), []);
  const room = useMemo(()=>startRoom(greenhouse?.horde?.site.cell,level.objects),[greenhouse,level.objects]);
  const hall = useMemo(()=>greenhouse?.horde && hallRoom(greenhouse.horde.site,level.objects,room?.replaced),[greenhouse,level.objects,room]);
  const review = level.id === "gh9-wall-review";
  const field = useMemo(() => review || greenhouse?.horde || level.objects.some(masonry) ? new MasonryField() : undefined, [review,greenhouse,level.objects]);
  const slab = greenhouse?.horde && level.objects.find(o => o.greenhouse === "vault");
  const scenery = useMemo(() => {
    const surface: ReactNode[] = [], local: ReactNode[] = [], indoor: ReactNode[] = [], still: LevelObject[] = [], roomy = inRooms(level.objects);
    for (const o of level.objects) {
      if (room?.replaced.has(o) || hall?.replaced.has(o) || (greenhouse && isMover(greenhouse,o))) continue;
      if (greenhouse?.horde && o.type === "pointLight" && o.id.startsWith("gh9-bunker-")) continue;
      if (!greenhouse && !roomy.has(o) && isStill(o)) { still.push(o); continue; }
      // Keep physics, movable objects, shaft landmarks and lights mounted.
      // Skip the surface geometry as one subtree during the bunker fight.
      const batch = greenhouse?.horde && o.id.startsWith("gh9-") && o.position[1] >= -4
        && (o.type === "landmark" || (o.physics === "static" && isShape(o))) ? surface : roomy.has(o) ? indoor : local;
      if (o !== room?.cell && o.greenhouse && isShape(o))
        batch.push(<StaticDetails object={o} key={"trim-"+o.id} />);
      if (!isHeightfield(o)) batch.push(<PlayObject key={o.id} object={o} field={field} />);
    }
    return {surface,local,indoor,still};
  },[level.objects,field,greenhouse,room,hall]);
  const drive = useMemo(() => greenhouse ? greenhouseDrive(greenhouse, sequence.drive) : sequence.drive, [greenhouse, sequence]);
  const strikeDrive = useMemo(() => swordDrive(drive, walkingInput), [drive]);
  const chase = useMemo(() => greenhouse && railCamera(greenhouse), [greenhouse]);
  const riding = usePlaySession(s => onRailcar(s.greenhouse?.stage));
  const onFoot = usePlaySession(s => s.greenhouse?.onFoot);
  const greenhouseOnFoot = level.scenery === "greenhouse" && (!riding || onFoot);
  useEffect(() => {
    resetCarry();
    return () => {
      sequence.cancel();
      resetCarry();
    };
  }, [sequence]);
  // The torch goes dark while it changes hands, and comes on once it is held.
  const lightOff = useCallback(() => usePlaySession.setState({ flashlightOn: false }), []);
  const onTaken = useCallback(
    (id: string) => torches.includes(id) && usePlaySession.setState({ flashlightOn: useTorch.getState().out }),
    [torches],
  );
  const env = levelEnvironment(level.environment);
  // a physical light: compensate the world exposure so "darker night" doesn't dim the torch
  const flashlightIntensity =
    (FLASHLIGHT_BASE * (env.flashlightIntensity ?? FLASHLIGHT_DEFAULTS.intensity)) / Math.max(0.05, env.exposure);
  const flashlightRange = env.flashlightRange ?? FLASHLIGHT_DEFAULTS.range;
  const turnDriver = useMemo(() => new TurnInPlaceDriver(), []);
  const traversal = useMemo(() => new Traversal(), []);
  const hang = useMemo(() => new Hang(), []);
  const drop = useMemo(() => new Landing(), []);
  const leap = useMemo(() => new Leap(), []);
  const flow = useMemo(() => {
    if (character !== "viter") return;
    const move = new ParkourFlow();
    if (isFlowCourse(level)) move.retry = courseRetries(level, obriiPilotRig.centre);
    return move;
  }, [character, level]);
  const gait = useMemo(() => new Gait(), []);
  const hasTruck = level.objects.some(o => o.landmark === "truck");
  const [onEdge, setHanging] = useState(false);
  // At the wheel the hands are as busy as on an edge.
  const seated = useRide(s => s.phase !== "out"), hanging = onEdge || seated;
  const pilot = character !== "hub";
  const modelPath = heroModels[character];
  useLayoutEffect(() => selectWardrobe(character === "ronin" || character === "viter" ? character : "field"), [character]);
  const worn = useInventory(s => s.worn), inventory = useInventory(s => s.open);
  const outfit = useMemo(() => character === "arah" ? outfitOf(worn) : undefined, [character, worn]);
  const portraitView = useMemo(() => portraitCamera(anchor), []);
  const orbit = usePlaySession(s => s.orbit);
  const camera = useThree(s => s.camera);
  useLayoutEffect(() => {
    if (!orbit) return;
    // Use a longer portrait lens for inspection, preserving the player's aiming FOV.
    const zoom = camera.zoom;
    camera.zoom = 2.15;
    camera.updateProjectionMatrix();
    return () => { camera.zoom = zoom; camera.updateProjectionMatrix(); };
  }, [orbit, camera]);
  const inspectView = useMemo(() => orbit?.frame(anchor), [orbit]);
  const dune = deserts.find(d => d.object.type === "desert")?.object;
  const heading = dune ? (dune.desert?.wind ?? desertDefaults.wind) * Math.PI / 180 - dune.rotation[1] : env.storm ? stormHeading(env.storm) : 0;
  // Cloth and hair feel the storm as strongly as the wind over the dunes.
  const windy = !!dune || env.preset === "desert" || !!env.storm;
  const stormWalk = useMemo(() => env.storm?.power ? new StormWalk() : undefined, [env.storm?.power]);
  const poses = level.poses?.[heroRig(character)];
  // Only Play launched from a generated clip rehearses it while standing still.
  const practice = level.poses?.motions?.[heroRig(character)]?.find(clip => clip.id === testPose);
  const corrections = useMemo(() => poses || practice ? new PoseLayer(poses) : undefined, [poses, practice]);
  useFrame(() => corrections?.restore(), -3);
  useLayoutEffect(() => () => corrections?.restore(), [corrections]);
  const [pilotRig, setPilotRig] = useState<ObriiPilotRig | null>(null);
  // 1 takes the rifle out (any Mixamo rig); the torch waits in the pocket
  const down = useVitals(s => s.hp === 0);
  const throwing = useLoadout(s => s.throwing);
  const nozzle = useRef<Nozzle>(null);
  useRifleControls(usePlaySession(s => s.playStatus !== "finished"), down || throwing || hanging, weaponKey);
  useEffect(() => {
    resetLoadout(start?.weapon, !!greenhouse?.horde);
    if (testPose?.startsWith("rifle.")) useRifle.setState({ armed: true });
    else if (!testPose && start && isBlade(start.blade)) {
      useLoadout.setState({sheathed:loaded(start.weapon ?? "ak")});
      if (isSwordLook(start.swordLook)) useRifle.setState({ look: start.swordLook });
      equipWeapon(loaded(start.blade));
    }
    else if (!testPose && start?.weapon) equipWeapon(loaded(start.weapon));
    return () => resetLoadout();
  }, [testPose, start, greenhouse]);
  const onPack = packed(useRifle(s => s.weapon), {
    sheathed: useLoadout(s => s.sheathed), spare: useLoadout(s => s.spare),
  });
  const armed = useRifle((s) => s.armed);
  const equipping = useRifle((s) => s.equipping);
  const aiming = useRifle((s) => s.aiming);
  const firing = useRifle((s) => s.firing);
  const blocking = useRifle((s) => s.blocking);
  const kicking = useRifle((s) => s.kicking);
  useStanceKeys(usePlaySession(s => s.playStatus === "ready") && !down && !hanging, flow);
  const melee = WEAPONS[useRifle(s => s.weapon)].melee;
  // A swing, a guard and a drawn blade on the ground all need the legs.
  useEffect(() => {
    if (armed && melee && (firing || blocking || stance.isProne)) stance.stand();
  }, [armed, melee, firing, blocking]);
  // An arm needs room for a throw.
  useEffect(() => { if (throwing && stance.isProne) stance.want = KNEEL; }, [throwing]);
  // Both hands are for the edge: the weapon goes on the back and returns after.
  useEffect(() => {
    if (!hanging) return;
    const { armed } = useRifle.getState();
    if (armed) toggleRifle();
    // A weapon chosen a moment ago waits as well, and comes out by itself.
    rifleRuntime.handsFull = true;
    return () => {
      rifleRuntime.handsFull = false;
      if (armed && !rifleRuntime.change && !useRifle.getState().armed) toggleRifle();
    };
  }, [hanging]);
  useEffect(() => {
    hang.onChange = setHanging;
    // A strike from above has its own landing.
    drop.blocked = () => {
      const { armed, weapon, firing } = useRifle.getState();
      return armed && WEAPONS[weapon].melee && firing;
    };
    leap.yields = drop.blocked;
  }, [hang, drop, leap]);
  useEffect(() => {
    if (!down) return;
    ride.drop();
    hang.cancel();
    drop.cancel();
    leap.cancel();
    gait.cancel();
    flow?.cancel();
  }, [down, hang, drop, leap, gait, flow]);
  // Back on the feet at the checkpoint.
  useEffect(() => { if (!down) stance.reset(); }, [down]);
  const combatStance = aiming || firing || blocking || kicking;
  const sprintSpeed = greenhouseOnFoot ? GREENHOUSE_SPRINT[pilot ? "pilot" : "hub"] : (pilot ? obriiPilotRig.runSpeed : 8);
  // The pilot walks on W and runs on Shift. The hub rig runs at both speeds.
  const walkMultiplier = !pilot ? .85 : combatStance ? obriiPilotRig.aimWalkMultiplier
    : obriiPilotRig.runSpeed * obriiPilotRig.walkMultiplier / sprintSpeed;
  // A blade turns the whole body into its lunges and guard: only the other hands walk sideways.
  const strafe = !down && !(armed && melee);
  // Picked up from the ground it is in the hand at once, unless that holds a weapon.
  useLayoutEffect(() => {
    const out = hasTorch && !useRifle.getState().armed && (torches.length > 0 || !!testPose);
    useTorch.setState({ has: hasTorch, wanted: out, out });
    return () => useTorch.setState(useTorch.getInitialState());
  }, [hasTorch, torches, testPose]);
  useEffect(() => { if (armed) holdTorch(false); }, [armed]);
  const torchOut = useTorch(s => s.out) && !throwing && !hanging;
  useEffect(() => { stance.torch = torchOut; }, [torchOut]);
  // Fighting feet stand and step as the weapon asks.
  useLayoutEffect(() => {
    gait.armed = armed;
    gait.allowed = !down && !combatStance && !throwing && !hanging && !(armed && melee);
  }, [gait, armed, down, combatStance, throwing, hanging, melee]);
  // footsteps, rifle, impacts, wind (see audio/level-play-sounds)
  const audio = useRef<PlayAudio>({});
  const blood = useRef<BloodFx>(null);
  const enemies = useMemo(() => level.objects.filter((o) => o.type === "enemy"), [level.objects]);
  const lines = useMemo(() => level.objects.filter(o => o.type === "foundry").map(o => new FoundryLine(o)), [level.objects]);
  const combat = !!greenhouse || enemies.length > 0 || lines.length > 0;
  const encounter = useMemo(() => Object.assign(new Encounter(spawn, level.enemyHealth, level.id), { blood }), [spawn, level.enemyHealth, level.id]);
  useLayoutEffect(() => {
    if (!flow) return;
    flow.allowed = !down && !handsBusy && !armed && !equipping && !torchOut && !throwing && !hanging && !combatStance && !inventory && !riding;
  }, [flow, down, handsBusy, armed, equipping, torchOut, throwing, hanging, combatStance, inventory, riding]);
  // the player waits until the floor under the start has a collider
  const [grounded, setGrounded] = useState(false);
  const onImpact = useCallback(
    (surface: Surface, point: Vector3, moved: boolean) => audio.current.sfx?.impact(surface, point, moved), []);

  return (
    <>
      {/* Physics, then follow camera (-1), then the pose and crosshair ray. */}
      <Physics interpolate updatePriority={-2} gravity={[0, -9.81, 0]} numSolverIterations={8}>
        {/* snowDeformers: these meshes dig into snow / sand */}
        <group ref={worldRef} userData={{ snowDeformers: true }}>
          {deserts.map(props => <DesertWindow key={props.object.id} {...props} />)}
          {(review || room) && field && interior && <interior.WallReview field={field} room={room} />}
          {field && <Rubble field={field} review={review} origin={room?.origin} floor={slab ? slab.position[1]+slab.scale[1]/2 : review ? 0 : undefined} />}
          {(level.id === "arah" || level.scenery === "arah") && <ArahRuins />}
          {level.scenery === "greenhouse" && <SurfaceWorld run={greenhouse} blackout={blackout}>
            <GreenhouseCanopy />
            <GreenhouseOutland run={greenhouse} fog={env.fogDensity} />
            {scenery.surface}
          </SurfaceWorld>}
          {greenhouse && <GreenhouseWorks run={greenhouse} encounter={encounter} audio={audio} blood={blood} />}
          {lines.map(line => <OperatingFoundry key={line.site.id} line={line} />)}
          {scenery.local}
          {!!scenery.still.length && <StillShapes objects={scenery.still} />}
          {!!scenery.indoor.length && <Rooms>{scenery.indoor}</Rooms>}
          {greenhouse && hall && field && interior && <interior.Hall hall={hall} run={greenhouse} field={field} encounter={encounter} audio={audio} objects={level.objects} />}
        </group>

        <SpawnGate spawn={spawn} onReady={setGrounded} />
        {grounded && combat && <Suspense fallback={null}>
          <LevelEnemies lines={lines} objects={enemies} encounter={encounter} audio={audio} blood={blood} playerAnchor={anchor} tracks={tracks} />
        </Suspense>}
        {grounded && <Suspense fallback={null}><CharacterController
          // a different rig needs a fresh capsule
          key={character}
          startPosition={spawn}
          cameraStart={playCamera}
          cameraCollisionGroups={flow?.retry || greenhouseOnFoot || level.id === "gh9-wall-review" || level.objects.some(o=>o.type==="glacier") ? SCENERY_QUERY : undefined}
          constrainCamera={inspectView ?? (inventory ? portraitView : landing ? descend : riding ? chase : seated ? ride.camera : undefined)}
          startModelRotationY={start ? yawOf(start.rotation) : 0}
          gravityScale={3}
          // facing the sights (aiming or firing) the legs strafe at the aimed walk's pace
          moveSpeed={combatStance ? RIFLE.aimMoveSpeed : sprintSpeed}
          walkSpeedMultiplier={walkMultiplier}
          maxStepHeight={0.32}
          floatHeight={0.4}
          friction={0}
          jumpHeight={pilot ? obriiPilotRig.jumpHeight : 2.2}
          {...(pilot && { capsuleHalfHeight: obriiPilotRig.capsuleHalfHeight, capsuleRadius: obriiPilotRig.capsuleRadius })}
          cameraShoulderOffset={down ? 0 : armed ? RIFLE.shoulderOffset : torchOut && flashlightOn ? 0.6 : 0}
          cameraTargetDrop={down && !encounter.reduceMotion ? (pilot ? .96 : 1.27)
            : showcase && !armed && !torchOut ? .42 : 0}
          turnToCamera={!down && (throwing || kicking ? "always" : armed ? combatStance && "always" : torchOut && flashlightOn)}
          strafe={strafe}
          turnDriver={turnDriver}
          traversal={traversal}
          hang={hang}
          carried={ride.seat}
          landing={drop}
          leap={leap}
          flow={flow}
          gait={pilot ? gait : undefined}
          weather={stormWalk}
          stance={stance}
          guidedMovement={down ? holdPosition : strikeDrive}
          capsuleCollisionGroups={starterHubCollision.player}
          raycastFilterGroups={[1]}
          raycastMembershipGroup={0}
          renderCharacter={({ modelRef, controllerState }) => {
            const vaulting = !!controllerState.isTraversing;
            const motion = vaulting || !controllerState.isGrounded ? "air" : !controllerState.isMoving ? "idle"
              : pilot && !controllerState.isSprinting ? "walk" : "run";
            const stormPose = (): StormPose => ({
              moving: controllerState.isMoving, running: motion === "run", walking: motion === "walk" && !armed && !combatStance,
              free: { left: !armed && !equipping && !throwing && !inventory, right: !armed && !equipping && !throwing && !torchOut && !inventory },
              enabled: !down && !vaulting && !hanging && controllerState.isGrounded && !stance.low && !drop.weight(),
            });
            return (
              <group
                ref={modelRef}
                userData={{ snowDeformers: true }}
                position={[0, pilot ? -obriiPilotRig.centre + 0.005 : sampleHubConfig.modelOffsetY, 0]}
                scale={pilot ? obriiPilotRig.scale : sampleHubConfig.modelScale}
              >
                <group ref={anchor} />
                {pilot ? (
                  <ObriiPilotCharacter hero={character} outfit={outfit} ronin={character === "ronin" ? worn : undefined} sprintSpeed={sprintSpeed} corrections={corrections}
                    controllerState={controllerState} onRig={setPilotRig} turnDriver={turnDriver} gait={gait} storm={stormWalk} />
                ) : (
                  <StarterHubCharacter sprintSpeed={greenhouseOnFoot ? sprintSpeed : undefined}
                    corrections={corrections} controllerState={controllerState} turnDriver={turnDriver} />
                )}
                {/* the lift plays over locomotion, before the feet and the hand-held item */}
                <LiftPose sequence={sequence} />
                {stormWalk && <StormSense walk={stormWalk} model={anchor} heading={heading} />}
                {stormWalk && <StormStep walk={stormWalk} pose={stormPose} />}
                {/* Place the feet after locomotion and before aiming the rifle. */}
                <RiflePose
                  stance={stance}
                  darkRoom={blackout}
                  travel={pilot ? obriiPilotRig.rifleTravel : greenhouseOnFoot ? sampleHubConfig.rifleTravel : undefined}
                  onMagazineLand={(at, sand) => audio.current.sfx?.magazine(sand ? "sand" : "floor", at)}
                  onPrepared={cameraReady ? onRifleReady : undefined}
                  corrections={corrections}
                  isMoving={controllerState.isMoving}
                  isSprinting={controllerState.isSprinting}
                  strafe={strafe}
                  gait={pilot ? gait : undefined}
                  isGrounded={controllerState.isGrounded}
                  animTimeScale={controllerState.animTimeScale}
                >
                  <FootIK
                    rest={pilot ? obriiPilotRig.footRest : sampleHubConfig.footRest}
                    isStanding={() => !controllerState.isMoving && !controllerState.isJumpPreparing && !turnDriver.active && !boot.weight()
                      && (!WEAPONS[useRifle.getState().weapon].melee || !swordWeight(rifleRuntime.sinceShot, rifleRuntime))}
                    onPose={(solver,grounded,query,delta) => {
                      if (!anchor.current) return;
                      const root = anchor.current.getWorldPosition(footOrigin);
                      // heel strikes and landings → footstep sounds
                      audio.current.footfalls?.feel(solver, grounded, controllerState.isMoving, root, delta);
                      onPose?.(
                        solver, grounded, query, root,
                        controllerState.isMoving, delta, modelRef.current?.rotation.y ?? 0, turnDriver.active, motion === "walk",
                      );
                    }}
                    enabled={controllerState.isGrounded && !vaulting}
                    lifted={() => stance.at > 1}
                    rayGroups={[1]}
                  />
                </RiflePose>
                {!seated && ((character !== "ronin" && character !== "viter") || worn.back) && <>
                  <PackedWeapons weapons={onPack} />
                  {hasTorch && <PackedTorch />}
                </>}
                <TraversalPose move={traversal} carrying={armed || equipping || torchOut}
                  model={modelPath} />
                {pilot && <RecordedPose order={.5} move={gait} takes={GAIT_TAKES} carrying={armed || equipping ? "both" : torchOut && "right"}
                  model={modelPath} />}
                <RecordedPose order={1} move={hang} takes={HANG_TAKES} carrying={false}
                  model={modelPath} />
                <RecordedPose order={2} move={drop} takes={LANDING_TAKES} carrying={armed ? "both" : torchOut && "right"}
                  model={modelPath} />
                <RecordedPose order={3} move={leap} takes={LEAP_TAKES} carrying={armed ? "both" : torchOut && "right"}
                  model={modelPath} />
                {flow && <RecordedPose order={4} move={flow} takes={FLOW_TAKES} carrying={armed ? "both" : torchOut && "right"}
                  model={modelPath} />}
                {hasTruck && <RecordedPose order={5} move={ride} takes={SEAT_TAKES} carrying={false} model={modelPath} />}
                {corrections && !down && !vaulting && !armed && !equipping && !torchOut && <FreePose corrections={corrections} motion={motion} clip={practice} />}
                {stormWalk && <StormLean walk={stormWalk} pose={stormPose} />}
                <BracePose state={controllerState} stance={stance} torch={torchOut && (flashlightOn ? "lit" : "off")} enabled={!down && !throwing && !vaulting && !hanging} wallGroups={SCENERY_QUERY} />
                {combat && <PlayerDamage encounter={encounter} grounded={controllerState.isGrounded}
                  model={modelPath} />}
                {/* The flashlight reads its world transform from the final wrist pose. */}
                {/* in the air the jump/fall animation owns the arm (aim would cut through the head) */}
                {hasTorch && (
                  <Flashlight
                    equipped={torchOut}
                    motion={motion}
                    corrections={down ? undefined : corrections}
                    on={flashlightOn}
                    // During blackout keep the lamp's map alive without drawing world casters.
                    shadowLayerMask={blackout ? TERRAIN_SHADOW_MASK : FLASHLIGHT_SHADOW_MASK}
                    aim={!down && !vaulting && controllerState.isGrounded}
                    running={pilot ? controllerState.isSprinting : controllerState.isMoving}
                    aimRayGroups={[1]}
                    intensity={flashlightIntensity}
                    distance={flashlightRange}
                    decay={1}
                    angle={0.48}
                  />
                )}
                {greenhouse?.horde && <FieldWeapons nozzle={nozzle} encounter={encounter} audio={audio} />}
                {/* Cloth reads the final pose after IK and hit reactions. */}
                {!pilot && <Cape />}
                {outfit && <PlayMantle outfit={outfit} heading={heading} desert={windy} />}
                {character === "viter" && <ViterGear heading={heading} desert={windy} indoors={blackout || review} />}
                {character === "ronin" && <RoninWardrobe worn={worn} grounded={controllerState.isGrounded}
                  light={blackout ? 0 : Math.min(1, env.ambientIntensity * 2)}
                  heading={heading} desert={windy} />}
              </group>
            );
          }}
        /></Suspense>}
        {/* Wait for the player's lights before compiling the world-space effects. */}
        <group visible={cameraReady} userData={{ camExcludeCollision: true }}>
          {flow && <SprintEffects flow={flow} />}
          <RifleShots
            onFlame={(from, target) => nozzle.current?.fire(from, target)}
            cameraRecoil={encounter.recoil}
            bloodRef={blood}
            onPrepared={rifleReady ? begin : undefined}
            onImpact={onImpact}
            onFracture={field && ((p,n)=>field.shoot(p,n))}
            onBladeHit={(point,metal,force,side) => {
              if (!encounter.reduceMotion) encounter.recoil.blade(force,side);
              audio.current.sfx?.bladeHit(point,metal,force);
            }}
            onSlam={(point, weight) => {
              if (!encounter.reduceMotion) encounter.recoil.slam(weight);
              audio.current.sfx?.swordSlam(point);
            }}
            onSawHit={(point, metal) => audio.current.sfx?.sawHit(rifleRuntime, point, metal)}
            onShot={(muzzle, end) => {
              encounter.playerShot(muzzle, end);
              audio.current.shot?.(muzzle);
            }}
            onCasing={(at, sand) => audio.current.sfx?.casing(sand ? "sand" : "floor", at)}
          />
        </group>
        {level.objects.some(o => o.landmark === "spruce") && <TreeBrush actor={anchor} />}
        <PortraitRoom model={anchor} groups={SCENERY_QUERY} />
        <LevelPlaySounds audio={audio} desert={!!dune} />
        {hasTruck && <TruckSound audio={audio} />}
        <CarryController enabled={!down && !throwing} shiftToToss={!!greenhouse?.horde} items={pickupIds} sequence={sequence} onPick={lightOff} onTaken={onTaken} onThrow={lightOff} />
        {/* world space, after the controller has posed the rig */}
        {character === "obrii" && pilotRig && <ObriiPilotCables rig={pilotRig} />}
      </Physics>
    </>
  );
}
