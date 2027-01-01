import { useEffect, useRef, useState } from "react";

/** The key went to a text field: game keys leave it alone. */
export const typing = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null;
  return t?.tagName === "INPUT" || t?.tagName === "TEXTAREA" || t?.tagName === "SELECT" || !!t?.isContentEditable;
};

/** Whether a game menu is open now: scene key handlers (E, G, F…) stand down. */
export const gameMenu = { open: false };

/**
 * `key` opens / closes the menu, Esc closes it. Off while `enabled` is
 * false (a terminal or a cutscene owns the keyboard). One menu at a time.
 */
export function useGameMenu(enabled: boolean, key = "Tab") {
  const [open, setOpenState] = useState(false);
  const openRef = useRef(false);
  const setOpen = (next: boolean) => {
    openRef.current = next;
    gameMenu.open = next;
    setOpenState(next);
    // the menu needs the cursor: leave pointer lock (look mode) when it opens
    if (next && document.pointerLockElement) document.exitPointerLock();
  };
  const setOpenRef = useRef(setOpen);
  setOpenRef.current = setOpen;
  useEffect(() => {
    if (!enabled) {
      setOpenRef.current(false);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
      if (!openRef.current && gameMenu.open) return;
      if (e.code === key) {
        e.preventDefault();
        if (openRef.current) e.stopImmediatePropagation();
        if (e.repeat) return;
        setOpenRef.current(!openRef.current);
      } else if (openRef.current) {
        // the scene behind the menu gets no keys; Esc closes the menu only
        e.stopImmediatePropagation();
        if (e.code === "Escape") setOpenRef.current(false);
      }
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => {
      window.removeEventListener("keydown", onKey, { capture: true });
      gameMenu.open = false;
    };
  }, [enabled, key]);
  return [open, setOpen] as const;
}
