import { useGLTF } from "@react-three/drei";
import { useFrame, useLoader } from "@react-three/fiber";
import { CapsuleCollider, RigidBody, useAfterPhysicsStep, useBeforePhysicsStep, useRapier, type RapierRigidBody } from "@react-three/rapier";
import { memo, useCallback, useLayoutEffect, useMemo, useRef, type ComponentType } from "react";
import { Vector3, type Group, type Object3D } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { playerQuery } from "../../../character-controller/ecs";
import { sampleHubConfig } from "../../starter-hub/sample-hub.config";
import { rifleRuntime, useRifle } from "../../../character-controller/rifle/rifle-store";
import { fireJoints, registerTarget, type BladeBlow } from "../../../character-controller/rifle/rifle-targets";
import { isBlade } from "../../../character-controller/rifle/weapons";
import { ENEMY_BODY } from "../physics-layers";
import { heroRig } from "../level.types";
import { useLevelSource } from "../play-session";
import { bodyDouble, strideRatio } from "./body-double";
import { layShell } from "./body-shell";
import type { EnemyActorProps } from "./enemy-actor";
import { createEnemyRig } from "./enemy-animation";
import { EnemyBrain } from "./enemy-brain";
import { dummyClimb } from "./dummy-climb";
import { Civilian, CIVILIAN_URLS, civilianGuide, civilianPose } from "./civilian";
import { guardGuide, hunterGuide, type DummyGuide, type Stage } from "./dummy-guides";
import { dummyRig, dummySize, DUMMY_MODELS, DUMMY_URLS, type DummyRig } from "./dummy-rig";
import { blowOf, DUMMY_ROLES, dummySettings, isPeaceful, kickImpulse, partName, useDummyBlow, type DummyRole } from "./dummy-settings";
import { enemyPhase } from "./enemy-tactics";
import { useGuardAssets } from "./guard-enemy";
import { ROBOT_SCALE, robotProfile } from "./robot-rig";
import { resized, STALKER_PROFILE, StalkerBrain } from "./stalker-brain";
import { STALKER_SCALE } from "./stalker-motion";
import { stalkerRig, STALKER_URL } from "./stalker-rig";
import { useRobotAsset, useRobotRig } from "./use-robot-rig";
import { yawOf } from "../yaw";
import { ENEMY_KINDS } from "./enemy-kinds";
import { RADIUS } from "./enemy-navigation";
import { useHitMarker } from "./level-combat";
import { LIGHT } from "./death-take";
import { LiveBody } from "./live-body";
import { RagdollContact } from "./ragdoll-contact";

const { capsule } = ENEMY_KINDS.dummy;
/** A bystander is met with the body itself: the capsule only keeps the hero from walking through the spine. */
const CORE = 0.15;
/** A civilian gets a physical body when the hero comes this near, and loses it once nobody touches them. */
const WAKE = 2.4, REST = 3.2;
/** Blows closer together than this count as one series on the panel. */
const SERIES = 2.5;

/** The enemy a dummy copies: who walks it. */
type Lead = { guide(rig: DummyRig, stage: Stage, start: Vector3): DummyGuide };
type RoleProps = EnemyActorProps & { lead?: Lead };

const labelOf = ({ object, index }: EnemyActorProps) => `${index} · ${object.name || ENEMY_KINDS.dummy.name}`;

function GuardDummy(props: RoleProps) {
  const { source, rifle, clips } = useGuardAssets();
  const { object } = props;
  const label = labelOf(props);
  const lead = useMemo((): Lead => ({
    guide(rig, stage, start) {
      const phase = enemyPhase(object.id);
      // Its own training habits, so that sparring does not teach the level's riflemen.
      const brain = new EnemyBrain(start, yawOf(object.rotation), phase, label);
      const actor = createEnemyRig(source, rifle, clips, phase);
      return guardGuide(brain, actor, bodyDouble(source, actor.root, rig), stage,
        strideRatio(source, sampleHubConfig.modelScale, rig));
    },
  }), [source, rifle, clips, object, label]);
  return <DummyBody {...props} lead={lead} />;
}

function StalkerDummy(props: RoleProps) {
  const { scene, animations } = useGLTF(STALKER_URL);
  const { object } = props;
  const label = labelOf(props);
  const lead = useMemo((): Lead => ({
    guide(rig, stage, start) {
      const actor = stalkerRig(scene, animations);
      const ratio = strideRatio(scene, STALKER_SCALE, rig);
      const brain = new StalkerBrain(start, yawOf(object.rotation), enemyPhase(object.id), label, resized(STALKER_PROFILE, ratio));
      return hunterGuide(brain, actor, bodyDouble(scene, actor.model, rig), stage, ratio);
    },
  }), [scene, animations, object, label]);
  return <DummyBody {...props} lead={lead} />;
}

function RobotDummy(props: RoleProps) {
  const { scene } = useRobotAsset(1);
  const actor = useRobotRig();
  const { object } = props;
  const label = labelOf(props);
  const lead = useMemo((): Lead => ({
    guide(rig, stage, start) {
      const ratio = strideRatio(scene, ROBOT_SCALE, rig);
      const brain = new StalkerBrain(start, yawOf(object.rotation), enemyPhase(object.id), label, resized(robotProfile, ratio));
      return hunterGuide(brain, actor, bodyDouble(scene, actor.model, rig), stage, ratio);
    },
  }), [scene, actor, object, label]);
  return <DummyBody {...props} lead={lead} />;
}

function CivilianDummy(props: RoleProps) {
  const { object, encounter } = props;
  const { look, role } = useMemo(() => dummySettings(object.dummy), [object.dummy]);
  const { scene } = useGLTF(DUMMY_MODELS[look]);
  const clips = useLoader(FBXLoader, [DUMMY_URLS[0], ...CIVILIAN_URLS]) as Group[];
  const lead = useMemo((): Lead => ({
    guide: (rig, { terrain }, start) => civilianGuide(
      new Civilian(start, yawOf(object.rotation), role === "stroll", object.id, encounter.civilians),
      civilianPose(scene, look, rig, clips[0], clips.slice(1)), { terrain, encounter }),
  }), [scene, clips, look, role, object, encounter]);
  return <DummyBody {...props} lead={lead} />;
}

const ROLES: Record<DummyRole, ComponentType<RoleProps>> = {
  none: DummyBody, guard: GuardDummy, stalker: StalkerDummy, robot: RobotDummy, stroll: CivilianDummy, stay: CivilianDummy,
};

/** A practice opponent: moves like the enemy it copies, takes every weapon
 * like a living body, never dies and never wounds. */
export const TrainingDummy = memo(function TrainingDummy(props: EnemyActorProps) {
  const { role } = dummySettings(props.object.dummy);
  const Role = ROLES[role] ?? DummyBody;
  return <Role {...props} />;
});

function DummyBody({ object, terrain, audio, encounter, lead }: RoleProps) {
  const settings = useMemo(() => dummySettings(object.dummy), [object.dummy]);
  const { scene } = useGLTF(DUMMY_MODELS[settings.look]);
  const sources = useLoader(FBXLoader, DUMMY_URLS) as Group[];
  const { world, rapier } = useRapier();
  const peaceful = isPeaceful(settings.role);
  const hero = heroRig(useLevelSource().character) === "hub" ? "wood" : "pilot";
  const body = useRef<RapierRigidBody>(null);
  const live = useRef<LiveBody>(null);
  const guide = useRef<DummyGuide>(null);
  const data = useMemo(() => ({ target: object.id }), [object.id]);
  const actor = useMemo(() => {
    const { look } = settings;
    const rig = dummyRig(scene, sources, look, dummySize(look, hero, object.id));
    return {
      climb: settings.role === "stalker" || settings.role === "robot" ? dummyClimb(rig.root) : null,
      rig, contact: new RagdollContact({ world, rapier }), fallen: new Set<LiveBody>(),
      feet: new Vector3(...object.position), torso: rig.root.getObjectByName("mixamorigSpine1")!,
      ends: ["Hips", "Spine2"].map(name => rig.root.getObjectByName("mixamorig" + name)!),
      time: 0, sinceStep: 0, last: -Infinity, awake: 0,
    };
  }, [scene, sources, settings, hero, world, rapier, object.id, object.position]);

  /** The limbs join the physics world, in the pose the guide has at this moment. */
  const wake = useCallback((start: Vector3, yaw: number) => {
    const dummy = live.current = new LiveBody({ world, rapier }, actor.rig, settings, start, yaw, guide.current ?? undefined);
    if (peaceful && guide.current) dummy.settle();
    actor.awake = 1.5;
    return dummy;
  }, [world, rapier, actor, settings, peaceful]);

  useLayoutEffect(() => {
    const { rig, torso, ends } = actor;
    const own = object.name || ENEMY_KINDS.dummy.name;
    const name = lead ? `${own} · ${DUMMY_ROLES[settings.role]}` : own;
    rig.root.position.set(...object.position);
    rig.root.rotation.set(0, yawOf(object.rotation), 0);
    rig.sample(0);
    let felt: Object3D | undefined;

    function land(bone: Object3D | undefined, point: Vector3, dir: Vector3, weapon: string, impulse: number, damage: number, blade?: BladeBlow, boot = false, round = false) {
      const dummy = live.current ?? (guide.current && wake(guide.current.position, guide.current.yaw));
      if (!dummy) return;
      const lying = dummy.mode === "down";
      const thrown = boot && dummy.throwOff(dir, impulse);
      if (blade && !lying) dummy.cut(dir, blade);
      else if (round) dummy.riddle(dir, damage);
      const fell = !thrown && dummy.strike(bone, point, dir, impulse);
      if (impulse < 4) return;
      guide.current?.hurt(!!blade);
      const force = impulse * settings.force;
      const { blow, series } = useDummyBlow.getState();
      // The kick that follows a heavy cut belongs to the same blow.
      const same = blow?.id === object.id && actor.time - actor.last < 0.02;
      const fresh = !same && (blow?.id !== object.id || actor.time - actor.last > SERIES);
      actor.last = actor.time;
      const total = same ? blow.impulse + force : force;
      useDummyBlow.setState(s => ({
        blow: {
          id: object.id, name, weapon: same ? blow.weapon : weapon, part: same ? blow.part : partName(bone?.name),
          damage: same ? blow.damage + damage : damage, impulse: total, poise: dummy.poise,
          result: thrown ? "відлітає" : fell ? "падає" : lying ? "лежить" : total / settings.mass > 0.5 ? "відступає" : "стоїть",
        },
        series: fresh ? 1 : same ? series : series + 1,
        total: fresh ? damage : s.total + damage,
      }));
      const head = /head|neck/i.test(bone?.name ?? "");
      if (damage) useHitMarker.setState(s => ({ count: s.count + 1, kind: head ? "head" : "body" }));
      audio.current.sfx?.pain(actor, "guard", force > 90 || head ? "heavy" : "hit", point);
    }

    const release = registerTarget(object.id, hit => {
      const met = hit.contact ?? rig.surface.locate(hit.point, hit.dir);
      const point = met?.point ?? hit.point, normal = met?.normal ?? hit.normal;
      const { name: weapon, impulse } = blowOf(hit, useRifle.getState().weapon);
      land(met?.bone, point, hit.dir, weapon, impulse, hit.damage ?? 10, hit.blade, false, !hit.blade && !hit.saw && (hit.damage ?? 10) < LIGHT);
      if (!settings.blood) return { metal: true, point, normal };
      return { point, normal, bone: met?.bone, headshot: /head|neck/i.test(met?.bone.name ?? "") };
    }, {
      surface: rig.surface, feet: actor.feet, alive: () => true,
      proneTorso: () => live.current?.low ? { center: torso, ends } : undefined,
      canKick: () => !!live.current?.standing && (!guide.current?.airborne || !!guide.current.climbing),
      bystander: peaceful ? {
        blocking() {
          const core = body.current?.collider(0), player = playerQuery.first?.rigidBody?.collider(0);
          // The solver leaves a millimetre of separation between resting bodies.
          return !!(live.current?.standing && core && player && !core.isSensor() && core.contactCollider(player, .002));
        },
        chest: out => torso.getWorldPosition(out),
        touch(from, towards, out) {
          const dir = towards.clone().sub(from).normalize();
          // Only lean on a real triangle. A near miss between arm and chest has no support.
          const met = rig.surface.locate(towards.clone().addScaledVector(dir, -0.1), dir, true);
          if (!met) return false;
          felt = met.bone;
          out.at.copy(met.point);
          out.normal.copy(met.normal);
          return true;
        },
        press: (point, dir, speed, dt, step) => live.current?.leanOn(felt, point, dir, speed, dt, step),
      } : undefined,
      kick: (dir, stop) => {
        const cut = isBlade(useRifle.getState().weapon) && useRifle.getState().firing && !rifleRuntime.kick;
        const point = torso.getWorldPosition(new Vector3());
        land(torso, point, dir, "Удар ногою", kickImpulse(cut), 0, undefined, true);
        live.current?.hold(stop);
        audio.current.sfx?.stalker(point, "hit");
      },
    }, fireJoints(rig.root));
    return () => {
      release();
      actor.contact.dispose();
      actor.fallen.clear();
      live.current?.dispose();
      guide.current?.leave();
      guide.current = null;
      rig.dispose();
      live.current = null;
      useDummyBlow.setState(useDummyBlow.getInitialState());
    };
  }, [actor, object, settings, audio, lead, wake, peaceful]);

  useBeforePhysicsStep(() => {
    live.current?.pull(world.timestep);
    // A body on the ground gives way to the player's boots.
    actor.contact.step(playerQuery.first?.rigidBody, actor.fallen);
  });
  useAfterPhysicsStep(() => {
    live.current?.record();
    actor.sinceStep = 0;
  });

  useFrame(({ camera }, frameDelta) => {
    const dt = Math.min(frameDelta, 0.1);
    actor.time += dt;
    actor.sinceStep += dt;
    const player = peaceful ? playerQuery.first?.rigidBody?.translation() : undefined;
    if (!live.current && !guide.current) {
      // The floor under the marker gets its collider a little later.
      const [x, y, z] = object.position;
      const floor = terrain.ground(x, z, y + 0.38, 1000);
      if (!floor) return;
      const start = new Vector3(x, floor.y, z);
      if (lead) {
        guide.current = lead.guide(actor.rig, { terrain, encounter, sfx: () => audio.current.sfx }, start.clone());
        const { brain } = guide.current;
        if (brain) {
          terrain.place(brain);
          brain.home.copy(start.copy(guide.current.position));
        }
      }
      if (!lead || !peaceful) wake(start, yawOf(object.rotation));
    }
    if (peaceful && guide.current) {
      // Out of reach a civilian is only a moving picture: a crowd costs no more than its animation.
      const { position } = guide.current;
      const far = player ? Math.hypot(player.x - position.x, player.z - position.z) : Infinity;
      actor.awake -= dt;
      if (live.current?.atEase && actor.awake < 0 && far > REST) {
        actor.fallen.delete(live.current);
        live.current.dispose();
        live.current = null;
      }
      if (!live.current) {
        guide.current.step(dt);
        if (far < WAKE) wake(position, guide.current.yaw);
        else {
          const { root } = actor.rig;
          root.position.copy(position);
          root.rotation.set(0, guide.current.yaw, 0);
          guide.current.pose();
          root.updateMatrixWorld(true);
          actor.feet.copy(position);
          actor.rig.updateDetail(camera.position.distanceToSquared(position));
          body.current?.setNextKinematicTranslation(actor.feet);
          return;
        }
      }
    }
    const dummy = live.current!;
    dummy.think(dt, terrain);
    const down = dummy.mode === "down";
    if (down || (player && Math.hypot(player.x - dummy.feet.x, player.z - dummy.feet.z) < 0.8)) actor.fallen.add(dummy);
    else actor.fallen.delete(dummy);
    dummy.draw(Math.min(1, actor.sinceStep / world.timestep));
    const brain = guide.current?.brain;
    if (brain && "down" in brain) {
      brain.down = !dummy.standing;
      if (encounter.hunters.size >= 3 || brain.climbing) actor.climb?.(brain, dt);
      else brain.handholds = undefined;
    }
    const { hips } = dummy;
    actor.rig.updateDetail(camera.position.distanceToSquared(hips));
    // On its feet the capsule stays under the body: hips that lunge ahead would shove the player.
    if (dummy.standing) actor.feet.copy(dummy.feet);
    else actor.feet.set(hips.x, down ? hips.y - 0.15 : dummy.feet.y, hips.z);

    if (!body.current) return;
    body.current.setNextKinematicTranslation(actor.feet);
    layShell(body.current, dummy.mode !== "stand", capsule.centre, actor.feet, actor.ends[0], actor.ends[1]);
  });

  return <>
    <primitive object={actor.rig.root} name={"enemy-" + object.id} dispose={null} />
    <RigidBody ref={body} type="kinematicPosition" colliders={false} position={object.position} userData={data}>
      <CapsuleCollider args={[capsule.half, peaceful ? CORE : RADIUS]} position={[0, capsule.centre, 0]} collisionGroups={ENEMY_BODY} />
    </RigidBody>
  </>;
}
