import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { CapsuleCollider, RigidBody, useRapier, type RapierRigidBody } from "@react-three/rapier";
import { memo, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { MathUtils, Vector3 } from "three";
import { usePlayerPositionStore } from "../../../character-controller/physics-world/usePlayerPositionStore";
import { BodySurface } from "../../../character-controller/rifle/body-surface";
import type { BloodFx } from "../../../character-controller/rifle/rifle-blood";
import { registerTarget } from "../../../character-controller/rifle/rifle-targets";
import type { PlayAudio } from "../audio/level-play-sounds";
import type { StalkerTracks } from "../landscape/stalker-tracks";
import { STALKER_NAME } from "../level-objects";
import type { LevelObject } from "../level.types";
import { useLevelEditorStore } from "../use-level-editor-store";
import { RADIUS, type Terrain } from "./enemy-navigation";
import { enemyPhase } from "./enemy-tactics";
import { hpAfterHit, type Encounter } from "./level-combat";
import { StalkerBrain } from "./stalker-brain";
import { stalkerRig, STALKER_URL } from "./stalker-rig";

type Props = {
  object: LevelObject;
  index: number;
  terrain: Terrain;
  audio: RefObject<PlayAudio>;
  blood: RefObject<BloodFx | null>;
  encounter: Encounter;
  bodyGroups: number;
  shotGroups: number;
  tracks?: StalkerTracks;
};

const FALL = 0.82;

export const SandStalker = memo(function SandStalker({ object, index, terrain, audio, blood, encounter, bodyGroups, shotGroups, tracks }: Props) {
  const { world, rapier } = useRapier();
  const { scene, animations } = useGLTF(STALKER_URL);
  const body = useRef<RapierRigidBody>(null);
  const actor = useMemo(() => {
    const label = `${index} · ${object.name || STALKER_NAME}`;
    const brain = new StalkerBrain(new Vector3(...object.position), object.rotation[1], enemyPhase(object.id), label);
    const rig = stalkerRig(scene, animations);
    rig.model.userData.camExcludeCollision = true;
    rig.model.rotation.set(0, brain.yaw, 0, "YXZ");
    rig.pose("Idle", brain.time, 0);
    const direction = new Vector3();
    return {
      brain, rig, direction, ray: new rapier.Ray(brain.strikeFrom, direction),
      ankle: new Vector3(), toe: new Vector3(),
      data: { target: object.id }, placed: false, hp: encounter.enemyHealth, dead: -1, drop: 0,
      surface: new BodySurface(rig.model), torso: rig.model.getObjectByName("mixamorigSpine1")!,
    };
  }, [scene, animations, encounter, object, index, rapier]);
  const { rig, brain } = actor;

  useLayoutEffect(() => {
    encounter.stalkers.add(brain);
    const release = registerTarget(object.id, ({ point, normal, dir }) => {
      if (actor.dead >= 0) return;
      const wound = actor.surface.locate(point, dir) ?? { point, normal };
      actor.hp = hpAfterHit(actor.hp);
      const player = usePlayerPositionStore.getState().position;
      if (player) brain.alert(player, true);
      if (actor.hp) return wound;
      actor.dead = 0;
      encounter.stalkers.delete(brain);
      body.current?.collider(0)?.setEnabled(false);
      const p = brain.position;
      const floor = terrain.ground(p.x, p.z, p.y + 0.35, 20);
      actor.drop = floor ? p.y - floor.y : brain.lift;
      return { ...wound, killed: { torso: actor.torso, settle: FALL } };
    });
    return () => {
      release();
      encounter.stalkers.delete(brain);
      rig.dispose();
    };
  }, [object.id, actor, brain, rig, encounter, terrain]);

  useFrame(({ camera }, frameDelta) => {
    const p = brain.position;
    if (!actor.placed) {
      const floor = terrain.ground(p.x, p.z, p.y + 0.38, 1000);
      if (!floor || !body.current) return;
      p.y = floor.y;
      terrain.place(brain);
      brain.home.copy(p);
      body.current.setTranslation(p, true);
      actor.placed = true;
    }
    const { playStatus, playMenu } = useLevelEditorStore.getState();
    if (playStatus !== "ready" || playMenu) return;
    const dt = Math.min(frameDelta, 0.1);
    if (actor.dead >= 0) {
      if (actor.dead >= FALL) return;
      actor.dead += dt;
      const t = Math.min(1, actor.dead / FALL);
      rig.pose("Idle", 0, dt);
      rig.model.rotation.x = -Math.PI / 2 * MathUtils.smoothstep(t * t, 0, 1);
      rig.model.position.y = 0.24 * t - actor.drop * t * t;
      return;
    }

    const player = usePlayerPositionStore.getState().position;
    if (!player) return;
    const upper = encounter.sight.upperBody;
    const strike = brain.update(dt, player, terrain, upper);
    body.current?.setNextKinematicTranslation(p);
    // The hips already include the jump. Only the physics capsule needs the lift.
    rig.model.position.set(0, -brain.lift, 0);
    if (rig.model.parent) {
      // The interpolated body can lag the pose by a whole frame at sprint
      // speed. Keep the animated hips and contact solve on the same arc.
      rig.model.position.add(p).sub(rig.model.parent.position);
    }
    rig.model.rotation.y = brain.yaw;
    const contact = rig.pose(brain.motion, brain.time, dt, upper);
    const cue = brain.cue;
    if (cue && cue !== "takeoff") audio.current.sfx?.stalker(p, cue);
    if (tracks && cue && cue !== "windup") {
      const root = cue === "takeoff" ? brain.pushOff : p;
      const kind = cue === "step" ? (brain.motion === "Sprint" ? "sprint" : "walk") : cue;
      const { ankle, toe } = actor;
      for (let i = 0; i < rig.feet.length; i++) {
        if (cue === "step" && i !== brain.plantedFoot) continue;
        const side = i === 0 ? 1 : -1;
        if (cue === "takeoff") {
          // Both jump clips push through the toes 30 cm either side of the hips.
          const x = Math.sin(brain.yaw), z = Math.cos(brain.yaw);
          ankle.set(root.x + side*.3*z - .2*x, root.y, root.z - side*.3*x - .2*z);
          toe.set(ankle.x + .18*x, root.y, ankle.z + .18*z);
        } else {
          rig.feet[i].ankle.getWorldPosition(ankle);
          rig.feet[i].toe.getWorldPosition(toe);
        }
        tracks.contact(kind, ankle, toe, side, root.y, player, terrain.ground);
      }
    }
    if (!strike || !contact) return;

    // A moving obstacle or a different enemy can intercept the strike.
    const { ray, direction } = actor;
    const length = direction.copy(contact).sub(brain.strikeFrom).length();
    direction.normalize();
    const hit = world.castRay(ray, length + 0.12, true, undefined, shotGroups, undefined, body.current!);
    const other = hit?.collider.parent();
    if (!other || (other.userData as { type?: string })?.type !== "player") return;
    const heavy = brain.motion === "Pounce";
    const view = camera.matrixWorld.elements;
    const side = -(direction.x * view[0] + direction.z * view[2]);
    if (encounter.melee(other, p, heavy, side)) {
      brain.connected();
      blood.current?.slash(contact, direction, heavy);
      audio.current.sfx?.stalker(contact, "hit");
    }
  });

  return (
    <RigidBody ref={body} type="kinematicPosition" colliders={false} position={object.position} userData={actor.data}>
      <CapsuleCollider args={[0.95, RADIUS]} position={[0, 1.31, 0]} collisionGroups={bodyGroups} />
      <primitive object={rig.model} name={"stalker-" + object.id} dispose={null} />
    </RigidBody>
  );
});
