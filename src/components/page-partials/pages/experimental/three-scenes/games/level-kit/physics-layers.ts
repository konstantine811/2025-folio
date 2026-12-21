import type { LOOSE_ITEM_GROUP } from "../../character-controller/carry/carry-store";
import { TARGET_GROUP } from "../../character-controller/rifle/rifle-targets";

/**
 * Rapier collision groups in Play. A body is a member of some groups and
 * collides with, or is seen by queries from, the groups in its filter.
 * Pick a free group here before giving a new body or query its own.
 *
 * | group | members |
 * |---|---|
 * | 0 | player capsule; membership of player and enemy queries |
 * | 1 | level scenery: shapes, models, Desert, surface slabs |
 * | 2 | enemy hit capsules and ragdoll limbs |
 * | 3 | melee weapon sensor (character-attachment/weapon-sensor) |
 * | 4 | loose items the player carries and throws (carry-store) |
 * | 5 | rifle targets: living enemy capsules (rifle-targets) |
 * | 6 | ragdoll pusher under the player's soles |
 */
export const LAYER = {
  player: 0,
  scenery: 1,
  enemy: 2,
  looseItem: 4 satisfies typeof LOOSE_ITEM_GROUP,
  target: TARGET_GROUP,
  pusher: 6,
} as const;

/** Same packing as `interactionGroups` from @react-three/rapier, without
 * importing React into the Node tests that build ragdolls. */
export function groups(members: number | readonly number[], filter: readonly number[]) {
  const mask = (list: number | readonly number[]) => [list].flat().reduce((bits, layer) => bits | (1 << layer), 0);
  return (mask(members) << 16) + mask(filter);
}

/** Level geometry. Also lets dynamic props rest on it and carried items land on it. */
export const SCENERY_GROUPS = groups(LAYER.scenery, [LAYER.player, LAYER.scenery, LAYER.enemy, LAYER.looseItem]);
/** Rays and sweeps that should only meet scenery: ground, sight lines, footsteps. */
export const SCENERY_QUERY = groups(LAYER.player, [LAYER.scenery]);
/** A living enemy's capsule: blocks the player and takes rifle rounds. */
export const ENEMY_BODY = groups([LAYER.enemy, LAYER.target], [LAYER.player]);
/** An enemy's shot or strike: the player, scenery and other living enemies. */
export const ENEMY_SHOT = groups([LAYER.player, LAYER.scenery], [LAYER.player, LAYER.scenery, LAYER.target]);
/** Ragdoll limbs rest on scenery, stack on each other and yield to the pusher. */
export const RAGDOLL_GROUPS = groups(LAYER.enemy, [LAYER.scenery, LAYER.enemy, LAYER.pusher]);
/** A dropped rifle only meets scenery. */
export const DROPPED_PROP_GROUPS = groups(LAYER.enemy, [LAYER.scenery]);
/** The pusher under the player's soles only moves ragdoll limbs. */
export const PUSHER_GROUPS = groups(LAYER.pusher, [LAYER.enemy]);
