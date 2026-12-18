import { Vector3 } from "three";

const dir = "/3d-models/animations-pack/rifle";
const url = (file: string) => encodeURI(`${dir}/${file}`);

/** Mixamo rifle clips (FBX, without skin). Any Mixamo-named rig. */
export const RIFLE_CLIPS = {
  /** low ready, standing */
  idle: url("Rifle Idle.fbx"),
  run: url("Rifle Run.fbx"),
  sprint: url("Pro Rifle Pack/sprint forward.fbx"),
  /** rifle at the shoulder: the base of the fire and reload clips */
  aimIdle: url("Rifle Aiming Idle.fbx"),
  aimWalk: url("Pro Rifle Pack/walk forward.fbx"),
  /** the other seven directions of the aimed walk (same 1 s cycle, same stride) */
  aimWalkFwdLeft: url("Pro Rifle Pack/walk forward left.fbx"),
  aimWalkLeft: url("Pro Rifle Pack/walk left.fbx"),
  aimWalkBackLeft: url("Pro Rifle Pack/walk backward left.fbx"),
  aimWalkBack: url("Pro Rifle Pack/walk backward.fbx"),
  aimWalkBackRight: url("Pro Rifle Pack/walk backward right.fbx"),
  aimWalkRight: url("Pro Rifle Pack/walk right.fbx"),
  aimWalkFwdRight: url("Pro Rifle Pack/walk forward right.fbx"),
  air: url("Pro Rifle Pack/jump loop.fbx"),
  /** upper body only: one shot (0.27 s) */
  fire: url("Firing Rifle.fbx"),
  /** upper body only */
  reload: url("Reloading.fbx"),
} as const;

export type RifleClipName = keyof typeof RIFLE_CLIPS;

export const RIFLE_MODEL = "/3d-models/props/rifle.glb";

/**
 * Points on rifle.glb in its own space (m). The muzzle looks along +Z, the
 * stock along −Z, Y is up. Measured on a metric side render of the model.
 */
export const RIFLE_POINTS = {
  /** right palm on the pistol grip */
  grip: new Vector3(0.0015, 0.123, -0.145),
  /** center of the lower handguard, between thumb and fingers */
  handguard: new Vector3(0.0015, 0.202, 0.151),
  /** Palm centre on the curved magazine, also its pivot when detached. */
  magazine: new Vector3(0.0015, 0.093, 0.031),
  ejection: new Vector3(-0.026, 0.211, -0.034),
  muzzle: new Vector3(0.0015, 0.2125, 0.465),
  /** point on the barrel axis at the butt of the stock */
  stock: new Vector3(0.0015, 0.2125, -0.42),
};

/** Normalized time in the reload clip. Shared by the pose, prop, sound and physics. */
export const RELOAD = {
  unlock: 0.15, drop: 0.23, pocket: 0.345, lift: 0.408, align: 0.489, lock: 0.54, bolt: 0.63,
};

export const RIFLE = {
  /** Shoulder-to-wrist bone lengths for the 0.89 m rifle, independent of animation. */
  referenceArmLength: 0.465,
  magazine: 30,
  /** rounds per second */
  fireRate: 8,
  reloadSeconds: 2.6,
  /** move speed while aiming (m/s): the aimed walk clip's own pace */
  aimMoveSpeed: 2.9,
  /** camera over the right shoulder while armed (m) */
  shoulderOffset: 0.6,
  /** Distance down the view ray when the crosshair is over empty space. */
  aimRange: 100,
};
