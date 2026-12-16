import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { MathUtils } from "three";
import { desk, holdAt, keyDepth, runAt, sequence, yaw, type ConsoleMotion } from "../pilot/console-motion";
import type { Journey } from "../tour/journey";
import { programs, sources, type Mode } from "./console-program";
import { panel, SCALE, editor, routeView } from "./console-screen";
import { keyboard } from "./console-keyboard";

const firstStroke = sequence[0].at, lastLetter = sequence[sequence.length - 2].at;

export function PortalConsole({ motion, route, trip }: {
  motion?: ConsoleMotion; route: number | "off"; trip: Journey;
}) {
  const keys = useMemo(keyboard, []);
  const screen = useMemo(() => panel(512 * SCALE, 296 * SCALE), []);
  const previous = useRef({
    typed: -1, view: "", pressed: "",
    motion: undefined as ConsoleMotion | undefined, mode: "power" as Mode, ran: false,
  });
  useEffect(() => () => {
    keys.texture.dispose();
    keys.material.dispose();
    keys.bank.geometry.dispose();
    keys.bank.dispose();
    keys.geometry.dispose();
    screen.texture.dispose();
  }, [keys, screen]);
  useFrame(() => {
    const last = previous.current;
    if (last.motion !== motion) {
      // Decide once per visit: the committed route changes while the pilot leaves.
      last.motion = motion;
      last.mode = route === "off" ? "power" : "retune";
      last.ran = false;
      last.typed = -1;
      if (motion) {
        const { code, file } = programs[last.mode];
        motion.code = code;
        motion.command = code[code.length - 1];
        motion.file = file;
      }
    }
    const typed = motion?.typed ?? 0;
    const next = sequence[typed];
    const active = motion && next && next.at - motion.time < .074 ? next : sequence[typed - 1];
    const depth = active && motion ? keyDepth(motion.time - active.at) : 0;
    const label = depth && active ? active.label : "";
    if (last.pressed && last.pressed !== label) keys.press(last.pressed, 0);
    if (label) keys.press(label, depth);
    last.pressed = label;
    if (motion && typed > last.typed && typed && last.typed >= 0) trip.audio?.keystroke(typed - 1);
    last.typed = typed;

    let view: string;
    if (motion && (!motion.opened || route === "off")) {
      const t = motion.time;
      const progress = MathUtils.clamp((t - firstStroke + .06) / (lastLetter - firstStroke + .06), 0, 1);
      const { pilot, total } = sources[last.mode];
      // Once released, the visitor's line lands in the editor just before ENTER.
      const chars = Math.round(progress * pilot) + Math.round(MathUtils.clamp((t - holdAt) / .2, 0, 1) * (total - pilot));
      const waiting = motion.held && t <= holdAt;
      const shown = t < runAt + .12 ? 0 : t < runAt + .5 ? 1 : 2;
      if (shown && !last.ran) {
        last.ran = true;
        if (last.mode === "power") trip.audio?.ignite();
      }
      // Solid while keys are moving, blinking while it waits or runs.
      const cursor = (t > firstStroke - .1 && t < lastLetter + .2) || Math.floor(t * 2.6) % 2 === 0;
      view = `${last.mode}|${chars}|${shown}|${cursor}|${waiting}`;
      if (view !== last.view) editor(screen, last.mode, chars, shown, cursor, waiting);
    } else {
      view = String(route);
      if (view !== last.view && route !== "off") routeView(screen, route);
    }
    last.view = view;
  });
  return <>
    <primitive object={keys.bank} />
    <group position={desk} rotation-y={yaw} userData={{ camExcludeCollision: true }}>
      <mesh name="Клавіатура" geometry={keys.geometry} material={keys.material} dispose={null} />
      {(motion || route !== "off") && (
        <mesh name="Термінал порталу" position={[0,1.822,.035]} rotation-y={Math.PI}>
          <planeGeometry args={[.846,.492]} />
          <meshBasicMaterial map={screen.texture} />
        </mesh>
      )}
    </group>
  </>;
}
