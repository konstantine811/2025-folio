import { RefObject, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { Group, Vector3 } from "three";
import { InteractableId, playerRuntime, useProcessedStore } from "../store";

type Interactable = { id: InteractableId; position: [number, number]; radius: number };

/** x/z points the player can use with E; matches the props placed in level.tsx. */
const INTERACTABLES: Interactable[] = [
  { id: "terminal", position: [0, -2.5], radius: 1.1 },
  { id: "cards", position: [-1.5, 0.8], radius: 1.5 },
  { id: "radio", position: [4.4, 1.5], radius: 1.2 },
  { id: "sector-door", position: [0, 15.6], radius: 1.3 },
  { id: "bed", position: [5.3, 13.5], radius: 1.4 },
];

/**
 * Publishes the player's ground position (playerRuntime) and the nearest interactable
 * in reach (store, only when it changes).
 */
export function InteractionProbe({ playerRef }: { playerRef: RefObject<Group | null> }) {
  const player = useMemo(() => new Vector3(), []);

  useFrame((_, delta) => {
    if (!playerRef.current) return;
    // The parent (controller modelRef) tracks the capsule; the visual group itself may be
    // offset by the first-person pitch rig.
    (playerRef.current.parent ?? playerRef.current).getWorldPosition(player);
    const moved = Math.hypot(player.x - playerRuntime.position.x, player.z - playerRuntime.position.z);
    playerRuntime.speed += ((delta > 0 ? moved / delta : 0) - playerRuntime.speed) * Math.min(1, delta * 10);
    playerRuntime.position.set(player.x, 0, player.z);

    let nearest: InteractableId | null = null;
    let best = Infinity;
    for (const item of INTERACTABLES) {
      const d = Math.hypot(player.x - item.position[0], player.z - item.position[1]);
      if (d < item.radius && d < best) { best = d; nearest = item.id; }
    }
    const store = useProcessedStore.getState();
    if (store.nearby !== nearest) store.setNearby(nearest);
  });

  return null;
}
