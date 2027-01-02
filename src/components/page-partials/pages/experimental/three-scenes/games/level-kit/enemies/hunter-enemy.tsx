import { useGLTF } from "@react-three/drei";
import { useFrame, useLoader } from "@react-three/fiber";
import { CapsuleCollider, RigidBody, useRapier, type RapierRigidBody } from "@react-three/rapier";
import { memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { EnemyInjury } from "./enemy-injury";
import { INJURY_URLS } from "./injured-motion";
import { RISE_URLS } from "./knockdown";
import { MathUtils, Vector3, type Group, type Mesh, type Vector3Like } from "three";
import { usePlayerPositionStore } from "../../../character-controller/physics-world/usePlayerPositionStore";
import { BodySurface } from "../../../character-controller/rifle/body-surface";
import { WEAPONS } from "../../../character-controller/rifle/weapons";
import { fireJoints, registerTarget } from "../../../character-controller/rifle/rifle-targets";
import type { StalkerTracks } from "../landscape/stalker-tracks";
import { ENEMY_BODY, ENEMY_SHOT } from "../physics-layers";
import { BurstGun } from "./burst-gun";
import { EnemyLife, isPlayerBody, simulating, type EnemyActorProps } from "./enemy-actor";
import { EnemyFall } from "./enemy-fall";
import { yawOf } from "../yaw";
import { ENEMY_KINDS, ENEMY_WEAPONS } from "./enemy-kinds";
import { RADIUS, type Terrain } from "./enemy-navigation";
import { enemyPhase } from "./enemy-tactics";
import { armedProfile } from "./robot-rig";
import { RobotArmament, RobotDetail } from "./robot-model";
import { StalkerBrain } from "./stalker-brain";
import { stalkerRig, STALKER_URL } from "./stalker-rig";
import { useRobotRig } from "./use-robot-rig";
import { dropWeapon } from "./weapon-loot";

const BITE_DAMAGE = 26, ABOVE_DAMAGE = 9;
/** A round slows the Stalker to `pace` for `time` seconds: under automatic fire it keeps about two thirds of its speed. */
const FLINCH = { time: 0.06, pace: 0.35 };

export const SandStalker = memo(function SandStalker(props: EnemyActorProps) {
  const { scene, animations } = useGLTF(STALKER_URL);
  const rig = useMemo(() => stalkerRig(scene, animations), [scene, animations]);
  return <HunterEnemy {...props} rig={rig} />;
});

export const SkeletonRobot = memo(function SkeletonRobot(props: EnemyActorProps) {
  const rig = useRobotRig(props.object.weapon);
  return <HunterEnemy {...props} rig={rig} />;
});

type StalkerRig = ReturnType<typeof stalkerRig>;
type RobotRig = ReturnType<typeof useRobotRig>;
type HunterRig = StalkerRig | RobotRig;

const ankle = new Vector3(), toe = new Vector3();

/** Claw prints for this frame's step, take-off or landing. */
function leavePrints(tracks: StalkerTracks, feet: StalkerRig["feet"], brain: StalkerBrain, player: Vector3Like, ground: Terrain["ground"]) {
  const { cue } = brain;
  if (!cue || cue === "windup") return;
  const root = cue === "takeoff" ? brain.pushOff : brain.position;
  const kind = cue === "step" ? (brain.motion === "Sprint" ? "sprint" : "walk") : cue;
  for (let i = 0; i < feet.length; i++) {
    if (cue === "step" && i !== brain.plantedFoot) continue;
    const side = i === 0 ? 1 : -1;
    if (cue === "takeoff") {
      // Both jump clips push through the toes 30 cm either side of the hips.
      const x = Math.sin(brain.yaw), z = Math.cos(brain.yaw);
      ankle.set(root.x + side*.3*z - .2*x, root.y, root.z - side*.3*x - .2*z);
      toe.set(ankle.x + .18*x, root.y, ankle.z + .18*z);
    } else {
      feet[i].ankle.getWorldPosition(ankle);
      feet[i].toe.getWorldPosition(toe);
    }
    tracks.contact(kind, ankle, toe, side, root.y, player, ground);
  }
}

/** A melee hunter on the shared StalkerBrain: the Sand Stalker, or a robot with claws, a saw or a machine gun. */
function HunterEnemy({ object, deployment, index, terrain, audio, encounter, tracks, rig }: EnemyActorProps & { rig: HunterRig }) {
  const { world, rapier } = useRapier();
  const sources = useLoader(FBXLoader, INJURY_URLS) as Group[];
  const rises = useLoader(FBXLoader, RISE_URLS) as Group[];
  const robot = "detail" in rig ? rig : null;
  const kind = robot ? "robot" : "stalker";
  const { capsule } = ENEMY_KINDS[kind];
  const weapon = robot?.mount?.weapon;
  const body = useRef<RapierRigidBody>(null);
  const actor = useMemo(() => {
    const label = `${index} · ${object.name || ENEMY_KINDS[kind].name}`;
    const brain = new StalkerBrain(new Vector3(...object.position), yawOf(object.rotation), enemyPhase(object.id), label,
      robot ? armedProfile(object.weapon) : undefined);
    if (deployment) brain.departure = deployment.exit;
    rig.model.userData.camExcludeCollision = true;
    // Its feet and fallen body press into snow and sand, like the player's.
    rig.model.userData.snowDeformers = true;
    rig.model.rotation.set(0, brain.yaw, 0, "YXZ");
    rig.pose("Idle", brain.time, 0);
    const life = new EnemyLife(encounter, kind);
    life.fire.prepare(rig.model);
    const direction = new Vector3();
    const surface = new BodySurface(rig.model);
    return {
      brain, direction, velocity: new Vector3(), ray: new rapier.Ray(brain.strikeFrom, direction),
      offset: new Vector3(), chest: rig.model.getObjectByName("mixamorigSpine2")!,
      data: { target: object.id }, life, collapse: undefined as (() => void) | undefined,
      surface, injury: new EnemyInjury({ world, rapier }, rig.model, surface, sources, kind, rises),
      torso: rig.model.getObjectByName("mixamorigSpine1")!,
      gun: robot?.mount && !WEAPONS[robot.mount.weapon].melee ? new BurstGun(world, rapier, robot.mount.holder) : null,
    };
  }, [rig, robot, kind, encounter, object, deployment, index, world, rapier, sources, rises]);
  const { brain, life, gun, injury } = actor;
  useEffect(() => {
    const stop = () => audio.current.sfx?.stopSaw(brain);
    return stop;
  }, [audio, brain]);

  useLayoutEffect(() => {
    const crowd = encounter.hunters;
    crowd.add(brain);
    const release = registerTarget(object.id, hit => {
      const { point, normal, dir, damage, saw, blade, contact } = hit;
      if (life.fall) return;
      const falling = life.dying;
      const met = contact ?? actor.surface.locate(point, dir);
      // The cut opens under the blade, not on a tendril hanging behind the body.
      if (blade && met && met.point.distanceTo(point) > 0.5) met.point.copy(point);
      const surface = met ?? { point, normal };
      const wound = ENEMY_KINDS[kind].remains === "metal"
        ? { metal: true as const, point: surface.point, normal: surface.normal }
        : { ...surface, headshot: /head|neck/i.test(met?.bone.name ?? "") };
      if (falling) return wound;
      const armed = !injury.missing.size;
      const fatal = life.hit(brain, kind, injury, actor.velocity, audio.current, {
        dir, point: wound.point, normal, damage, saw, contact: met ?? undefined,
      });
      if (armed && robot?.mount && (fatal || injury.missing.size)) {
        robot.mount.holder.visible = false;
        dropWeapon(object.id, robot.mount.weapon, brain.position, brain.yaw, terrain);
      }
      // Every round that lands checks the Stalker's stride for a moment, so each hit is felt.
      if (!fatal && kind === "stalker") flinch.current = FLINCH.time;
      if (!fatal) {
        life.reel(brain, rig.model, injury, hit, !robot?.mount, actor.velocity);
        return wound;
      }
      crowd.delete(brain);
      const collapse = () => {
        const flight = injury.release();
        const fall = life.die(body.current, new EnemyFall({ world, rapier }, {
          model: rig.model, kind, missing: injury.missing, point: wound.point, dir,
          velocity: flight ?? (injury.missing.size ? injury.velocity : actor.velocity), bias: MathUtils.randFloatSpread(2),
        }));
        fall.hold(blade?.stop);
        if (deployment) deployment.fall = fall;
      };
      if (life.crumple(brain, injury, hit, !robot?.mount || !robot.mount.holder.visible, actor.velocity)) actor.collapse = collapse;
      else {
        life.drop();
        collapse();
      }
      if (deployment) encounter.run?.defeat(brain.position, terrain);
      if ("metal" in wound) return wound;
      return { ...wound, killed: { torso: actor.torso, settled: () => life.fall?.settled() ?? false } };
    }, { surface: actor.surface, feet: brain.position, alive: () => !life.dead,
      proneTorso: injury.proneTorso, canKick: () => !life.dead && injury.canKick(brain),
      kick: (dir, stop) => {
        life.reaction.reset();
        life.drop();
        injury.kick(brain, dir, injury.missing.size ? injury.velocity : actor.velocity, stop);
        audio.current.sfx?.pain(brain, kind, "hit", brain.position);
        audio.current.sfx?.stalker(brain.position, "hit");
      } }, kind === "stalker" ? fireJoints(rig.model) : undefined);
    return () => {
      release();
      injury.dispose();
      life.dispose();
      crowd.delete(brain);
      rig.dispose();
    };
  }, [object.id, deployment, actor, brain, life, injury, rig, robot, kind, encounter, world, rapier, terrain, audio]);

  const flash = useRef<Mesh>(null);
  /** seconds left of the check a round puts on the Stalker's stride */
  const flinch = useRef(0);

  useFrame(({ camera }, frameDelta) => {
    const dt = Math.min(frameDelta, 0.1);
    if (simulating()) injury.update(dt);
    if (life.fall) {
      if (weapon === "saw") audio.current.sfx?.stopSaw(brain);
      if (flash.current) flash.current.visible = false;
      return life.fall.update(dt, brain.position);
    }
    if (!life.settle(brain, terrain, body.current) || !simulating()) return;
    const player = usePlayerPositionStore.getState().position;
    if (!player) return;
    const p = brain.position;
    life.restore();
    life.relax(dt);
    brain.down = !!body.current && injury.stepKick(dt, brain, terrain, body.current);
    if (brain.down) {
      life.reaction.reset();
      if (weapon === "saw") audio.current.sfx?.stopSaw(brain);
      if (flash.current) flash.current.visible = false;
      return;
    }
    const placeModel = () => {
      if (!rig.model.parent) return;
      // The interpolated body can lag the pose by a whole frame at sprint
      // speed. Keep the animated hips and contact solve on the same arc.
      rig.model.position.add(p).sub(rig.model.parent.position);
    };
    if (injury.missing.size) life.drop();
    const tumbling = life.tumble(brain, dt);
    if (life.stagger.active && !tumbling) {
      const { stagger } = life;
      if (weapon === "saw") audio.current.sfx?.stopSaw(brain);
      if (flash.current) flash.current.visible = false;
      const p0 = actor.offset.copy(p);
      // The broken run must not carry it into the player.
      if (Math.hypot(player.x - p.x, player.z - p.z) < 1.6) life.fire.halt();
      const clear = stagger.advance(dt, brain, terrain);
      if (life.dying) actor.velocity.subVectors(p, p0).divideScalar(Math.max(dt, 0.001));
      else actor.velocity.setScalar(0);
      body.current?.setNextKinematicTranslation(p);
      brain.straighten(dt);
      rig.model.position.set(0, brain.rise, 0);
      placeModel();
      rig.model.rotation.set(-brain.pitch, brain.yaw, 0);
      const beat = stagger.beat(dt);
      if (robot) robot.pose(brain.motion, brain.time, beat, undefined, brain.pivot);
      else rig.pose(brain.motion, brain.time, beat);
      injury.recover(dt);
      stagger.apply(rig.model);
      // It has lost its balance, or its back is against a wall.
      if (life.dying && (life.fire.toppled || clear === false)) return actor.collapse?.();
      if (life.floor(brain, injury, clear)) return;
      life.reaction.apply(rig.model, dt, 1, false);
      return;
    }
    if (injury.missing.size && body.current) {
      if (weapon === "saw") audio.current.sfx?.stopSaw(brain);
      if (flash.current) flash.current.visible = false;
      const victim = injury.pursue(dt, brain, terrain, player, body.current);
      life.reaction.apply(rig.model, dt, injury.crawling ? 0.24 : 0.65);
      if (victim && encounter.melee(victim, p, false, 0, 10, kind === "stalker" ? "claws" : undefined)) audio.current.sfx?.stalker(p, kind === "stalker" ? "claw" : "hit");
      return;
    }
    const upper = encounter.sight.upperBody;
    actor.velocity.copy(p);
    brain.truce = encounter.untouchable;
    const checked = flinch.current > 0;
    flinch.current -= dt;
    const strike = brain.update(checked ? dt * FLINCH.pace : dt, player, terrain, upper);
    actor.velocity.subVectors(p, actor.velocity).divideScalar(Math.max(dt, 0.001));
    body.current?.setNextKinematicTranslation(p);
    // The robot uses the simulated arc directly. Cancel the Stalker's baked lift.
    rig.model.position.set(0, brain.rise - (robot ? 0 : brain.lift), 0);
    placeModel();
    rig.model.rotation.set(-brain.pitch, brain.yaw, 0);
    const contact = robot ? robot.pose(brain.motion, brain.time, dt, upper, brain.pivot) : rig.pose(brain.motion, brain.time, dt, upper);
    injury.recover(dt);
    if (tumbling) {
      // The recording stands on the ground, unlike the Stalker's own leap.
      if (!robot) rig.model.position.y += brain.lift * life.fire.share;
      life.fire.apply(rig.model);
    }
    life.reaction.apply(rig.model, dt, brain.reactionWeight, !brain.airborne);
    if (robot && body.current) {
      // The torso leans well ahead of the feet during a sprint or lunge.
      const offset = actor.chest.getWorldPosition(actor.offset).sub(p);
      offset.y = MathUtils.clamp(offset.y * 0.75, 0.82, 1.08);
      body.current.collider(0).setTranslationWrtParent(offset);
    }
    if (gun && body.current) {
      if (gun.step(dt, brain, upper?.chest ?? brain.lastKnown, terrain, body.current, encounter)) {
        flash.current?.position.copy(gun.muzzle);
        audio.current.sfx?.enemyShot(gun.muzzle);
      }
      if (flash.current) flash.current.visible = gun.flash > 0;
    }
    const cue = brain.cue;
    if (robot?.mount?.weapon === "saw") audio.current.sfx?.saw(brain, robot.mount.swingTime, p);
    else if (cue && cue !== "takeoff") audio.current.sfx?.stalker(p, cue);
    if (cue && kind === "stalker") audio.current.sfx?.growl(brain, p, "monster", cue === "windup");
    if (tracks && "feet" in rig && ENEMY_KINDS[kind].footprints) leavePrints(tracks, rig.feet, brain, player, terrain.ground);
    if (!strike || !contact || tumbling) return;

    // A moving obstacle or a different enemy can intercept the strike.
    const { ray, direction } = actor;
    const length = direction.copy(contact).sub(brain.strikeFrom).length();
    direction.normalize();
    const hit = world.castRay(ray, length + 0.12, true, undefined, ENEMY_SHOT, undefined, body.current!);
    const other = hit?.collider.parent();
    if (!other || !isPlayerBody(other)) return;
    const heavy = brain.motion === "Pounce";
    const view = camera.matrixWorld.elements;
    const side = -(direction.x * view[0] + direction.z * view[2]);
    const bite = brain.motion === "Bite";
    const damage = bite ? BITE_DAMAGE : brain.climbing ? ABOVE_DAMAGE : weapon && WEAPONS[weapon].melee ? ENEMY_WEAPONS[weapon].damage : undefined;
    if (encounter.melee(other, p, heavy, side, damage, bite ? "bite" : kind === "stalker" ? "claws" : undefined, bite ? undefined : contact)) {
      brain.connected();
      if (weapon === "saw") audio.current.sfx?.sawHit(brain, contact, false);
      else audio.current.sfx?.stalker(contact, kind === "stalker" ? "claw" : "hit");
    }
  });

  return (
    <>
      <primitive object={injury.group} dispose={null} />
      {gun && <mesh ref={flash} visible={false}>
        <octahedronGeometry args={[0.115]} />
        <meshBasicMaterial color="#ffcc74" toneMapped={false} />
      </mesh>}
      <RigidBody ref={body} type="kinematicPosition" colliders={false} position={object.position} userData={actor.data}>
        <CapsuleCollider args={[capsule.half, RADIUS]} position={[0, capsule.centre, 0]} collisionGroups={ENEMY_BODY} />
        <primitive object={rig.model} name={kind + "-" + object.id} dispose={null} />
        {robot && <RobotArmament rig={robot} />}
        {robot && <RobotDetail rig={robot} position={brain.position} />}
      </RigidBody>
    </>
  );
}
