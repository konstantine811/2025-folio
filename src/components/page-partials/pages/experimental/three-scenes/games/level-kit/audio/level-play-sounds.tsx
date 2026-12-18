import { useFrame } from "@react-three/fiber";
import { interactionGroups, useRapier } from "@react-three/rapier";
import { useEffect, useMemo, useState, type RefObject } from "react";
import type { Vector3 } from "three";
import { rifleRuntime, useRifle } from "../../../character-controller/rifle/rifle-store";
import { RELOAD, RIFLE } from "../../../character-controller/rifle/rifle-config";
import { FootfallSounds } from "./footfall-sounds";
import { LevelSfx, type ReloadStage, type SfxSurface } from "./level-sfx";

const HEIGHTFIELD = 7; // rapier ShapeType.HeightField (the desert)
/** Reload clip beats, as fractions of RIFLE.reloadSeconds. */
const RELOAD_BEATS: [number, ReloadStage][] = [
  [RELOAD.unlock, "out"],
  [RELOAD.lock - 0.1 / RIFLE.reloadSeconds, "in"], // lock click is 100 ms into the sample
  [RELOAD.bolt, "bolt"],
];
export type PlayAudio = { sfx?: LevelSfx; footfalls?: FootfallSounds };

/**
 * Owns the Play session's LevelSfx (one AudioContext, closed on exit) and
 * wires it up: the listener on the camera, rifle equip / shots / reload
 * beats, wind (stronger over deserts) and M to mute. Mount inside <Physics>.
 * Footsteps (FootIK) and impacts (RifleShots) reach it through `audio`.
 */
export function LevelPlaySounds({ audio, desert }: { audio: RefObject<PlayAudio>; desert: boolean }) {
  const surfaceAt = useSurfaceProbe();
  const [sfx, setSfx] = useState<LevelSfx>();
  useEffect(() => {
    const next = new LevelSfx();
    audio.current = { sfx: next, footfalls: new FootfallSounds(next, surfaceAt) };
    setSfx(next);
    const wake = () => next.resume();
    const key = (e: KeyboardEvent) => {
      wake();
      if (e.code === "KeyM" && !e.repeat) next.setMuted(!next.muted);
    };
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", key);
    wake();
    const unsubscribe = useRifle.subscribe((s, prev) => {
      if (s.armed !== prev.armed) next.equip(s.armed);
    });
    return () => {
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", key);
      unsubscribe();
      audio.current = {};
      next.dispose();
    };
  }, [audio, surfaceAt]);

  useEffect(() => {
    sfx?.setWind(desert ? 1 : 0.35);
  }, [sfx, desert]);

  const track = useMemo(() => ({ shots: rifleRuntime.shots, reload: -1 }), []);
  useFrame(({ camera }) => {
    if (!sfx) return;
    sfx.listen(camera);
    // a reset rifle starts counting from zero again
    if (rifleRuntime.shots < track.shots) track.shots = rifleRuntime.shots;
    if (rifleRuntime.shots > track.shots) {
      track.shots = rifleRuntime.shots;
      sfx.shot(useRifle.getState().aiming);
    }
    const r = rifleRuntime.reload;
    for (const [at, stage] of RELOAD_BEATS) if (track.reload < at && r >= at) sfx.reload(stage);
    track.reload = r;
  });

  return null;
}

/** A ray straight down: sand (the desert heightfield) or a hard floor. */
function useSurfaceProbe() {
  const { world, rapier } = useRapier();
  return useMemo(() => {
    const ray = new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    const filter = interactionGroups(0, [1]);
    return (p: Vector3): SfxSurface => {
      ray.origin = { x: p.x, y: p.y + 0.3, z: p.z };
      const hit = world.castRay(ray, 1.5, true, undefined, filter);
      return hit?.collider.shapeType() === HEIGHTFIELD ? "sand" : "floor";
    };
  }, [world, rapier]);
}
