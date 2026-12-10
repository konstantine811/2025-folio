export type LevelObjectType =
  | "box"
  | "cylinder"
  | "sphere"
  | "ramp"
  | "stairs"
  | "pointLight"
  | "glb"
  | "playerStart";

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
  physics: LevelPhysics;
  /** Hidden only inside the editor viewport (Unreal "H"). */
  hidden?: boolean;
  /** glb: served path, e.g. /3d-models/foo.glb */
  asset?: string;
  /** stairs: number of steps */
  steps?: number;
  /** pointLight */
  intensity?: number;
  distance?: number;
};

export type LevelDocument = {
  version: 1;
  id: string;
  name: string;
  updatedAt: string;
  /** Capsule start for play mode — kept in sync with the PlayerStart object. */
  spawn: Vec3;
  objects: LevelObject[];
};

export type EditorTransformMode = "translate" | "rotate" | "scale";

export type EditorTransformSpace = "world" | "local";
