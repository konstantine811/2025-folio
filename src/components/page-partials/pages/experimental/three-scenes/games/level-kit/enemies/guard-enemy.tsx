import { useGLTF } from "@react-three/drei";
import { useFrame, useLoader } from "@react-three/fiber";
import { CapsuleCollider, RigidBody, useRapier, type RapierRigidBody } from "@react-three/rapier";
import { memo, useLayoutEffect, useMemo, useRef } from "react";
import { AdditiveBlending, MathUtils, Vector3, type Group, type Mesh } from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { usePlayerPositionStore } from "../../../character-controller/physics-world/usePlayerPositionStore";
import { URLS } from "../../../character-controller/rifle/rifle-animation";
import { RIFLE_MODEL, RIFLE_POINTS } from "../../../character-controller/rifle/rifle-config";
import { fireJoints, registerTarget, targetOf } from "../../../character-controller/rifle/rifle-targets";
import { sampleHubConfig } from "../../starter-hub/sample-hub.config";
import { ENEMY_BODY, ENEMY_SHOT } from "../physics-layers";
import { EnemyLife, isPlayerBody, simulating, type EnemyActorProps } from "./enemy-actor";
import { createEnemyRig, enemyClips } from "./enemy-animation";
import { EnemyBrain } from "./enemy-brain";
import { usePlaySession } from "../play-session";
import { gardenerRoute } from "../greenhouse/layout";
import { underground } from "../greenhouse/run";
import { EnemyFall } from "./enemy-fall";
import { yawOf } from "../yaw";
import { ENEMY_KINDS } from "./enemy-kinds";
import { RADIUS } from "./enemy-navigation";
import { EnemyInjury } from "./enemy-injury";
import { INJURY_URLS } from "./injured-motion";
import { RISE_URLS } from "./knockdown";
import { dropWeapon } from "./weapon-loot";
import { enemyPhase } from "./enemy-tactics";

const FORWARD = new Vector3(0, 0, 1);
const { capsule } = ENEMY_KINDS.guard;

// Retarget the shared Mixamo clips once for every guard in the level.
const clipCache = new WeakMap<Group, ReturnType<typeof enemyClips>>();
export function useGuardAssets() {
  const hub = useGLTF(sampleHubConfig.modelPath);
  const rifle = useGLTF(RIFLE_MODEL);
  const sources = useLoader(FBXLoader, URLS) as Group[];
  let clips = clipCache.get(hub.scene);
  if (!clips) clipCache.set(hub.scene, clips = enemyClips(hub.scene, sources));
  return { source: hub.scene, rifle: rifle.scene, clips };
}

/** The rifleman: patrols, takes cover, flanks and fires short bursts. */
export const GuardEnemy = memo(function GuardEnemy({ object, index, terrain, audio, encounter }: EnemyActorProps) {
  const { source, rifle, clips } = useGuardAssets();
  const { world, rapier } = useRapier();
  const injuries = useLoader(FBXLoader, INJURY_URLS) as Group[];
  const rises = useLoader(FBXLoader, RISE_URLS) as Group[];
  const body = useRef<RapierRigidBody>(null);
  const flash = useRef<Mesh>(null);
  const tracer = useRef<Mesh>(null);
  const data = useMemo(() => ({ target: object.id }), [object.id]);
  const actor = useMemo(() => {
    const phase = enemyPhase(object.id);
    const label = `${index} · ${object.name || ENEMY_KINDS.guard.name}`;
    const brain = new EnemyBrain(new Vector3(...object.position), yawOf(object.rotation), phase, label, encounter.experience);
    const rig = createEnemyRig(source, rifle, clips, phase);
    rig.root.rotation.y = brain.yaw;
    const life = new EnemyLife(encounter, "guard");
    life.fire.prepare(rig.root);
    return {
      torso: rig.root.getObjectByName("mixamorigSpine1") ?? rig.head,
      injury: new EnemyInjury({ world, rapier }, rig.root, rig.surface, injuries, "guard", rises),
      brain, rig, life, collapse: undefined as (() => void) | undefined,
      flash: 0, fired: false, onDuty: object.greenhouse !== "gardener",
      ray: new rapier.Ray(new Vector3(), new Vector3()), dir: new Vector3(),
    };
  }, [object, index, source, rifle, clips, rapier, encounter, world, injuries, rises]);
  const { brain, rig, life, injury } = actor;

  useLayoutEffect(() => {
    const crowd = encounter.guards;
    crowd.add(brain);
    const release = registerTarget(object.id, hit => {
      const { point, dir, normal, damage, saw, contact } = hit;
      if (life.fall) return;
      // the visible body, not the wider capsule
      const met = contact ?? rig.surface.locate(point, dir);
      const headshot = met ? /head|neck/i.test(met.bone.name) : point.y > rig.head.getWorldPosition(actor.dir).y - 0.13;
      const wound = { point: met?.point ?? point, normal: met?.normal ?? normal, bone: met?.bone, headshot };
      if (life.dying) return wound;
      const armed = !injury.missing.size;
      const fatal = life.hit(brain, "guard", injury, brain.velocity, audio.current, {
        dir, point: wound.point, normal, damage, saw, contact: met ?? undefined,
      });
      if (armed && injury.missing.size) {
        rig.holder.visible = false;
        dropWeapon(object.id, "ak", brain.position, brain.yaw, terrain);
      }
      if (!fatal) {
        life.reel(brain, rig.root, injury, hit, false, brain.velocity);
        return wound;
      }
      crowd.delete(brain);
      const collapse = () => {
        const flight = injury.release();
        const fall = life.die(body.current, new EnemyFall({ world, rapier }, {
          model: rig.root, kind: "guard", missing: injury.missing, rifle: injury.missing.size ? undefined : rig.releaseRifle(),
          point: wound.point, dir, velocity: flight ?? (injury.missing.size ? injury.velocity : brain.velocity), bias: MathUtils.randFloatSpread(2),
        }));
        fall.hold(hit.blade?.stop);
      };
      if (life.crumple(brain, injury, hit, false, brain.velocity)) actor.collapse = collapse;
      else {
        life.drop();
        collapse();
      }
      // the pool spreads under the chest once the body is down
      return { ...wound, killed: { torso: actor.torso, settled: () => life.fall?.settled() ?? false } };
    }, { surface: rig.surface, feet: brain.position, alive: () => !life.dead,
      proneTorso: injury.proneTorso, canKick: () => !life.dead && injury.canKick(brain),
      kick: (dir, stop) => {
        life.reaction.reset();
        life.drop();
        injury.kick(brain, dir, injury.missing.size ? injury.velocity : brain.velocity, stop);
        audio.current.sfx?.pain(brain, "guard", "hit", brain.position);
        audio.current.sfx?.stalker(brain.position, "hit");
      } }, fireJoints(rig.root));
    return () => {
      release();
      injury.dispose();
      life.dispose();
      crowd.delete(brain);
    };
  }, [object.id, actor, brain, rig, life, world, rapier, encounter, terrain, injury, audio]);

  function fire() {
    const { muzzle } = rig;
    const { ray, dir } = actor;
    // A guard can see over cover with the muzzle still behind it.
    if (!terrain.clear(brain.eye, muzzle)) return brain.blocked();
    ray.origin = muzzle;
    ray.dir = dir.subVectors(brain.lastKnown, muzzle).normalize();
    const ahead = world.castRay(ray, muzzle.distanceTo(brain.lastKnown), true, undefined, ENEMY_SHOT, undefined, body.current!);
    if (ahead && !isPlayerBody(ahead.collider.parent())) return brain.blocked();
    dir.x += MathUtils.randFloatSpread(0.145);
    dir.y += MathUtils.randFloatSpread(0.105);
    dir.z += MathUtils.randFloatSpread(0.145);
    dir.normalize();
    const hit = world.castRay(ray, 52, true, undefined, ENEMY_SHOT, undefined, body.current!);
    const other = hit?.collider.parent();
    if (targetOf(other?.userData)) return brain.blocked();
    brain.fired();
    actor.fired = true;
    actor.flash = 0.055;
    audio.current.sfx?.enemyShot(muzzle);
    if (hit && other && isPlayerBody(other)) encounter.hit(other, undefined, undefined, dir, muzzle.clone().addScaledVector(dir, hit.timeOfImpact));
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
    if (simulating()) injury.update(dt);
    const { fall } = life;
    if (fall && !encounter.fallen.has(fall)) return;
    rig.updateDetail(camera.position.distanceToSquared(brain.position));
    if (actor.flash > 0 && (actor.flash -= dt) <= 0) {
      if (flash.current) flash.current.visible = false;
      if (tracer.current) tracer.current.visible = false;
    }
    if (fall) return fall.update(dt, brain.position);
    if (!life.settle(brain, terrain, body.current)) return;
    const player = usePlayerPositionStore.getState().position;
    if (!player || !simulating()) return;
    life.restore();
    life.relax(dt);
    if (body.current && injury.stepKick(dt, brain, terrain, body.current)) {
      life.reaction.reset();
      rig.belt();
      actor.fired = false;
      if (flash.current) flash.current.visible = false;
      return;
    }
    if (injury.missing.size) life.drop();
    if (life.stagger.active) {
      const { stagger } = life;
      const clear = stagger.advance(dt, brain, terrain);
      body.current?.setNextKinematicTranslation(brain.position);
      rig.root.position.copy(brain.position);
      rig.root.parent?.worldToLocal(rig.root.position);
      rig.root.rotation.y = brain.yaw;
      actor.fired = false;
      rig.animate(stagger.beat(dt), brain.velocity, null, false, -1, terrain.ground);
      injury.recover(dt);
      stagger.apply(rig.root);
      rig.belt();
      // It has lost its balance, or its back is against a wall.
      if (life.dying && (life.fire.toppled || clear === false)) return actor.collapse?.();
      if (life.floor(brain, injury, clear)) return;
      life.reaction.apply(rig.root, dt, 1, false);
      return;
    }
    if (injury.missing.size && body.current) {
      const victim = injury.pursue(dt, brain, terrain, player, body.current);
      life.reaction.apply(rig.root, dt, injury.crawling ? 0.24 : 0.65);
      if (victim) encounter.melee(victim, brain.position, false, 0, 10);
      return;
    }
    if (!actor.onDuty) {
      const task = usePlaySession.getState().greenhouse;
      if (task && (task.stage === "pump" || underground(task.stage)) && life.hp === encounter.enemyHealth) {
        rig.animate(dt, brain.velocity, null, false, brain.reload, terrain.ground);
        return;
      }
      actor.onDuty = true;
      if (task) brain.startPatrol(gardenerRoute.map(p => new Vector3(...p)));
    }
    const canFire = brain.update(dt, player, terrain, encounter.guards, encounter.sight.upperBody);
    body.current?.setNextKinematicTranslation(brain.position);
    rig.root.position.setScalar(0);
    rig.root.rotation.y = brain.yaw;
    rig.animate(dt, brain.velocity, brain.aiming ? brain.lastKnown : null, actor.fired, brain.reload, terrain.ground);
    injury.recover(dt);
    life.reaction.apply(rig.root, dt);
    if (canFire) rig.holder.localToWorld(rig.muzzle.copy(RIFLE_POINTS.muzzle));
    actor.fired = false;
    if (canFire) fire();
  });

  return (
    <>
      <primitive object={injury.group} dispose={null} />
      <RigidBody ref={body} type="kinematicPosition" colliders={false} position={object.position} userData={data}>
        <CapsuleCollider args={[capsule.half, RADIUS]} position={[0, capsule.centre, 0]} collisionGroups={ENEMY_BODY} />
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
