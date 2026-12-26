import { useGLTF } from "@react-three/drei";
import { useFrame, useLoader } from "@react-three/fiber";
import { CapsuleCollider, RigidBody, useAfterPhysicsStep, useBeforePhysicsStep, useRapier, type RapierRigidBody } from "@react-three/rapier";
import { memo, useLayoutEffect, useMemo, useRef } from "react";
import { Quaternion, Vector3, type Group, type Object3D } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { playerQuery } from "../../../character-controller/ecs";
import { rifleRuntime, useRifle } from "../../../character-controller/rifle/rifle-store";
import { fireJoints, registerTarget } from "../../../character-controller/rifle/rifle-targets";
import { isBlade } from "../../../character-controller/rifle/weapons";
import { ENEMY_BODY } from "../physics-layers";
import type { EnemyActorProps } from "./enemy-actor";
import { dummyRig, DUMMY_MODELS, DUMMY_URLS } from "./dummy-rig";
import { blowOf, dummySettings, kickImpulse, partName, useDummyBlow } from "./dummy-settings";
import { ENEMY_KINDS } from "./enemy-kinds";
import { RADIUS } from "./enemy-navigation";
import { useHitMarker } from "./level-combat";
import { LiveBody } from "./live-body";
import { RagdollContact } from "./ragdoll-contact";

const { capsule } = ENEMY_KINDS.dummy;
const up = new Vector3(0, 1, 0), upright = new Quaternion();
/** Blows closer together than this count as one series on the panel. */
const SERIES = 2.5;

/** A practice opponent: takes every weapon like a living body and never dies. */
export const TrainingDummy = memo(function TrainingDummy({ object, terrain, audio }: EnemyActorProps) {
  const settings = useMemo(() => dummySettings(object.dummy), [object.dummy]);
  const { scene } = useGLTF(DUMMY_MODELS[settings.look]);
  const sources = useLoader(FBXLoader, DUMMY_URLS) as Group[];
  const { world, rapier } = useRapier();
  const body = useRef<RapierRigidBody>(null);
  const live = useRef<LiveBody>(null);
  const data = useMemo(() => ({ target: object.id }), [object.id]);
  const actor = useMemo(() => {
    const rig = dummyRig(scene, sources, settings.look);
    return {
      rig, contact: new RagdollContact({ world, rapier }), fallen: new Set<LiveBody>(),
      feet: new Vector3(...object.position), torso: rig.root.getObjectByName("mixamorigSpine1")!,
      ends: ["Hips", "Spine2"].map(name => rig.root.getObjectByName("mixamorig" + name)!),
      time: 0, sinceStep: 0, last: -Infinity, axis: new Vector3(), turn: new Quaternion(),
    };
  }, [scene, sources, settings.look, world, rapier, object.position]);

  useLayoutEffect(() => {
    const { rig, torso, ends } = actor;
    const name = object.name || ENEMY_KINDS.dummy.name;
    rig.root.position.set(...object.position);
    rig.root.rotation.y = object.rotation[1];
    rig.sample(0);

    function land(bone: Object3D | undefined, point: Vector3, dir: Vector3, weapon: string, impulse: number, damage: number) {
      const dummy = live.current;
      if (!dummy) return;
      const lying = dummy.mode === "down";
      const fell = dummy.strike(bone, point, dir, impulse);
      if (impulse < 4) return;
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
          result: fell ? "падає" : lying ? "лежить" : total / settings.mass > 0.5 ? "відступає" : "стоїть",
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
      land(met?.bone, point, hit.dir, weapon, impulse, hit.damage ?? 10);
      if (!settings.blood) return { metal: true, point, normal };
      return { point, normal, bone: met?.bone, headshot: /head|neck/i.test(met?.bone.name ?? "") };
    }, {
      surface: rig.surface, feet: actor.feet, alive: () => true,
      proneTorso: () => live.current?.low ? { center: torso, ends } : undefined,
      canKick: () => !!live.current?.standing,
      kick: dir => {
        const cut = isBlade(useRifle.getState().weapon) && useRifle.getState().firing && !rifleRuntime.kick;
        const point = torso.getWorldPosition(new Vector3());
        land(torso, point, dir, "Удар ногою", kickImpulse(cut), 0);
        audio.current.sfx?.stalker(point, "hit");
      },
    }, fireJoints(rig.root));
    return () => {
      release();
      actor.contact.dispose();
      actor.fallen.clear();
      live.current?.dispose();
      rig.dispose();
      live.current = null;
      useDummyBlow.setState(useDummyBlow.getInitialState());
    };
  }, [actor, object, settings, audio]);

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
      live.current = new LiveBody({ world, rapier }, actor.rig, settings, new Vector3(x, floor.y, z), object.rotation[1]);
    }
    const dummy = live.current;
    dummy.think(dt, terrain);
    const down = dummy.mode === "down";
    if (down) actor.fallen.add(dummy);
    else actor.fallen.delete(dummy);
    dummy.draw(Math.min(1, actor.sinceStep / world.timestep));
    const { hips } = dummy;
    actor.rig.updateDetail(camera.position.distanceToSquared(hips));
    actor.feet.set(hips.x, down ? hips.y - 0.15 : dummy.feet.y, hips.z);

    // One capsule takes the rounds and blades: upright, or along a body on the
    // ground, where it no longer blocks the player.
    const shell = body.current?.collider(0);
    if (!body.current || !shell) return;
    body.current.setNextKinematicTranslation(actor.feet);
    const low = dummy.mode !== "stand";
    if (shell.isSensor() !== low) {
      shell.setSensor(low);
      if (!low) {
        shell.setRotationWrtParent(upright);
        shell.setTranslationWrtParent(actor.axis.set(0, capsule.centre, 0));
      }
    }
    if (low) {
      const [pelvis, chest] = actor.ends;
      actor.axis.setFromMatrixPosition(chest.matrixWorld).sub(hips);
      actor.axis.y += 0.0001;
      shell.setRotationWrtParent(actor.turn.setFromUnitVectors(up, actor.axis.normalize()));
      actor.axis.setFromMatrixPosition(chest.matrixWorld).add(v.setFromMatrixPosition(pelvis.matrixWorld)).multiplyScalar(0.5).sub(actor.feet);
      shell.setTranslationWrtParent(actor.axis);
    }
  });

  return <>
    <primitive object={actor.rig.root} name={"enemy-" + object.id} dispose={null} />
    <RigidBody ref={body} type="kinematicPosition" colliders={false} position={object.position} userData={data}>
      <CapsuleCollider args={[capsule.half, RADIUS]} position={[0, capsule.centre, 0]} collisionGroups={ENEMY_BODY} />
    </RigidBody>
  </>;
});
const v = new Vector3();
