import { gameMenu } from "../hud/use-game-menu";
import { useFrame, useThree } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { useEffect } from "react";
import { Quaternion, Vector3 } from "three";
import type { PickupSequence } from "../character-animation/pickup-sequence";
import { usePlayerPositionStore } from "../physics-world/usePlayerPositionStore";
import { carryActions, HELD_FLASHLIGHT, itemSpots, LOOSE_ITEM_GROUPS, PICKUP_RANGE, useCarry, type Drop } from "./carry-store";

type CarryControllerProps = {
  /** the carriable items in the scene */
  items: readonly string[];
  sequence: PickupSequence;
  /** false while the scene owns the controls (a terminal, a cutscene) */
  enabled?: boolean;
  /** G on its own throws a grenade in missions with an arsenal. */
  shiftToToss?: boolean;
  /** E pressed: the pick-up starts */
  onPick?: (id: string) => void;
  /** the item is in hand and the pose is back to normal */
  onTaken?: (id: string) => void;
  /** G pressed: the item leaves the hand */
  onThrow?: (id: string) => void;
};

const typing = (e: KeyboardEvent) => {
  const target = e.target as HTMLElement | null;
  const tag = target?.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || !!target?.isContentEditable;
};

const vPos = new Vector3();
const vScale = new Vector3();
const vDir = new Vector3();
const qRot = new Quaternion();
const vReach = new Vector3();
/** a thrown item leaves at least this far short of a wall in its way (m) */
const WALL_CLEARANCE = 0.12;

/**
 * Carrying: the nearest item within reach offers E (it glows; the HUD reads
 * `focus`), E walks the character up to it and runs the lift, G throws the
 * item in hand forward. Mount inside <Physics>, next to the character.
 *
 * E and G are taken in the capture phase, ahead of the scene's own keys: while
 * an item is offered, E is the item's.
 */
export function CarryController({ items, sequence, enabled = true, shiftToToss, onPick, onTaken, onThrow }: CarryControllerProps) {
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const physics = useRapier();

  useFrame(() => {
    const player = usePlayerPositionStore.getState().position;
    const { focus, busy } = useCarry.getState();
    let next: string | null = null;
    if (player && enabled && !busy) {
      let best = PICKUP_RANGE;
      for (const id of items) {
        const spot = itemSpots.get(id);
        if (!spot || Math.abs(spot.y - player.y) > 1.8) continue;
        const d = Math.hypot(spot.x - player.x, spot.z - player.z);
        if (d < best) [best, next] = [d, id];
      }
    }
    if (next !== focus) useCarry.setState({ focus: next });
  });

  useEffect(() => {
    const pick = (id: string) => {
      const spot = itemSpots.get(id);
      const player = usePlayerPositionStore.getState().position;
      if (!spot || !player) return false;
      useCarry.setState({ busy: true, focus: null });
      onPick?.(id);
      sequence.onContact = () =>
        useCarry.setState((s) => {
          const drops = { ...s.drops };
          delete drops[id];
          return { held: [...s.held, id], drops };
        });
      sequence.onDone = () => {
        useCarry.setState({ busy: false });
        onTaken?.(id);
      };
      sequence.start(spot.clone(), player);
      return true;
    };

    const toss = (id: string) => {
      camera.getWorldDirection(vDir);
      vDir.y = 0;
      if (vDir.lengthSq() < 1e-6) vDir.set(0, 0, 1);
      vDir.normalize();
      // Leave from the hand, as it is held; else from the chest.
      const model = scene.getObjectByName(HELD_FLASHLIGHT);
      let scale = 1;
      if (model) {
        model.updateWorldMatrix(true, false);
        model.matrixWorld.decompose(vPos, qRot, vScale);
        scale = vScale.x;
      } else {
        const player = usePlayerPositionStore.getState().position;
        if (!player) return;
        vPos.set(player.x, player.y + 0.4, player.z).addScaledVector(vDir, 0.35);
        qRot.identity();
      }
      // Pressed against a wall, the hand is already through it: keep the start
      // on the player's side of anything the item would land on.
      const player = usePlayerPositionStore.getState().position;
      if (player) {
        vReach.set(vPos.x - player.x, 0, vPos.z - player.z);
        const reach = vReach.length();
        if (reach > 1e-4) {
          vReach.divideScalar(reach);
          const ray = new physics.rapier.Ray({ x: player.x, y: vPos.y, z: player.z }, { x: vReach.x, y: 0, z: vReach.z });
          const hit = physics.world.castRay(ray, reach + WALL_CLEARANCE, true, undefined, LOOSE_ITEM_GROUPS);
          if (hit) {
            const keep = Math.max(0, hit.timeOfImpact - WALL_CLEARANCE);
            vPos.set(player.x + vReach.x * keep, vPos.y, player.z + vReach.z * keep);
          }
        }
      }
      const drop: Drop = {
        position: [vPos.x, vPos.y, vPos.z],
        quaternion: [qRot.x, qRot.y, qRot.z, qRot.w],
        scale,
        velocity: [vDir.x * 1.6, 1.3, vDir.z * 1.6],
        // tumbles end over end, with a little twist
        spin: [vDir.z * 7, (Math.random() - 0.5) * 4, -vDir.x * 7],
        serial: performance.now(),
      };
      onThrow?.(id);
      useCarry.setState((s) => ({ held: s.held.filter((h) => h !== id), drops: { ...s.drops, [id]: drop } }));
    };

    const pickFocus = () => {
      const { focus, busy } = useCarry.getState();
      return enabled && !busy && !!focus && items.includes(focus) && pick(focus);
    };
    const tossHeld = () => {
      const { held, busy } = useCarry.getState();
      const id = [...held].reverse().find((h) => items.includes(h));
      if (!enabled || busy || !id) return false;
      toss(id);
      return true;
    };
    carryActions.pick = () => void pickFocus();
    carryActions.toss = () => void tossHeld();

    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || typing(e)) return;
      if (gameMenu.open) return;
      const used = e.code === "KeyE" ? pickFocus() : e.code === "KeyG" && (!shiftToToss || e.shiftKey) ? tossHeld() : false;
      if (used) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => {
      window.removeEventListener("keydown", onKey, { capture: true });
      carryActions.pick = carryActions.toss = () => {};
    };
  }, [items, sequence, enabled, shiftToToss, onPick, onTaken, onThrow, camera, scene, physics]);

  return null;
}
