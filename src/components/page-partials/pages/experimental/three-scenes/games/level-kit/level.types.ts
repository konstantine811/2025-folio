import type { LevelEnvironment } from "./level-environment";

export type LevelObjectType =
  | "box"
  | "cylinder"
  | "sphere"
  | "ramp"
  | "stairs"
  | "pointLight"
  | "glb"
  | "deformable"
  | "playerStart";

/** Deformable ground layer: snow / sand that the player and objects dig into. */
export type DeformableSurfaceKind = "snow" | "sand";

export type LevelPhysics = "static" | "dynamic" | "none";

export type Vec3 = [number, number, number];

export type LevelObject = {
  id: string;
  type: LevelObjectType;
  name?: string;
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  color?: string;
  /** shapes: Unreal-style world-aligned grid texture (default on) */
  gridTexture?: boolean;
  physics: LevelPhysics;
  /** Hidden only inside the editor viewport (Unreal "H"). */
  hidden?: boolean;
  /** deformable: what the layer is made of (scale Y = layer depth) */
  surface?: DeformableSurfaceKind;
  /** glb: served path, e.g. /3d-models/foo.glb */
  asset?: string;
  /** glb: an item the player can pick up in Play (E) instead of scenery */
  pickup?: "flashlight";
  /** stairs: number of steps */
  steps?: number;
  /** pointLight */
  intensity?: number;
  distance?: number;
  /** member of a LevelGroup (Unreal Group Actor) */
  groupId?: string;
};

/**
 * Editor-only grouping (Unreal Group Actor): members keep their own world
 * transforms; the group keeps a pivot the gizmo moves/rotates/scales them by.
 */
export type LevelGroup = {
  id: string;
  name: string;
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
};

export type LevelDocument = {
  version: 1;
  id: string;
  name: string;
  updatedAt: string;
  /** Capsule start for play mode — kept in sync with the PlayerStart object. */
  spawn: Vec3;
  objects: LevelObject[];
  /** Object groups (missing in older saves). */
  groups?: LevelGroup[];
  /** World Settings (sky, sun, fog, particles). Missing in older saves → day. */
  environment?: LevelEnvironment;
};

export type EditorTransformMode = "translate" | "rotate" | "scale";

export type EditorTransformSpace = "world" | "local";
