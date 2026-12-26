import { useFrame } from "@react-three/fiber";
import { useBeforePhysicsStep, useRapier } from "@react-three/rapier";
import { Suspense, useEffect, useLayoutEffect, useMemo, useReducer, type ComponentType, type RefObject } from "react";
import type { Group } from "three";
import { playerQuery } from "../../../character-controller/ecs";
import { usePlayerPositionStore } from "../../../character-controller/physics-world/usePlayerPositionStore";
import type { BloodFx } from "../../../character-controller/rifle/rifle-blood";
import type { PlayAudio } from "../audio/level-play-sounds";
import type { StalkerTracks } from "../landscape/stalker-tracks";
import type { LevelObject } from "../level.types";
import { SCENERY_QUERY } from "../physics-layers";
import { usePlaySession } from "../play-session";
import type { EnemyActorProps } from "./enemy-actor";
import { enemyKindOf, type EnemyKind } from "./enemy-kinds";
import { enemyTerrain } from "./enemy-navigation";
import { EnemyRemains } from "./enemy-remains";
import { TrainingDummy } from "./dummy-enemy";
import { GuardEnemy } from "./guard-enemy";
import { SandStalker, SkeletonRobot } from "./hunter-enemy";
import { advanceMission } from "../../arah/artillery";
import { Battlefield } from "../../arah/battlefield";
import { Medkits } from "../../arah/medkits";
import { type Encounter, MAX_HP, useEnemyRoster, useVitals } from "./level-combat";
import { RagdollContact } from "./ragdoll-contact";
import type { FoundryLine } from "./foundry-line";
import { useLoot } from "./weapon-loot";
import { WeaponDrops } from "./weapon-drops";

/** The Play component behind each enemy kind. */
const ENEMY_ACTORS: Record<EnemyKind, ComponentType<EnemyActorProps>> = {
  guard: GuardEnemy,
  stalker: SandStalker,
  robot: SkeletonRobot,
  dummy: TrainingDummy,
};

type LevelEnemiesProps = {
  tracks?: StalkerTracks;
  objects: LevelObject[];
  lines: FoundryLine[];
  encounter: Encounter;
  blood: RefObject<BloodFx | null>;
  audio: RefObject<PlayAudio>;
  playerAnchor: RefObject<Group | null>;
};

// Limit unclaimed weapons to the same lifetime as their original bodies.
function retireDrop(id: string) {
  const { drops, focus } = useLoot.getState();
  if (drops.some(drop => drop.id === id)) {
    useLoot.setState({ drops: drops.filter(drop => drop.id !== id), focus: focus?.id === id ? null : focus });
  }
}

/** Every enemy in Play, plus what they share: terrain queries, the ragdoll
 * pusher, remains, dropped weapons, the player's sampled pose and tracks. */
export function LevelEnemies({ objects, lines, encounter, audio, blood, playerAnchor, tracks }: LevelEnemiesProps) {
  const [, refresh] = useReducer(n => n + 1, 0);
  const { world, rapier } = useRapier();
  const terrain = useMemo(() => enemyTerrain({ world, rapier }, SCENERY_QUERY, encounter), [world, rapier, encounter]);
  const remains = useMemo(() => new EnemyRemains(encounter.fallen), [encounter]);
  useLayoutEffect(() => () => remains.dispose(), [remains]);
  const contact = useMemo(() => new RagdollContact({ world, rapier }), [world, rapier]);
  useBeforePhysicsStep(() => contact.step(playerQuery.first?.rigidBody, encounter.fallen));
  useLayoutEffect(() => () => contact.dispose(), [contact]);
  // After physics and before any guard runs its perception checks.
  useFrame(({ camera }) => {
    camera.getWorldDirection(encounter.view);
    encounter.sight.sample(playerAnchor.current?.parent);
  }, -0.5);
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => { encounter.reduceMotion = motion.matches; };
    sync();
    motion.addEventListener("change", sync);
    return () => motion.removeEventListener("change", sync);
  }, [encounter]);
  useEffect(() => {
    const stopRadio = encounter.run?.progress.subscribe((state, previous) => {
      if (state.phase !== previous.phase) audio.current.sfx?.radio(state.phase === "lost");
    });
    const save = () => encounter.saveExperience();
    window.addEventListener("pagehide", save);
    useEnemyRoster.setState({ encounter });
    return () => {
      stopRadio?.();
      window.removeEventListener("pagehide", save);
      save();
      useEnemyRoster.setState({ encounter: null });
      encounter.reset();
    };
  }, [encounter, audio]);
  useFrame(({ camera }, dt) => {
    const { playMenu, playStatus } = usePlaySession.getState();
    if (!playMenu && playStatus !== "finished") {
      const delta = Math.min(dt, 0.1);
      encounter.update(delta);
      remains.step(delta, blood.current, camera);
      const player = usePlayerPositionStore.getState().position;
      if (lines.length && player && playStatus === "ready") {
        if (encounter.run) {
          advanceMission(encounter, delta, player, terrain, playerQuery.first?.rigidBody, audio.current.sfx);
          if (encounter.run.finished) {
            usePlaySession.setState({ playStatus: "finished" });
            return;
          }
          const { hp } = useVitals.getState();
          const healed = encounter.run.collect(player, terrain, hp, MAX_HP);
          if (healed) useVitals.setState({ hp: hp + healed });
        }
        let changed = false;
        for (const line of lines) {
          if (line.step(delta, encounter, terrain, player, retireDrop)) changed = true;
        }
        if (changed) refresh();
      }
    }
    const viewer = tracks && playStatus === "ready" && usePlayerPositionStore.getState().position;
    if (viewer && tracks) tracks.advance(dt, viewer, camera.matrixWorld);
  });
  return (
    <>
      <primitive object={remains.group} dispose={null} />
      <WeaponDrops terrain={terrain} />
      {encounter.run && <>
        <Battlefield run={encounter.run} terrain={terrain} />
        <Medkits run={encounter.run} />
      </>}
      {objects.map((object, i) => {
        const Actor = ENEMY_ACTORS[enemyKindOf(object)];
        return <Suspense key={object.id} fallback={null}>
          <Actor object={object} index={i + 1} terrain={terrain} encounter={encounter} blood={blood} audio={audio} tracks={tracks} />
        </Suspense>;
      })}
      {lines.map(line => Array.from(line.units, unit =>
        <Suspense key={unit.object.id} fallback={null}>
          <SkeletonRobot object={unit.object} deployment={unit} index={objects.length + unit.number}
            terrain={terrain} encounter={encounter} audio={audio} blood={blood} />
        </Suspense>))}
      {tracks && <primitive object={tracks.group} dispose={null} />}
    </>
  );
}
