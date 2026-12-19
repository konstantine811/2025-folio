import { useGLTF } from "@react-three/drei";
import { useFrame, useLoader } from "@react-three/fiber";
import { CapsuleCollider, interactionGroups, RigidBody, useRapier, type RapierRigidBody } from "@react-three/rapier";
import { memo, Suspense, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { AdditiveBlending, MathUtils, Vector3, type Group, type Mesh } from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { usePlayerPositionStore } from "../../../character-controller/physics-world/usePlayerPositionStore";
import { URLS } from "../../../character-controller/rifle/rifle-animation";
import type { BloodFx } from "../../../character-controller/rifle/rifle-blood";
import { RIFLE_MODEL } from "../../../character-controller/rifle/rifle-config";
import { registerTarget, TARGET_GROUP, targetOf } from "../../../character-controller/rifle/rifle-targets";
import { sampleHubConfig } from "../../starter-hub/sample-hub.config";
import type { PlayAudio } from "../audio/level-play-sounds";
import type { StalkerTracks } from "../landscape/stalker-tracks";
import type { LevelObject } from "../level.types";
import { useLevelEditorStore } from "../use-level-editor-store";
import { createEnemyRig, enemyClips, FALL_URLS } from "./enemy-animation";
import { EnemyBrain } from "./enemy-brain";
import { enemyPhase } from "./enemy-tactics";
import { enemyTerrain, RADIUS, type Terrain } from "./enemy-navigation";
import { SandStalker } from "./sand-stalker";
import { type Encounter, hpAfterHit, useEnemyRoster } from "./level-combat";

const WORLD = interactionGroups(0, [1]);
const BODY = interactionGroups([2, TARGET_GROUP], [0]);
// Player (0), scenery (1) and other living enemies. Exclude the shooter.
const SHOT = interactionGroups([0, 1], [0, 1, TARGET_GROUP]);
const FORWARD = new Vector3(0, 0, 1);

type Props = {
  object: LevelObject;
  label: string;
  source: Group;
  clips: ReturnType<typeof enemyClips>;
  rifle: Group;
  terrain: Terrain;
  crowd: Set<EnemyBrain>;
  encounter: Encounter;
  audio: RefObject<PlayAudio>;
};

const Enemy = memo(function Enemy({ object, label, source, clips, rifle, terrain, crowd, audio, encounter }: Props) {
  const { world, rapier } = useRapier();
  const body = useRef<RapierRigidBody>(null);
  const flash = useRef<Mesh>(null);
  const tracer = useRef<Mesh>(null);
  const data = useMemo(() => ({ target: object.id }), [object.id]);
  const actor = useMemo(() => {
    const phase = enemyPhase(object.id);
    const brain = new EnemyBrain(new Vector3(...object.position), object.rotation[1], phase, label, encounter.experience);
    const rig = createEnemyRig(source, rifle, clips, phase);
    rig.root.rotation.y = brain.yaw;
    return {
      torso: rig.root.getObjectByName("mixamorigSpine1") ?? rig.head,
      brain, rig, health: encounter.enemyHealth, dead: -1, fallDuration: 0, placed: false,
      flash: 0, fired: false,
      ray: new rapier.Ray(new Vector3(), new Vector3()), dir: new Vector3(),
    };
  }, [object, label, source, rifle, clips, rapier, encounter]);
  const { brain, rig } = actor;

  useLayoutEffect(() => {
    crowd.add(brain);
    const release = registerTarget(object.id, ({ point, dir, normal }) => {
      if (actor.dead >= 0) return;
      // the visible body, not the wider capsule
      const met = rig.surface.locate(point, dir);
      const headshot = met ? /head|neck/i.test(met.bone.name) : point.y > rig.head.getWorldPosition(actor.dir).y - 0.13;
      const wound = { point: met?.point ?? point, normal: met?.normal ?? normal, bone: met?.bone, headshot };
      actor.health = hpAfterHit(actor.health);
      const player = usePlayerPositionStore.getState().position;
      if (player) brain.alert(player, true);
      if (actor.health > 0) return wound;
      const front = Math.sin(brain.yaw) * dir.x + Math.cos(brain.yaw) * dir.z < 0;
      actor.fallDuration = rig.fall(front, headshot);
      actor.dead = 0;
      crowd.delete(brain);
      body.current?.collider(0)?.setEnabled(false);
      // the pool spreads under the chest once the body is down
      return { ...wound, killed: { torso: actor.torso, settle: actor.fallDuration * 0.8 } };
    });
    return () => {
      release();
      crowd.delete(brain);
    };
  }, [object.id, actor, brain, rig, crowd]);

  function fire() {
    const { muzzle } = rig;
    const { ray, dir } = actor;
    // A guard can see over cover with the muzzle still behind it.
    if (!terrain.clear(brain.eye, muzzle)) return brain.blocked();
    ray.origin = muzzle;
    ray.dir = dir.subVectors(brain.lastKnown, muzzle).normalize();
    const ahead = world.castRay(ray, muzzle.distanceTo(brain.lastKnown), true, undefined, SHOT, undefined, body.current!);
    if (ahead && (ahead.collider.parent()?.userData as { type?: string })?.type !== "player") return brain.blocked();
    dir.x += MathUtils.randFloatSpread(0.145);
    dir.y += MathUtils.randFloatSpread(0.105);
    dir.z += MathUtils.randFloatSpread(0.145);
    dir.normalize();
    const hit = world.castRay(ray, 52, true, undefined, SHOT, undefined, body.current!);
    const other = hit?.collider.parent();
    if (targetOf(other?.userData)) return brain.blocked();
    brain.fired();
    actor.fired = true;
    actor.flash = 0.055;
    audio.current.sfx?.enemyShot(muzzle);
    if (other && (other.userData as { type?: string })?.type === "player") encounter.hit(other);
    if (flash.current) {
      flash.current.position.copy(muzzle);
      flash.current.visible = true;
    }
    if (tracer.current) {
      const length = Math.min(2.6, hit?.timeOfImpact ?? 2.6);
      tracer.current.position.copy(muzzle).addScaledVector(dir, length / 2);
      tracer.current.quaternion.setFromUnitVectors(FORWARD, dir);
      tracer.current.scale.z = length;
      tracer.current.visible = true;
    }
  }

  useFrame(({ camera }, frameDelta) => {
    const dt = Math.min(frameDelta, 0.1);
    rig.updateDetail(camera.position.distanceToSquared(brain.position));
    if (actor.flash > 0 && (actor.flash -= dt) <= 0) {
      if (flash.current) flash.current.visible = false;
      if (tracer.current) tracer.current.visible = false;
    }
    if (actor.dead >= 0) {
      if (actor.dead < actor.fallDuration) rig.falling(dt);
      actor.dead += dt;
      return;
    }
    const p = brain.position;
    if (!actor.placed) {
      const floor = terrain.ground(p.x, p.z, p.y + 0.38, 1000);
      if (!floor) return;
      p.y = floor.y;
      terrain.place(brain);
      brain.home.copy(p);
      body.current?.setTranslation(p, true);
      actor.placed = true;
    }
    const player = usePlayerPositionStore.getState().position;
    const { playStatus, playMenu } = useLevelEditorStore.getState();
    if (!player || playStatus !== "ready" || playMenu) return;
    const canFire = brain.update(dt, player, terrain, crowd, encounter.sight.upperBody);
    body.current?.setNextKinematicTranslation(p);
    rig.root.rotation.y = brain.yaw;
    rig.animate(dt, brain.velocity, brain.aiming ? brain.lastKnown : null, actor.fired, brain.reload, brain.flinch, terrain.ground);
    actor.fired = false;
    if (canFire) fire();
  });

  return (
    <>
      <RigidBody ref={body} type="kinematicPosition" colliders={false} position={object.position} userData={data}>
        <CapsuleCollider args={[0.77, RADIUS]} position={[0, 1.13, 0]} collisionGroups={BODY} />
        <primitive object={rig.root} name={"enemy-" + object.id} dispose={null} />
      </RigidBody>
      <mesh ref={flash} visible={false}>
        <octahedronGeometry args={[0.115]} />
        <meshBasicMaterial color="#ffcd78" toneMapped={false} transparent blending={AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh ref={tracer} visible={false}>
        <boxGeometry args={[0.012, 0.012, 1]} />
        <meshBasicMaterial color="#ffaf59" toneMapped={false} transparent opacity={0.77} blending={AdditiveBlending} depthWrite={false} />
      </mesh>
    </>
  );
});

type LevelEnemiesProps = {
  tracks?: StalkerTracks;
  objects: LevelObject[];
  encounter: Encounter;
  blood: RefObject<BloodFx | null>;
  audio: RefObject<PlayAudio>;
  playerAnchor: RefObject<Group | null>;
};

function Guards({ objects, encounter, audio, terrain }: Omit<LevelEnemiesProps, "playerAnchor" | "blood"> & { terrain: Terrain }) {
  const hub = useGLTF(sampleHubConfig.modelPath);
  const rifle = useGLTF(RIFLE_MODEL);
  const sources = useLoader(FBXLoader, URLS) as Group[];
  const deaths = useLoader(FBXLoader, FALL_URLS) as Group[];
  const clips = useMemo(() => enemyClips(hub.scene, sources, deaths), [hub.scene, sources, deaths]);
  return objects.map((object, i) => object.enemyKind !== "stalker" &&
    <Enemy key={object.id} object={object} source={hub.scene} clips={clips}
      label={`${i + 1} · ${object.name || "Enemy"}`}
      rifle={rifle.scene} terrain={terrain} crowd={encounter.living} audio={audio} encounter={encounter} />);
}

export function LevelEnemies({ objects, encounter, audio, blood, playerAnchor, tracks }: LevelEnemiesProps) {
  const { world, rapier } = useRapier();
  const terrain = useMemo(() => enemyTerrain({ world, rapier }, WORLD, encounter), [world, rapier, encounter]);
  // After physics and before any guard runs its perception checks.
  useFrame(() => encounter.sight.sample(playerAnchor.current?.parent), -0.5);
  useEffect(() => {
    const save = () => encounter.saveExperience();
    window.addEventListener("pagehide", save);
    useEnemyRoster.setState({ encounter });
    return () => {
      window.removeEventListener("pagehide", save);
      save();
      useEnemyRoster.setState({ encounter: null });
      encounter.reset();
    };
  }, [encounter]);
  useFrame(({ camera }, dt) => {
    const { playMenu, playStatus } = useLevelEditorStore.getState();
    if (!playMenu) encounter.update(Math.min(dt, 0.1));
    const viewer = tracks && playStatus === "ready" && usePlayerPositionStore.getState().position;
    if (viewer && tracks) tracks.advance(dt, viewer, camera.matrixWorld);
  });
  return (
    <>
      {objects.some(o => o.enemyKind !== "stalker") && <Suspense fallback={null}>
        <Guards objects={objects} encounter={encounter} audio={audio} terrain={terrain} />
      </Suspense>}
      {objects.map((object, i) => object.enemyKind === "stalker" &&
        <SandStalker key={object.id} object={object} index={i + 1} terrain={terrain} encounter={encounter} blood={blood}
          audio={audio} bodyGroups={BODY} shotGroups={SHOT} tracks={tracks} />)}
      {tracks && <primitive object={tracks.group} dispose={null} />}
    </>
  );
}
