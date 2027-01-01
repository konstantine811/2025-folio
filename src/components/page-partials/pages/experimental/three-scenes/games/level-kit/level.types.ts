import type { Blade, RobotWeapon, SwordLook } from "../../character-controller/rifle/weapons";
import type { EnemyKind } from "./enemies/enemy-kinds";
import type { DummySettings } from "./enemies/dummy-settings";
import type { PoseLibrary } from "../../character-controller/character-animation/pose-corrections";
import type { RockSettings } from "./landscape/rocks";
import type { DesertSettings } from "./landscape/desert";
import type { Relief } from "./landscape/reliefs";
import type { LevelEnvironment } from "./level-environment";
import type { GreenhousePart } from "./greenhouse/layout";
import type { Landmark } from "./greenhouse/landmarks";

export type LevelObjectType =
  | "box"
  | "cylinder"
  | "sphere"
  | "ramp"
  | "stairs"
  | "pointLight"
  | "glb"
  | "desert"
  | "glacier"
  | "beacon"
  | "rocks"
  | "deformable"
  | "foundry"
  | "banner"
  | "weaponRack"
  | "landmark"
  | "enemy"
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
  /** shapes: a real surface over the plain colour, kept in world space across separate blocks */
  finish?: "rust";
  physics: LevelPhysics;
  /** Static box: rounds chip concrete off it in Play. Missing: upright blocks do, slabs do not. */
  breakable?: boolean;
  /** Settings of a training dummy (`enemyKind: "dummy"`). Missing fields use the defaults. */
  dummy?: Partial<DummySettings>;
  /** Hidden only inside the editor viewport (Unreal "H"). */
  hidden?: boolean;
  /** Cannot be selected in the editor until it is unlocked in the Outliner. */
  locked?: boolean;
  /** Desert uses scale for width, dune height and depth in metres. */
  desert?: DesertSettings;
  rock?: RockSettings;
  /** glacier: which snow landscape. Missing: the ice gorge of older saves. */
  relief?: Relief;
  /** deformable: what the layer is made of (scale Y = layer depth) */
  surface?: DeformableSurfaceKind;
  /** glb: served path, e.g. /3d-models/foo.glb */
  asset?: string;
  /** glb: an item the player can pick up in Play (E) instead of scenery */
  pickup?: "flashlight";
  /** Default is claws for robots, a holstered AK for the player. */
  weapon?: RobotWeapon;
  /** Optional sword drawn over the primary weapon at PlayerStart. */
  blade?: Blade;
  /** Which long sword, for `blade: "sword"`. */
  swordLook?: SwordLook;
  /** Missing in older saves and on the default rifle guard. */
  enemyKind?: EnemyKind;
  /** Foundry controls. Spawned units belong to Play only. */
  waveSeconds?: number;
  robotLimit?: number;
  banners?: boolean;
  /** stairs: number of steps */
  steps?: number;
  /** pointLight */
  intensity?: number;
  distance?: number;
  /** pointLight: diameter of the visible glow in metres. Missing: the lamp itself is not drawn. */
  halo?: number;
  /** Text found at a survey beacon. */
  note?: string;
  /** member of a LevelGroup (Unreal Group Actor) */
  groupId?: string;
  /** The greenhouse's editable fixtures, including links to the pump sequence. */
  greenhouse?: GreenhousePart;
  /** Procedural scenery, movable independently of the track. */
  landmark?: Landmark;
  /** spruce, cliff, lamp: which of the shapes, 0 by default */
  variant?: number;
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

export const heroes = {
  hub: "Мандрівник (хаб)",
  obrii: "Пілот «Обрію»",
  arah: "Пілот ARAH",
  ronin: "Ронін-07",
  viter: "Вітер",
} as const;
export type LevelHero = keyof typeof heroes;
export function isHero(value: unknown): value is LevelHero {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(heroes, value);
}
export const heroRig = (hero: LevelHero) => hero === "hub" ? "hub" : "obrii";

export type LevelDocument = {
  /** All heroes except Hub share the pilot's Mixamo animation library. */
  hero?: LevelHero;
  /** The architecture and sky can be reused without the scripted mission. */
  scenery?: "arah" | "greenhouse";
  /** The painted dunes, rock palette and sky belong to the world, even after copying it. */
  desertStyle?: "twin-suns";
  /** Latest greenhouse template revision applied to this copy. */
  greenhouseRevision?: number;
  /** The same for the parkour yard. */
  parkourRevision?: number;
  version: 1;
  id: string;
  name: string;
  updatedAt: string;
  /** Capsule start for play mode — kept in sync with the PlayerStart object. */
  spawn: Vec3;
  objects: LevelObject[];
  /** Starting HP for every Enemy in this level. Older levels use the player's default. */
  enemyHealth?: number;
  /** Object groups (missing in older saves). */
  groups?: LevelGroup[];
  /** World Settings (sky, sun, fog, particles). Missing in older saves → day. */
  environment?: LevelEnvironment;
  /** Non-destructive animation adjustments, per character and clip. */
  poses?: PoseLibrary;
};

export type EditorTransformMode = "translate" | "rotate" | "scale";

export type EditorTransformSpace = "world" | "local";
