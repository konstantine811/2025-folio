import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Loop, loop } from "../audio";
import { playerRuntime, useProcessedStore } from "../store";
import { hordeRuntime } from "./horde";

/**
 * Looping beds: ventilation hum (always, after the intro), the alarm siren (loud at
 * midnight, then settles under the action), the horde's moans (by distance to the
 * nearest one) and the player's footsteps (faster when sprinting).
 */
const SIREN_LOUD = 0.32;
const SIREN_BED = 0.08;
const SIREN_SETTLE_S = 6;

export function Soundscape() {
  const phase = useProcessedStore((s) => s.phase);
  const loops = useRef<{ vent?: Loop; steps?: Loop; siren?: Loop; moans?: Loop }>({});
  const sirenSettled = useRef(false);

  // Beds that live from the countdown until the page closes.
  useEffect(() => {
    if (phase === "intro" || loops.current.vent) return;
    loops.current.vent = loop("ventilation", 0.22);
    loops.current.steps = loop("footsteps", 0);
  }, [phase]);

  // Siren + moans only while the doors are open.
  useEffect(() => {
    if (phase !== "chaos") return;
    const l = loops.current;
    sirenSettled.current = false;
    l.siren = loop("siren", SIREN_LOUD);
    l.moans = loop("moans", 0);
    return () => { l.siren?.stop(1.2); l.moans?.stop(1.2); l.siren = undefined; l.moans = undefined; };
  }, [phase]);

  useEffect(() => () => {
    const l = loops.current;
    l.vent?.stop(0.3); l.steps?.stop(0.1); l.siren?.stop(0.3); l.moans?.stop(0.3);
  }, []);

  useFrame(() => {
    const l = loops.current;
    const { phase, phaseStartedAt, overlay } = useProcessedStore.getState();
    const moving = playerRuntime.speed > 0.6 && !overlay && (phase === "countdown" || phase === "chaos");
    l.steps?.setVolume(moving ? 0.55 : 0, moving ? 0.05 : 0.08);
    l.steps?.setRate(playerRuntime.speed > 3.5 ? 1.5 : 1);

    if (phase !== "chaos") return;
    if (!sirenSettled.current && performance.now() - phaseStartedAt > SIREN_SETTLE_S * 1000) {
      sirenSettled.current = true;
      l.siren?.setVolume(SIREN_BED, 1.5);
    }
    let nearest = Infinity;
    for (const a of hordeRuntime.agents) {
      if (!a.spawned || a.dead) continue;
      nearest = Math.min(nearest, Math.hypot(a.position.x - playerRuntime.position.x, a.position.z - playerRuntime.position.z));
    }
    l.moans?.setVolume(nearest === Infinity ? 0 : Math.max(0, 1 - nearest / 14) * 0.5, 0.4);
  });

  return null;
}
