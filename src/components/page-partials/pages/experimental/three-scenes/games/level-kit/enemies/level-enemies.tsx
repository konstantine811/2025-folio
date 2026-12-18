import { useGLTF } from "@react-three/drei";
import { useFrame, useLoader } from "@react-three/fiber";
import { CapsuleCollider, interactionGroups, RigidBody, useRapier, type RapierRigidBody } from "@react-three/rapier";
import { memo, useEffect, useMemo, useRef, type RefObject } from "react";
import { AdditiveBlending, MathUtils, Vector3, type Group, type Mesh } from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { usePlayerPositionStore } from "../../../character-controller/physics-world/usePlayerPositionStore";
import { URLS } from "../../../character-controller/rifle/rifle-animation";
import { RIFLE_MODEL } from "../../../character-controller/rifle/rifle-config";
import { rifleRuntime } from "../../../character-controller/rifle/rifle-store";
import { registerTarget, TARGET_GROUP, targetOf } from "../../../character-controller/rifle/rifle-targets";
import { sampleHubConfig } from "../../starter-hub/sample-hub.config";
import type { PlayAudio } from "../audio/level-play-sounds";
import type { LevelObject } from "../level.types";
import { useLevelEditorStore } from "../use-level-editor-store";
import { createEnemyRig, enemyClips, FALL_URLS } from "./enemy-animation";
import { EnemyBrain } from "./enemy-brain";
import { enemyTerrain, RADIUS, type Terrain } from "./enemy-navigation";
import { Encounter } from "./level-combat";

const WORLD = interactionGroups(0, [1]);
const BODY = interactionGroups([2, TARGET_GROUP], [0]);
// Player (0), scenery (1) and other living enemies. Exclude the shooter.
const SHOT = interactionGroups([0, 1], [0, 1, TARGET_GROUP]);
const UP = new Vector3(0, 1, 0);
const FORWARD = new Vector3(0, 0, 1);

type Props = {
  object: LevelObject;
  source: Group;
  clips: ReturnType<typeof enemyClips>;
  rifle: Group;
  terrain: Terrain;
  crowd: Set<Vector3>;
  encounter: Encounter;
  audio: RefObject<PlayAudio>;
};

const Enemy = memo(function Enemy({ object, source, clips, rifle, terrain, crowd, audio, encounter }: Props) {
  const { world, rapier } = useRapier();
  const body = useRef<RapierRigidBody>(null);
  const pool = useRef<Mesh>(null);
  const flash = useRef<Mesh>(null);
  const tracer = useRef<Mesh>(null);
  const data = useMemo(() => ({ target: object.id }), [object.id]);
  const actor = useMemo(() => {
    const phase = Math.random();
    const brain = new EnemyBrain(new Vector3(...object.position), object.rotation[1], phase);
    const rig = createEnemyRig(source, rifle, clips, phase);
    rig.root.rotation.y = brain.yaw;
    return {
      brain, rig, health: 100, dead: -1, fallDuration: 0, placed: false,
      shots: rifleRuntime.shots, flash: 0, fired: false,
      ray: new rapier.Ray(new Vector3(), new Vector3()), dir: new Vector3(),
    };
  }, [object, source, rifle, clips, rapier]);
  const { brain, rig } = actor;

  useEffect(() => {
    crowd.add(brain.position);
    const release = registerTarget(object.id, ({ point, dir }) => {
      if (actor.dead >= 0) return;
      const headshot = point.y > rig.head.getWorldPosition(actor.dir).y - 0.13;
      actor.health -= headshot ? 100 : 34;
      const player = usePlayerPositionStore.getState().position;
      if (player) brain.alert(player, true);
      if (actor.health > 0) return;
      const front = Math.sin(brain.yaw) * dir.x + Math.cos(brain.yaw) * dir.z < 0;
      actor.fallDuration = rig.fall(front, headshot);
      actor.dead = 0;
      crowd.delete(brain.position);
      body.current?.collider(0)?.setEnabled(false);
      const p = brain.position;
      const ground = terrain.ground(p.x, p.z, p.y + 1, 4);
      if (ground && pool.current) {
        pool.current.quaternion.setFromUnitVectors(UP, actor.dir.set(ground.nx, ground.ny, ground.nz));
        pool.current.rotateX(-Math.PI / 2);
      }
    });
    return () => {
      release();
      crowd.delete(brain.position);
    };
  }, [object.id, actor, brain, rig, terrain, crowd]);

  function fire() {
    const { muzzle } = rig;
    const { ray, dir } = actor;
    // A guard can see over cover with the muzzle still behind it.
    if (!terrain.clear(brain.eye, muzzle)) return;
    ray.origin = muzzle;
    ray.dir = dir.subVectors(brain.lastKnown, muzzle).normalize();
    const ahead = world.castRay(ray, muzzle.distanceTo(brain.lastKnown), true, undefined, SHOT, undefined, body.current!);
    if (ahead && (ahead.collider.parent()?.userData as { type?: string })?.type !== "player") return;
    dir.x += MathUtils.randFloatSpread(0.145);
    dir.y += MathUtils.randFloatSpread(0.105);
    dir.z += MathUtils.randFloatSpread(0.145);
    dir.normalize();
    const hit = world.castRay(ray, 52, true, undefined, SHOT, undefined, body.current!);
    const other = hit?.collider.parent();
    if (targetOf(other?.userData)) return;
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

  useFrame((_, frameDelta) => {
    const dt = Math.min(frameDelta, 0.1);
    if (actor.flash > 0 && (actor.flash -= dt) <= 0) {
      if (flash.current) flash.current.visible = false;
      if (tracer.current) tracer.current.visible = false;
    }
    if (actor.dead >= 0) {
      if (actor.dead < actor.fallDuration) rig.falling(dt);
      actor.dead += dt;
      if (pool.current && actor.dead < 6.1) {
        const size = 0.95 * MathUtils.smoothstep(actor.dead, 0.7, 6);
        pool.current.visible = size > 0.01;
        pool.current.scale.setScalar(Math.max(0.01, size));
      }
      return;
    }
    const p = brain.position;
    if (!actor.placed) {
      const floor = terrain.ground(p.x, p.z, p.y + 0.38, 1000);
      if (!floor) return;
      p.y = brain.home.y = floor.y;
      body.current?.setTranslation(p, true);
      actor.placed = true;
    }
    const player = usePlayerPositionStore.getState().position;
    const { playStatus, playMenu } = useLevelEditorStore.getState();
    if (!player || playStatus !== "ready" || playMenu) return;
    const noise = rifleRuntime.shots > actor.shots;
    actor.shots = rifleRuntime.shots;
    const canFire = brain.update(dt, player, noise, terrain, crowd);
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
        <mesh ref={pool} position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]} visible={false} renderOrder={1} raycast={() => null}>
          <circleGeometry args={[1, 28]} />
          <meshBasicMaterial color="#3b0505" transparent opacity={0.88} depthWrite={false} polygonOffset polygonOffsetFactor={-2} />
        </mesh>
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

type LevelEnemiesProps = { objects: LevelObject[]; audio: RefObject<PlayAudio>; spawn: readonly number[] };

export function LevelEnemies({ objects, audio, spawn }: LevelEnemiesProps) {
  const hub = useGLTF(sampleHubConfig.modelPath);
  const rifle = useGLTF(RIFLE_MODEL);
  const sources = useLoader(FBXLoader, URLS) as Group[];
  const deaths = useLoader(FBXLoader, FALL_URLS) as Group[];
  const clips = useMemo(() => enemyClips(hub.scene, sources, deaths), [hub.scene, sources, deaths]);
  const { world, rapier } = useRapier();
  const terrain = useMemo(() => enemyTerrain({ world, rapier }, WORLD), [world, rapier]);
  const crowd = useMemo(() => new Set<Vector3>(), []);
  const encounter = useMemo(() => new Encounter(spawn), [spawn]);
  useEffect(() => () => encounter.reset(), [encounter]);
  useFrame((_, dt) => {
    if (!useLevelEditorStore.getState().playMenu) encounter.update(Math.min(dt, 0.1));
  });
  return objects.map(object => <Enemy key={object.id} object={object} source={hub.scene} clips={clips}
    rifle={rifle.scene} terrain={terrain} crowd={crowd} audio={audio} encounter={encounter} />);
}
