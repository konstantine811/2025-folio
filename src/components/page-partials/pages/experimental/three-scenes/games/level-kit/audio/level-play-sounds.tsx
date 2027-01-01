import { useFrame, useThree } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import { Vector3 } from "three";
import { isBlade } from "../../../character-controller/rifle/weapons";
import { boot } from "../../../character-controller/rifle/boot-kick";
import { rifleRuntime, useRifle } from "../../../character-controller/rifle/rifle-store";
import { usePlaySession } from "../play-session";
import { useVitals } from "../enemies/level-combat";
import { SCENERY_QUERY } from "../physics-layers";
import { FootfallSounds } from "./footfall-sounds";
import { storm } from "../storm";
import type { LevelSfx, Reflection, SfxSurface } from "./level-sfx";
import { useLevelSfx } from "./use-level-sfx";

export type PlayAudio = { sfx?: LevelSfx; footfalls?: FootfallSounds; shot?: (muzzle: Vector3) => void };

/** Listen from the follow camera. Shots, impacts and drops come from their
 * actual game events, while handling follows the shared reload animation. */
export function LevelPlaySounds({ audio, desert }: { audio: RefObject<PlayAudio>; desert: boolean }) {
  const sound = useLevelSfx("play");
  const probe = useSoundProbe();
  useEffect(() => {
    const sfx = sound.current;
    if (!sfx) return;
    audio.current = {
      sfx, footfalls: new FootfallSounds(sfx, probe.surfaceAt),
      shot: muzzle => {
        if (!sfx.muted) sfx.shot(useRifle.getState().aiming, probe.reflections(muzzle));
      },
    };
    const stopPain = useVitals.subscribe((state, prev) => {
      if (state.hp >= prev.hp) return;
      sfx.pain(audio, "player", !state.hp ? "death" : prev.hp - state.hp >= 16 ? "heavy" : "hit");
    });
    const unsubscribe = useRifle.subscribe((s, prev) => {
      if (s.armed !== prev.armed || s.weapon !== prev.weapon) sfx.equip(s.armed);
    });
    return () => {
      stopPain();
      unsubscribe();
      audio.current = {};
    };
  }, [audio, sound, probe]);

  useEffect(() => {
    sound.current?.setWind(desert ? 1 : 0.48);
  }, [sound, desert]);

  const blown = useRef(0);
  const previous = useRef(-1);
  const swing = useRef(rifleRuntime.blades.serial);
  const kick = useRef(boot.serial);
  const clashes = useRef(rifleRuntime.clashes);
  useFrame(({ camera }, dt) => {
    const sfx = sound.current;
    if (!sfx) return;
    sfx.listen(camera);
    // A gust is heard as it is seen. Behind a wall it stays outside.
    if (storm.power && (blown.current += dt) > .12) {
      blown.current = 0;
      const blow = storm.power * storm.gust;
      sfx.setWind((.6 + storm.power * .7 + blow * 1.6) * (.45 + .55 * storm.open), .88 + .3 * blow, .3);
    }
    const { armed, weapon } = useRifle.getState();
    const { playStatus, playMenu } = usePlaySession.getState();
    if (playMenu || playStatus !== "ready") sfx.stopSaws();
    else if (armed && weapon === "saw") sfx.saw(rifleRuntime, rifleRuntime.kick ? Infinity : rifleRuntime.sinceShot);
    else sfx.stopSaw(rifleRuntime);
    if (armed && isBlade(weapon) && !playMenu && rifleRuntime.sinceShot>=.18 &&
        rifleRuntime.sinceShot<.67 && swing.current!==rifleRuntime.blades.serial) {
      swing.current=rifleRuntime.blades.serial;
      sfx.swordSwing(weapon==="dual",rifleRuntime.attack,!!rifleRuntime.kick);
    }
    if (kick.current !== boot.serial && boot.time >= .18) {
      kick.current = boot.serial;
      if (!playMenu) sfx.swordSwing(false, 0, true);
    }
    if (clashes.current !== rifleRuntime.clashes) {
      clashes.current = rifleRuntime.clashes;
      if (!playMenu && armed && weapon === "saw") sfx.sawBlock();
      if (!playMenu && armed && isBlade(weapon)) sfx.bladeClash();
    }
    const phase = rifleRuntime.reload;
    if (phase >= 0) sfx.reload(previous.current, phase);
    previous.current = phase;
  });

  return null;
}

function useSoundProbe() {
  const { world, rapier } = useRapier();
  const camera = useThree(s => s.camera);
  return useMemo(() => {
    const ray = new rapier.Ray(new Vector3(), new Vector3());
    const filter = SCENERY_QUERY;
    const direction = new Vector3();
    const hard = (n: number) => n !== rapier.ShapeType.HeightField;
    function surfaceAt(p: Vector3): SfxSurface {
      ray.origin = { x: p.x, y: p.y + 0.3, z: p.z };
      ray.dir = { x: 0, y: -1, z: 0 };
      const hit = world.castRay(ray, 1.5, true, undefined, filter);
      return hit && !hard(hit.collider.shapeType()) ? "sand" : "floor";
    }
    // Probe once per round. The open range recording already has a tail.
    // Only hard walls and ceilings contribute additional early reflections.
    function reflections(muzzle: Vector3): Reflection[] {
      const hits: Reflection[] = [];
      ray.origin = muzzle;
      ray.dir = direction;
      function probe(pan: number) {
        const hit = world.castRay(ray, 32, true, undefined, filter);
        if (hit && hard(hit.collider.shapeType())) hits.push({ distance: hit.timeOfImpact, pan });
      }
      direction.setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
      probe(0.83);
      direction.negate();
      probe(-0.83);
      direction.setFromMatrixColumn(camera.matrixWorld, 2).setY(0).normalize().negate();
      probe(0);
      direction.set(0, 1, 0);
      probe(0);
      return hits;
    }
    return { surfaceAt, reflections };
  }, [camera, world, rapier]);
}
