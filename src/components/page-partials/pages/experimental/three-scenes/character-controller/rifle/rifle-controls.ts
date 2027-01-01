import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import { gameMenu, typing } from "../hud/use-game-menu";
import { useCarry } from "../carry/carry-store";
import { RIFLE } from "./rifle-config";
import { boot, pressKick } from "./boot-kick";
import { bladeMove, pressTrigger, rifleRuntime, resetRifle, setSawGuard, startReload, toggleRifle, useRifle } from "./rifle-store";
import { isBlade, WEAPONS } from "./weapons";

/** Melee weapons have no sights. */
const canAim = () => !WEAPONS[useRifle.getState().weapon].melee;

/**
 * 1 takes the rifle out or puts it away, R reloads. While armed the first left
 * click captures the pointer (mouse look), later ones fire; the right button
 * aims and zooms, held or switched on by a short click (touchpads).
 * Without pointer lock a left drag still turns the camera, so it never
 * fires. Mount inside the Canvas.
 */
export function useRifleControls(enabled: boolean, suspended = false, weaponKey?: (code: 'Digit2'|'Digit4'|'Digit6'|'Digit7') => boolean) {
  const canvas = useThree((s) => s.gl.domElement);

  // A short interruption (e.g. respawn) keeps the player's weapon and ammo.
  useEffect(() => enabled ? () => { resetRifle(); boot.reset(); } : undefined, [enabled]);
  useEffect(() => {
    if (!enabled || suspended) return;
    const doc = canvas.ownerDocument;
    const locked = () => doc.pointerLockElement === canvas;
    /** when the right button went down; the aim held on after a short click or Q */
    let aimFrom = 0;
    let aimLatched = false;
    let skipAimUp = false;

    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || typing(e) || gameMenu.open) return;
      if (e.code === "Digit2" || e.code === "Digit4" || e.code === "Digit6" || e.code === "Digit7") {
        if (!useCarry.getState().busy && weaponKey?.(e.code) && !locked()) void canvas.requestPointerLock?.()?.catch(() => {});
      } else if (e.code === "Digit1") {
        if (useCarry.getState().busy) return;
        toggleRifle();
        // a key press is a user activation: the look follows the mouse at once
        if (useRifle.getState().armed && !locked()) void canvas.requestPointerLock?.()?.catch(() => {});
        if (!useRifle.getState().armed && locked()) doc.exitPointerLock();
      } else if (e.code === "KeyV") {
        pressKick();
      } else if (isBlade(useRifle.getState().weapon) && ["KeyX","KeyR"].includes(e.code)) {
        bladeMove(e.code === "KeyX" ? "heavy" : "spin");
      } else if (e.code === "KeyR") {
        startReload();
      } else if (e.code === "KeyQ" && !canAim()) {
        setSawGuard(!useRifle.getState().blocking);
      } else if (e.code === "KeyQ" && canAim() && useRifle.getState().armed) {
        // aim on / off from the keyboard: on a touchpad one finger then fires
        aimLatched = !useRifle.getState().aiming;
        useRifle.setState({ aiming: aimLatched });
      }
    };
    // Right button: hold to aim, or a short click (a two-finger click or tap on
    // a touchpad) keeps the aim until the next one, so the left click can fire.
    const aimDown = () => {
      if (aimLatched && useRifle.getState().aiming) {
        aimLatched = false;
        skipAimUp = true;
        useRifle.setState({ aiming: false });
        return;
      }
      aimLatched = false;
      aimFrom = performance.now();
      useRifle.setState({ aiming: true });
    };
    const aimUp = () => {
      if (skipAimUp) {
        skipAimUp = false;
        return;
      }
      if (!useRifle.getState().aiming) return;
      if (performance.now() - aimFrom < RIFLE.aimTapMs) aimLatched = true;
      else useRifle.setState({ aiming: false });
    };
    // Mouse events, not pointer events: a second button pressed while the
    // first is held (aim + fire) raises no second pointerdown.
    const onDown = (e: MouseEvent) => {
      if (!useRifle.getState().armed || gameMenu.open) return;
      if (e.button === 2) {
        if (canAim()) aimDown();
        else setSawGuard(true);
      }
      if (e.button !== 0) return;
      if (locked()) pressTrigger();
      else void canvas.requestPointerLock?.()?.catch(() => {});
    };
    const onUp = (e: MouseEvent) => {
      if (e.button === 0) rifleRuntime.trigger = false;
      if (e.button === 2) {
        if (canAim()) aimUp();
        else if (useRifle.getState().blocking) setSawGuard(false);
      }
    };
    const onLock = () => {
      if (!locked()) {
        rifleRuntime.trigger = false;
        rifleRuntime.blades.request = undefined;
        if (useRifle.getState().weapon === "pistol") rifleRuntime.queued = false;
        setSawGuard(false);
      }
    };
    const onBlur = () => {
      rifleRuntime.blades.request = undefined;
      rifleRuntime.trigger = false;
      setSawGuard(false);
      aimLatched = false;
      useRifle.setState({ aiming: false });
    };

    const preventMenu = (e: MouseEvent) => {
      if (useRifle.getState().armed && !gameMenu.open) e.preventDefault();
    };
    canvas.addEventListener("contextmenu", preventMenu);
    window.addEventListener("keydown", onKey);
    canvas.addEventListener("mousedown", onDown);
    window.addEventListener("mouseup", onUp);
    doc.addEventListener("pointerlockchange", onLock);
    window.addEventListener("blur", onBlur);
    return () => {
      canvas.removeEventListener("contextmenu", preventMenu);
      window.removeEventListener("keydown", onKey);
      canvas.removeEventListener("mousedown", onDown);
      window.removeEventListener("mouseup", onUp);
      doc.removeEventListener("pointerlockchange", onLock);
      window.removeEventListener("blur", onBlur);
    };
  }, [enabled, suspended, canvas, weaponKey]);
}
