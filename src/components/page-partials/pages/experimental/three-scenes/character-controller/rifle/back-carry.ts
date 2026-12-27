import { Group, MathUtils, Matrix4, type Object3D, Quaternion, Vector3 } from "three";
import type { Rig } from "./rifle-animation";
import { EQUIP } from "./rifle-config";
import { WEAPONS, isBlade, type Weapon } from "./weapons";

export const BACK_MOUNT = "BackMount";

// Contact on the inner face of each model, in weapon metres. The receiver
// rests against the two saddles, not the centre of a box including the magazine.
const sockets = {
  ak: new Vector3(.019, .207, -.018),
  machineGun: new Vector3(.081, .203, -.018),
  flamethrower: new Vector3(.072, .198, -.055),
  pistol: new Vector3(.023, .175, -.084),
  sword: new Vector3(0,.016,.36),
  dual: new Vector3(0,.016,.24),
  saw: new Vector3(-.045, .022, .41),
};
const firearm = new Quaternion(0, Math.SQRT1_2, -Math.SQRT1_2, 0);
const blade = new Quaternion(Math.SQRT1_2, 0, 0, Math.SQRT1_2);
/** Where the second blade of a pair lies next to the first, in weapon metres. */
const BESIDE = new Matrix4().makeTranslation(-.31, 0, 0);

/** The same point in the two Mixamo clips, played in opposite directions. */
export class EquipMotion {
  progress = 0;
  clipTime = 0;
  clipWeight = 0;
  private started = false;

  get active() { return this.progress > 0 && this.progress < 1; }

  advance(armed: boolean, mounted: boolean, dt: number, duration: number) {
    if (!this.started || !mounted) {
      this.started = true;
      this.progress = Number(armed);
      this.clipWeight = 0;
    } else if (this.progress !== Number(armed)) {
      const step = Math.min(dt, .08) * EQUIP.rate / duration;
      this.progress = MathUtils.clamp(this.progress + (armed ? step : -step), 0, 1);
      // Keep the original upper-body fades, including the end of the disarm
      // while the regular locomotion layer takes over.
      this.clipWeight = armed
        ? MathUtils.smoothstep(this.progress, 0, .12) * (1 - MathUtils.smoothstep(this.progress, .6, .95))
        : MathUtils.smoothstep(1 - this.progress, 0, .15);
    }
    this.clipTime = Math.min(armed ? this.progress : 1 - this.progress, .999) * duration;
    return this.progress;
  }
}

/** +X points out of the right side of the pack, +Y up the rail. */
export class BackMount extends Group {
  private readonly target = new Matrix4();
  private readonly inverse = new Matrix4();
  private readonly positionInHand = new Vector3();
  private readonly rotationInHand = new Quaternion();
  private readonly size = new Vector3();
  private readonly offset = new Vector3();
  private readonly rotationOnPack = new Quaternion();
  private pending: Group | null = null;
  private hand: Object3D | null = null;
  /** The second blade of a pair, on its way to the left hand. */
  private second: { blade: Group; hand: Object3D } | null = null;
  private readonly secondTarget = new Matrix4();
  private progress = 0;

  constructor() {
    super();
    this.name = BACK_MOUNT;
    this.position.set(.17, -.27, .125);
    this.rotation.x = -.08;
  }

  carry(rig: Rig, holder: Group, weapon: Weapon, progress: number) {
    const grip = rig.grip;
    const hand = grip.right.hand;
    const saw = WEAPONS[weapon].melee;
    const inHand = isBlade(weapon) ? grip.blade.holder : saw ? grip.saw.holder : grip.holder;
    const held = progress >= EQUIP.swap + EQUIP.blend;
    this.progress = progress;
    this.pending = !held && progress > EQUIP.swap - EQUIP.blend ? holder : null;
    this.hand = this.pending ? hand : null;
    if (this.pending) this.target.copy(inHand);
    if (!held) {
      const k = (saw ? grip.saw.scale : grip.scale) / this.getWorldScale(this.size).x;
      const orientation = saw ? blade : firearm;
      this.offset.copy(sockets[weapon]).applyQuaternion(orientation).multiplyScalar(-k);
      this.rotationOnPack.copy(orientation);
      holder.matrix.compose(this.offset, orientation, this.size.setScalar(k));
    } else holder.matrix.copy(inHand);
    const parent = held ? hand : this;
    if (holder.parent !== parent) parent.add(holder);
    holder.matrixWorldNeedsUpdate = true;
    return held;
  }

  /** Call after `carry`. The second blade lies beside the first one and leaves with it. */
  carryPair(rig: Rig, holder: Group, blade: Group) {
    const { left: { hand }, offhand } = rig.grip;
    const held = holder.parent !== this;
    this.second = this.pending ? { blade, hand } : null;
    this.secondTarget.copy(offhand);
    if (held) blade.matrix.copy(offhand);
    else blade.matrix.copy(holder.matrix).multiply(BESIDE);
    const parent = held ? hand : this;
    if (blade.parent !== parent) parent.add(blade);
    blade.matrixWorldNeedsUpdate = true;
  }

  /** Read the finished Mixamo pose and pack sway without writing to any bone. */
  updateTransfer() {
    const holder = this.pending, hand = this.hand, second = this.second;
    this.pending = this.hand = this.second = null;
    if (!holder || !hand || holder.parent !== this) return;
    this.updateWorldMatrix(true, false);
    this.inverse.copy(this.matrixWorld).invert();
    if (second) this.pass(second.blade, second.hand, this.secondTarget);
    this.pass(holder, hand, this.target);
  }

  /** Part of the way from the back, where the matrix has it now, to the grip in the hand. */
  private pass(item: Group, hand: Object3D, inHand: Matrix4) {
    hand.updateWorldMatrix(true, false);
    item.matrix.decompose(this.offset, this.rotationOnPack, this.size);
    inHand.premultiply(hand.matrixWorld).premultiply(this.inverse);
    inHand.decompose(this.positionInHand, this.rotationInHand, this.size);
    const t = MathUtils.smoothstep(this.progress, EQUIP.swap - EQUIP.blend, EQUIP.swap + EQUIP.blend);
    this.offset.lerp(this.positionInHand, t);
    // Clear the outer pockets as the muzzle sweeps across the back.
    this.offset.z += .19 * (4 * t * (1 - t));
    this.rotationOnPack.slerp(this.rotationInHand, t);
    item.matrix.compose(this.offset, this.rotationOnPack, this.size);
    item.matrixWorldNeedsUpdate = true;
  }
}
