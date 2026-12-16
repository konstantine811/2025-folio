import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { Color, type MeshBasicMaterial as BasicMaterial } from "three";
import { lifeCues } from "../audio/interface-cues";
import { lightRange } from "../deck/deck-light";
import type { Journey } from "../tour/journey";
import { announce, raiseAlarm, shipPulse, useShipLife } from "./ship-life";

// The restart after a reset: dark, relays, lamps one by one, then the display.
const RESTART = 2.4;

/**
 * Power, alarm and PA. Scales the baked deck light, paints the alarm red and
 * schedules routine announcements. The pressure is reset from the bridge
 * terminal (pressure.reset()).
 */
export function ShipPower({ materials, trip, playing }: {
  materials: BasicMaterial[]; trip: Journey; playing: boolean;
}) {
  const base = useMemo(() => materials.map(m => ({ m, intensity: m.lightMapIntensity || Math.PI * lightRange, color: m.color.clone() })), [materials]);
  const clock = useMemo(() => ({ power: 1, restart: RESTART, nextAlarm: 160 + Math.random() * 60, played: 0, nextPa: 50 + Math.random() * 30 }), []);
  const tint = useMemo(() => new Color(), []);

  useEffect(() => () => {
    base.forEach(({ m, intensity, color }) => {
      m.lightMapIntensity = intensity;
      m.color.copy(color);
    });
  }, [base]);

  // Speak and sound what the store announces, whoever raised it.
  useEffect(() => useShipLife.subscribe((now, before) => {
    const audio = trip.audio;
    if (now.announcement && now.announcement !== before.announcement) void audio?.announce(now.announcement.line);
    if (now.alarm && !before.alarm) audio?.cue(lifeCues.powerdown, .7);
    // Reset from the terminal: the relays clunk home and the lights restart.
    if (!now.alarm && before.alarm) {
      audio?.cue(lifeCues.breaker, .8);
      clock.restart = 0;
    }
    if (now.alarm && !before.alarm) clock.restart = RESTART;
  }), [trip, clock]);

  useFrame(({ clock: { elapsedTime: t } }, delta) => {
    const dt = Math.min(delta, .1);
    const { alarm, lights, console: typing, viewing } = useShipLife.getState();
    if (playing) {
      clock.played += dt;
      // An occasional pressure alarm; never while the pilot is busy at a console.
      if (clock.played > clock.nextAlarm && !alarm && !typing && !viewing) {
        clock.nextAlarm = clock.played + 300 + Math.random() * 140;
        raiseAlarm();
      }
      if (clock.played > clock.nextPa && !alarm) {
        clock.nextPa = clock.played + 80 + Math.random() * 60;
        announce();
      }
    }
    // A failing supply: brownout and stutter; the beacons paint the deck red.
    // After a reset the deck stays dark a beat, then the lights catch unevenly.
    const restarting = clock.restart < RESTART;
    if (restarting) {
      clock.restart += dt;
      if (clock.restart >= RESTART) trip.audio?.cue(lifeCues.chime, .4);
    }
    const r = clock.restart;
    const flicker = lights === "flicker" ? (Math.sin(t * 23) * Math.sin(t * 7.1 + 1) > .55 ? .35 : 1) : 1;
    const catching = r < .45 ? .05 : r < 1.5 && Math.sin(r * 37) * Math.sin(r * 11.3) > .2 ? .3 : 1;
    const target = lights === "off" ? .1 : alarm ? .38 * flicker : restarting ? catching : flicker;
    clock.power += (target - clock.power) * (1 - Math.exp(-(target > clock.power ? 2.2 : 9) * dt));
    const redness = alarm ? .5 + .5 * Math.sin(t * 4.2) : 0;
    shipPulse.power = clock.power;
    shipPulse.red += (redness - shipPulse.red) * (1 - Math.exp(-14 * dt));
    tint.setRGB(1, 1 - .84 * shipPulse.red, 1 - .88 * shipPulse.red);
    for (const { m, intensity, color } of base) {
      m.lightMapIntensity = intensity * (clock.power + 1.1 * shipPulse.red);
      m.color.copy(color).multiply(tint);
    }
    trip.audio?.alarm(alarm ? 1 : 0);
  });

  return null;
}
