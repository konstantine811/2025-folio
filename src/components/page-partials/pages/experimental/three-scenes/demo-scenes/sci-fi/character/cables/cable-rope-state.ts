import { createContext, type RefObject } from "react";
import type { Vector3 } from "three";

export type RopePoint = {
  current: Vector3;
  previous: Vector3;
};

export type RopeState = {
  initialized: boolean;
  points: RopePoint[];
  previousAnchor: Vector3;
};

// Owned by the mode switcher so remounting the model preserves Verlet history.
export const CableRopeStateContext = createContext<RefObject<RopeState[] | null> | null>(null);
