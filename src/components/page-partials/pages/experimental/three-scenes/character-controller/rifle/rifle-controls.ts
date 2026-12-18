import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import { gameMenu, typing } from "../hud/use-game-menu";
import { useCarry } from "../carry/carry-store";
import { rifleRuntime, resetRifle, startReload, toggleRifle, useRifle } from "./rifle-store";

/**
 * 1 takes the rifle out or puts it away, R reloads. While armed the first left
 * click captures the pointer (mouse look), later ones fire; the right button
 * aims. Without pointer lock a left drag still turns the camera, so it never
 * fires. Mount inside the Canvas.
 */
export function useRifleControls(enabled: boolean) {
  const canvas = useThree((s) => s.gl.domElement);

  useEffect(() => {
    if (!enabled) return;
    const doc = canvas.ownerDocument;
    const locked = () => doc.pointerLockElement === canvas;

    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || typing(e) || gameMenu.open) return;
      if (e.code === "Digit1") {
        if (useCarry.getState().busy) return;
        toggleRifle();
        // a key press is a user activation: the look follows the mouse at once
        if (useRifle.getState().armed && !locked()) void canvas.requestPointerLock?.()?.catch(() => {});
        if (!useRifle.getState().armed && locked()) doc.exitPointerLock();
      } else if (e.code === "KeyR") {
        startReload();
      }
    };
    // Mouse events, not pointer events: a second button pressed while the
    // first is held (aim + fire) raises no second pointerdown.
    const onDown = (e: MouseEvent) => {
      if (!useRifle.getState().armed || gameMenu.open) return;
      if (e.button === 2) useRifle.setState({ aiming: true });
      if (e.button !== 0) return;
      if (locked()) rifleRuntime.trigger = true;
      else void canvas.requestPointerLock?.()?.catch(() => {});
    };
    const onUp = (e: MouseEvent) => {
      if (e.button === 0) rifleRuntime.trigger = false;
      if (e.button === 2) useRifle.setState({ aiming: false });
    };
    const onLock = () => {
      if (!locked()) rifleRuntime.trigger = false;
    };
    const onBlur = () => {
      rifleRuntime.trigger = false;
      useRifle.setState({ aiming: false });
    };

    window.addEventListener("keydown", onKey);
    canvas.addEventListener("mousedown", onDown);
    window.addEventListener("mouseup", onUp);
    doc.addEventListener("pointerlockchange", onLock);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey);
      canvas.removeEventListener("mousedown", onDown);
      window.removeEventListener("mouseup", onUp);
      doc.removeEventListener("pointerlockchange", onLock);
      window.removeEventListener("blur", onBlur);
      resetRifle();
    };
  }, [enabled, canvas]);
}
