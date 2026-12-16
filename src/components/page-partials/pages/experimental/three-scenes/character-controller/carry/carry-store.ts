import { interactionGroups } from "@react-three/rapier";
import { Vector3 } from "three";
import { create } from "zustand";

/** What one throw left behind: the body starts here, moving like this. */
export type Drop = {
  position: [number, number, number];
  quaternion: [number, number, number, number];
  scale: number;
  velocity: [number, number, number];
  spin: [number, number, number];
  /** a new throw remounts the body */
  serial: number;
};

/**
 * Items the player can carry, for one play session (reset when it starts).
 * An item is in one of three places: where the level put it (no entry),
 * in the player's hands (`held`) or lying where it was thrown (`drops`).
 */
type Carry = {
  /** the item E would take now */
  focus: string | null;
  held: string[];
  /** a pick-up is under way: the controls belong to it */
  busy: boolean;
  drops: Record<string, Drop>;
  /** the held flashlight is switched on (scenes without their own switch state) */
  light: boolean;
};

export const useCarry = create<Carry>(() => ({ focus: null, held: [], busy: false, drops: {}, light: false }));

/** Live world position of every item not in hand (written each frame by LooseItem). */
export const itemSpots = new Map<string, Vector3>();

export function resetCarry() {
  itemSpots.clear();
  useCarry.setState({ focus: null, held: [], busy: false, drops: {}, light: false });
}

/** Within this reach (m, horizontal) of the capsule the item offers E. */
export const PICKUP_RANGE = 1.6;

/** Carried items' own collision group (3 is the weapon sensor's). */
export const LOOSE_ITEM_GROUP = 4;

/**
 * A thrown item: its own group, apart from the camera's probe (2), so window
 * panes and sills can stop the item and still let the camera through. It lands
 * on the world (group 1: the world's filter must list LOOSE_ITEM_GROUP) but
 * neither pushes the player's capsule nor catches the player's rays.
 */
export const LOOSE_ITEM_GROUPS = interactionGroups(LOOSE_ITEM_GROUP, [1]);

/** The mounted CarryController's actions, for HUD buttons (no-ops without one). */
export const carryActions = { pick: () => {}, toss: () => {} };

/** The hand-held flashlight model is named so a throw can start from the hand. */
export const HELD_FLASHLIGHT = "held-flashlight";
