import { useGLTF } from "@react-three/drei";
import { useFrame, useLoader } from "@react-three/fiber";
import { CapsuleCollider, RigidBody, useAfterPhysicsStep, useBeforePhysicsStep, useRapier, type RapierRigidBody } from "@react-three/rapier";
import { memo, useLayoutEffect, useMemo, useRef, type ComponentType } from "react";
import { Vector3, type Group, type Object3D } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { playerQuery } from "../../../character-controller/ecs";
import { sampleHubConfig } from "../../starter-hub/sample-hub.config";
import { rifleRuntime, useRifle } from "../../../character-controller/rifle/rifle-store";
import { fireJoints, registerTarget, type BladeBlow } from "../../../character-controller/rifle/rifle-targets";
import { isBlade } from "../../../character-controller/rifle/weapons";
import { ENEMY_BODY } from "../physics-layers";
import { heroRig } from "../level.types";
import { activeLevel, useLevelEditorStore } from "../use-level-editor-store";
import { bodyDouble, strideRatio } from "./body-double";
import { layShell } from "./body-shell";
import type { EnemyActorProps } from "./enemy-actor";
import { createEnemyRig } from "./enemy-animation";
import { EnemyBrain } from "./enemy-brain";
import { guardGuide, hunterGuide, type DummyGuide, type Stage } from "./dummy-guides";
import { dummyRig, dummySize, DUMMY_MODELS, DUMMY_URLS, type DummyRig } from "./dummy-rig";
import { blowOf, DUMMY_ROLES, dummySettings, kickImpulse, partName, useDummyBlow, type DummyRole } from "./dummy-settings";
import { enemyPhase } from "./enemy-tactics";
import { useGuardAssets } from "./guard-enemy";
import { ROBOT_SCALE, robotProfile } from "./robot-rig";
import { resized, STALKER_PROFILE, StalkerBrain } from "./stalker-brain";
import { STALKER_SCALE } from "./stalker-motion";
import { stalkerRig, STALKER_URL } from "./stalker-rig";
import { useRobotAsset, useRobotRig } from "./use-robot-rig";
import { ENEMY_KINDS } from "./enemy-kinds";
import { RADIUS } from "./enemy-navigation";
import { useHitMarker } from "./level-combat";
import { LIGHT } from "./death-take";
import { LiveBody } from "./live-body";
import { RagdollContact } from "./ragdoll-contact";

const { capsule } = ENEMY_KINDS.dummy;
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
      const brain = new EnemyBrain(start, object.rotation[1], phase, label);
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
      const brain = new StalkerBrain(start, object.rotation[1], enemyPhase(object.id), label, resized(STALKER_PROFILE, ratio));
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
      const brain = new StalkerBrain(start, object.rotation[1], enemyPhase(object.id), label, resized(robotProfile, ratio));
      return hunterGuide(brain, actor, bodyDouble(scene, actor.model, rig), stage, ratio);
    },
  }), [scene, actor, object, label]);
  return <DummyBody {...props} lead={lead} />;
}

const ROLES: Record<DummyRole, ComponentType<RoleProps>> = {
  none: DummyBody, guard: GuardDummy, stalker: StalkerDummy, robot: RobotDummy,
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
  const hero = useLevelEditorStore(s => heroRig(activeLevel(s).hero ?? "hub")) === "hub" ? "wood" : "pilot";
  const body = useRef<RapierRigidBody>(null);
  const live = useRef<LiveBody>(null);
  const guide = useRef<DummyGuide>(null);
  const data = useMemo(() => ({ target: object.id }), [object.id]);
  const actor = useMemo(() => {
    const { look } = settings;
    const rig = dummyRig(scene, sources, look, dummySize(look, hero, object.id));
    return {
      rig, contact: new RagdollContact({ world, rapier }), fallen: new Set<LiveBody>(),
      feet: new Vector3(...object.position), torso: rig.root.getObjectByName("mixamorigSpine1")!,
      ends: ["Hips", "Spine2"].map(name => rig.root.getObjectByName("mixamorig" + name)!),
      time: 0, sinceStep: 0, last: -Infinity,
    };
  }, [scene, sources, settings, hero, world, rapier, object.id, object.position]);

  useLayoutEffect(() => {
    const { rig, torso, ends } = actor;
    const own = object.name || ENEMY_KINDS.dummy.name;
    const name = lead ? `${own} · ${DUMMY_ROLES[settings.role]}` : own;
    rig.root.position.set(...object.position);
    rig.root.rotation.set(0, object.rotation[1], 0);
    rig.sample(0);

    function land(bone: Object3D | undefined, point: Vector3, dir: Vector3, weapon: string, impulse: number, damage: number, blade?: BladeBlow, boot = false, round = false) {
      const dummy = live.current;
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
  }, [actor, object, settings, audio, lead]);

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
    if (!live.current) {
      // The floor under the marker gets its collider a little later.
      const [x, y, z] = object.position;
      const floor = terrain.ground(x, z, y + 0.38, 1000);
      if (!floor) return;
      const start = new Vector3(x, floor.y, z);
      if (lead) {
        guide.current = lead.guide(actor.rig, { terrain, encounter, sfx: () => audio.current.sfx }, start.clone());
        terrain.place(guide.current.brain);
        guide.current.brain.home.copy(start.copy(guide.current.position));
      }
      live.current = new LiveBody({ world, rapier }, actor.rig, settings, start, object.rotation[1], guide.current ?? undefined);
    }
    const dummy = live.current;
    dummy.think(dt, terrain);
    if (guide.current && "down" in guide.current.brain) guide.current.brain.down = !dummy.standing;
    const down = dummy.mode === "down";
    if (down) actor.fallen.add(dummy);
    else actor.fallen.delete(dummy);
    dummy.draw(Math.min(1, actor.sinceStep / world.timestep));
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
      <CapsuleCollider args={[capsule.half, RADIUS]} position={[0, capsule.centre, 0]} collisionGroups={ENEMY_BODY} />
    </RigidBody>
  </>;
}
