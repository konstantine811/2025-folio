import { interactionGroups } from "@react-three/rapier";

/** 0 = player, 1 = world, 2 = props. Rays hit world only (group 1). */
export const starterHubCollision = {
  player: interactionGroups(0, [1, 2]),
  world: interactionGroups(1, [0, 2]),
  props: interactionGroups(2, [0, 1]),
} as const;