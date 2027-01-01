import { Vector3 } from "three";

const dir = "/3d-models/animations-pack/rifle";
const url = (file: string) => encodeURI(`${dir}/${file}`);

/** Mixamo rifle clips (FBX, without skin). Any Mixamo-named rig. */
export const RIFLE_CLIPS = {
  /** low ready, standing */
  idle: url("Rifle Idle.fbx"),
  /** low ready at a walking pace (a slow body, e.g. the Obrii pilot unsprinted) */
  walk: url("Walk With Rifle.fbx"),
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
  /** upper body only: the right hand takes the weapon from behind the shoulder (1.67 s, the hand is there at half time) */
  draw: encodeURI("/3d-models/animations-pack/Equip/Unarmed Equip Over Shoulder.fbx"),
  /** upper body only: the same reach played to put the weapon away */
  holster: encodeURI("/3d-models/animations-pack/Equip/Pro Melee Axe Pack/standing disarm over shoulder.fbx"),
  /** upper body only: the right hand crosses to the hilt at the left hip and draws */
  beltDraw: encodeURI("/3d-models/animations-pack/Weapon/Withdrawing Sword.fbx"),
  /** upper body only: the blade goes back into its place at the left hip */
  beltStow: encodeURI("/3d-models/animations-pack/Weapon/Sheathing Sword.fbx"),
} as const;

/** Where a weapon is worn, and the part of each clip at which the hand is there with it. */
export const HOLSTERS = {
  back: { draw: "draw", stow: "holster", out: .5, in: .5 },
  belt: { draw: "beltDraw", stow: "beltStow", out: 19 / 45, in: 35 / 50 },
} as const;
export type Holster = keyof typeof HOLSTERS;

/** Taking the weapon off the back and putting it away. */
export const EQUIP = {
  /** playback rate of the Mixamo clips: about 1.3 s for the whole move */
  rate: 1.25,
  /** progress at which the hand is with the weapon in its place, and it goes from one to the other */
  swap: 0.5,
  /** Blend only the weapon over the middle sixth of the reach. */
  blend: 1 / 12,
  /** On the way back, where the hand may turn round for another weapon. */
  next: 0.3,
  /** Seconds in which the arm goes over from the belt to the shoulder, or back. */
  cross: 0.2,
};

export type RifleClipName = keyof typeof RIFLE_CLIPS;

export const RIFLE_MODEL = "/3d-models/props/rifle.glb";

/**
 * Points on rifle.glb in its own space (m). The muzzle looks along +Z, the
 * stock along −Z, Y is up. Measured on a metric side render of the model.
 */
export const RIFLE_POINTS = {
  /** right palm on the pistol grip */
  grip: new Vector3(0.0015, 0.123, -0.145),
  /** Midpoint of the wooden fore-end. Leave elbow room with the stock seated. */
  handguard: new Vector3(0.0015, 0.203, 0.163),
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
  boltRelease: 0.69, underGuard: 0.77, brace: 0.82,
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
  /** how many times aiming magnifies the view; the look slows as much */
  aimZoom: 1.5,
  /** how fast the zoom follows the aim (1/s): about 0.2 s in, like raising the sights */
  aimZoomRate: 14,
  /** A right click shorter than this (ms) keeps the aim on until the next one.
   *  A touchpad cannot hold the right button and click the left one, and a
   *  two-finger press on one is often slower than a mouse click. */
  aimTapMs: 400,
  /** Distance down the view ray when the crosshair is over empty space. */
  aimRange: 100,
};
