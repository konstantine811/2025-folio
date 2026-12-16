import { useEffect } from "react";
import type { MenuItem, MenuKey } from "../hud/game-menu";
import { gameMenu, typing } from "../hud/use-game-menu";
import { carryActions, useCarry } from "./carry-store";

/** The movement keys every play mode lists first in its game menu. */
export const MOVE_KEYS: MenuKey[] = [
  { keys: ["W", "A", "S", "D"], label: "рух" },
  { keys: ["Shift"], label: "біг" },
  { keys: ["Пробіл"], label: "стрибок" },
];

/**
 * F switches the hand flashlight while `enabled` (the player holds one).
 * Scene controls that also use F come first: they mark the event handled,
 * so the check waits a tick. A text field, an open menu or a hand busy with
 * a pick-up or a throw keep the light as it is.
 */
export function useFlashlightKey(enabled: boolean, toggle: () => void) {
  useEffect(() => {
    if (!enabled) return;
    const key = (e: KeyboardEvent) => {
      if (e.code !== "KeyF" || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || typing(e)) return;
      window.setTimeout(() => {
        if (!e.defaultPrevented && !gameMenu.open && !useCarry.getState().busy) toggle();
      });
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [enabled, toggle]);
}

/** The flashlight's line in the game menu: light it, or throw it when it can be thrown. */
export function flashlightItem({ id, light, busy, toggle, tossable = true }: {
  id: string; light: boolean; busy: boolean; toggle: () => void; tossable?: boolean;
}): MenuItem {
  const switchLight = { key: "F", label: light ? "Вимкнути" : "Увімкнути", active: light, onClick: toggle };
  return {
    id,
    name: "Ліхтарик",
    state: light ? "Світить" : "Вимкнений",
    actions: busy ? undefined : tossable ? [switchLight, { key: "G", label: "Кинути", onClick: () => carryActions.toss() }] : [switchLight],
  };
}
