import { useEffect, type RefObject } from "react";

/** Less than this between the layout and the visible viewport is browser chrome, not a keyboard. */
const KEYBOARD = 120;

/**
 * Phones lay the on-screen keyboard over the page without shrinking it, so a
 * terminal or chat in the middle or at the bottom ends up behind the keys.
 * Track the part of the deck still visible (visualViewport) as
 * --ob-visible-top / --ob-visible-height, local to the deck, and mark the deck
 * data-keyboard while the keyboard is up: the CSS moves the field into that
 * strip and stands the rest of the HUD down.
 */
export function useKeyboardInset(deck: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    let frame = 0;
    let marked: HTMLElement | null = null;
    const update = () => {
      frame = 0;
      const el = deck.current;
      if (!el) return;
      const typing = document.activeElement instanceof HTMLInputElement && el.contains(document.activeElement);
      const covered = window.innerHeight - view.height;
      const open = typing && covered > KEYBOARD;
      el.toggleAttribute("data-keyboard", open);
      marked = el;
      if (!open) return;
      // The visible strip in the deck's own coordinates (the page may have scrolled it up).
      const rect = el.getBoundingClientRect();
      const top = Math.max(0, view.offsetTop - rect.top);
      const bottom = Math.min(rect.height, view.offsetTop + view.height - rect.top);
      el.style.setProperty("--ob-visible-top", `${top}px`);
      el.style.setProperty("--ob-visible-height", `${Math.max(120, bottom - top)}px`);
    };
    const schedule = () => { frame ||= requestAnimationFrame(update); };
    view.addEventListener("resize", schedule);
    view.addEventListener("scroll", schedule);
    // The keyboard comes and goes with focus; the resize can arrive before or after it.
    document.addEventListener("focusin", schedule);
    document.addEventListener("focusout", schedule);
    return () => {
      cancelAnimationFrame(frame);
      view.removeEventListener("resize", schedule);
      view.removeEventListener("scroll", schedule);
      document.removeEventListener("focusin", schedule);
      document.removeEventListener("focusout", schedule);
      marked?.removeAttribute("data-keyboard");
    };
  }, [deck]);
}
