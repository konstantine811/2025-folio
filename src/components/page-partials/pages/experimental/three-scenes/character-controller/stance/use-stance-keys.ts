import { useEffect } from "react";
import { gameMenu, typing } from "../hud/use-game-menu";
import { toggleRifle, useRifle } from "../rifle/rifle-store";
import { WEAPONS } from "../rifle/weapons";
import { KNEEL, PRONE, stance } from "./stance";
import type { ParkourFlow } from "../parkour/flow";

/** C: down on a knee and up again. Z: on the ground and up again. */
export function useStanceKeys(enabled: boolean, flow?: ParkourFlow) {
  useEffect(() => () => stance.reset(), []);
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || typing(e) || gameMenu.open) return;
      if (e.code === "KeyR" && flow?.retry && !useRifle.getState().armed) flow.retryRequested = true;
      if (flow?.active) return;
      if ((e.code === "KeyC" || e.code === "KeyB") && flow?.requestSlide(e.code === "KeyB")) return;
      if (e.code === "KeyC") stance.toggle(KNEEL);
      else if (e.code === "KeyZ") {
        stance.toggle(PRONE);
        // A blade needs room to swing: it goes on the back.
        const { armed, weapon } = useRifle.getState();
        if (stance.want === PRONE && armed && WEAPONS[weapon].melee) toggleRifle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled, flow]);
}
