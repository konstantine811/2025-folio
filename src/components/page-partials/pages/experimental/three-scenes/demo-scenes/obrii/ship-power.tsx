import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import {
  BoxGeometry, Color, CylinderGeometry, Group, Mesh, MeshBasicMaterial, Raycaster, Vector3,
  type MeshBasicMaterial as BasicMaterial, type Object3D,
} from "three";
import { lifeCues } from "./interface-cues";
import { lightRange } from "./deck-light";
import type { Journey } from "./journey";
import { announce, raiseAlarm, shipPulse, useShipLife } from "./ship-life";

// The breaker sits on the starboard hall wall just aft of the pilot's chair.
const BREAKER_Z = -21.8, BREAKER_Y = 1.32;

function panel() {
  const steel = new MeshBasicMaterial({ color: "#8f948f" });
  const dark = new MeshBasicMaterial({ color: "#2a2d2c" });
  const stripe = new MeshBasicMaterial({ color: "#d8b13a" });
  const lamp = new MeshBasicMaterial({ color: "#ff3020" });
  const root = new Group();
  root.name = "Щиток Ж-3";
  const box = new Mesh(new BoxGeometry(.07, .58, .44), steel);
  const door = new Mesh(new BoxGeometry(.012, .5, .36), dark);
  door.position.x = -.04;
  const hazard = new Mesh(new BoxGeometry(.004, .05, .36), stripe);
  hazard.position.set(-.047, .22, 0);
  // The breaker handle pivots at its base.
  const lever = new Group();
  lever.position.set(-.05, -.03, 0);
  const handle = new Mesh(new CylinderGeometry(.014, .014, .14, 8), stripe);
  handle.position.y = .07;
  const grip = new Mesh(new BoxGeometry(.05, .03, .06), dark);
  grip.position.y = .14;
  lever.add(handle, grip);
  const light = new Mesh(new CylinderGeometry(.018, .018, .02, 10), lamp);
  light.rotation.z = Math.PI / 2;
  light.position.set(-.05, .16, .12);
  root.add(box, door, hazard, lever, light);
  root.userData.camExcludeCollision = true;
  return { root, lever, lamp, materials: [steel, dark, stripe, lamp] };
}

/**
 * Power, alarm and PA. Scales the baked deck light, paints the alarm red,
 * keeps the breaker on the wall and schedules routine announcements.
 */
export function ShipPower({ deck, materials, trip, playing }: {
  deck: Object3D; materials: BasicMaterial[]; trip: Journey; playing: boolean;
}) {
  const breaker = useMemo(panel, []);
  const base = useMemo(() => materials.map(m => ({ m, intensity: m.lightMapIntensity || Math.PI * lightRange, color: m.color.clone() })), [materials]);
  const clock = useMemo(() => ({ power: 1, lever: 0, alarmAt: 0, nextAlarm: 160 + Math.random() * 60, played: 0, nextPa: 50 + Math.random() * 30 }), []);
  const tint = useMemo(() => new Color(), []);

  useEffect(() => {
    const ray = new Raycaster(new Vector3(0, BREAKER_Y, BREAKER_Z), new Vector3(1, 0, 0), 0, 9);
    deck.updateMatrixWorld(true);
    const hit = ray.intersectObject(deck, true)[0];
    const x = (hit?.point.x ?? 7.1) - .04;
    breaker.root.position.set(x, BREAKER_Y, BREAKER_Z);
    shipPulse.breaker = { x, y: BREAKER_Y, z: BREAKER_Z, nx: -1 };
    return () => { shipPulse.breaker = undefined; };
  }, [deck, breaker]);

  useEffect(() => () => {
    breaker.root.traverse(o => { if (o instanceof Mesh) o.geometry.dispose(); });
    breaker.materials.forEach(m => m.dispose());
    base.forEach(({ m, intensity, color }) => {
      m.lightMapIntensity = intensity;
      m.color.copy(color);
    });
  }, [breaker, base]);

  // Speak and sound what the store announces, whoever raised it.
  useEffect(() => useShipLife.subscribe((now, before) => {
    const audio = trip.audio;
    if (now.announcement && now.announcement !== before.announcement) void audio?.announce(now.announcement.line);
    if (now.alarm && !before.alarm) audio?.cue(lifeCues.powerdown, .7);
    if (!now.alarm && before.alarm) {
      audio?.cue(lifeCues.breaker, .8);
      clock.lever = 1;
    }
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
    const flicker = lights === "flicker" ? (Math.sin(t * 23) * Math.sin(t * 7.1 + 1) > .55 ? .35 : 1) : 1;
    const target = lights === "off" ? .1 : alarm ? .38 * flicker : flicker;
    clock.power += (target - clock.power) * (1 - Math.exp(-(target > clock.power ? 2.2 : 9) * dt));
    const red = alarm ? .5 + .5 * Math.sin(t * 4.2) : 0;
    shipPulse.power = clock.power;
    shipPulse.red += (red - shipPulse.red) * (1 - Math.exp(-14 * dt));
    for (const { m, intensity, color } of base) {
      m.lightMapIntensity = intensity * (clock.power + 1.1 * shipPulse.red);
      tint.setRGB(1, 1 - .84 * shipPulse.red, 1 - .88 * shipPulse.red);
      m.color.copy(color).multiply(tint);
    }
    trip.audio?.alarm(alarm ? 1 : 0);
    // The handle drops when the supply trips and is thrown back up on reset.
    clock.lever += ((alarm ? 0 : 1) - clock.lever) * (1 - Math.exp(-10 * dt));
    breaker.lever.rotation.z = -1.1 * (1 - clock.lever);
    breaker.lamp.color.set(alarm ? (Math.sin(t * 8) > 0 ? "#ff2a1a" : "#3a0806") : "#28d860");
  });

  return <primitive object={breaker.root} />;
}
