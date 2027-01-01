import { Group, MathUtils, Matrix4, type Object3D, Quaternion, Vector3 } from "three";
import type { Rig } from "./rifle-animation";
import { EQUIP, HOLSTERS, type Holster } from "./rifle-config";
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
/** The long sword is worn at the left hip. Everything else hangs on the pack. */
export const holsterOf = (weapon: Weapon): Holster => weapon === "sword" ? "belt" : "back";
/** The throat of the hilt on the belt, in arm-scaled metres from the pelvis, and the way the blade points. */
const BELT = {
  at: new Vector3(.215, .035, .03), blade: new Vector3(.13, -.6, -.79).normalize(), throat: new Vector3(0, .016, .15),
  /** On the ground it lies along the leg. */
  lying: new Vector3(.12, -.99, -.06).normalize(), edge: new Vector3(0, .79, -.6),
  /** From the throat to the tip, and how far off the ground the tip stays when the body kneels. */
  length: .84, clear: .07,
};
const along = new Vector3(), side = new Vector3(), edge = new Vector3(), beltTurn = new Quaternion(), hipTurn = new Quaternion(), basis = new Matrix4();
/** Where each kind hangs, from the rail on the right side: rifles on the rail itself, the
 * cleavers across the back of the bag. No two share a place. */
const rail = new Vector3();
const firearm = new Quaternion(0, Math.SQRT1_2, -Math.SQRT1_2, 0);
const blade = new Quaternion(Math.SQRT1_2, 0, 0, Math.SQRT1_2);
/** The pocket's slope relative to the side rail and the two weapons on it.
 * `beside` is in blade space, so drawing the pair starts at the same two slots as stowing it. */
export function backPanel(pitch: number, dual: Vector3, tilt: number, beside: Matrix4, pistol: Vector3) {
  const across = (angle: number, item: Quaternion) => new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), pitch)
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), angle))
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2)).multiply(item);
  return { dual: { at: dual, turn: across(tilt, blade) }, pistol: { at: pistol, turn: across(.12, firearm) }, beside };
}
const fieldPanel = backPanel(.12, new Vector3(-.17, .04, .17), .5,
  new Matrix4().makeTranslation(.03, .1, 0), new Vector3(-.07, .1, .15));
/** The torch stands in the left side pocket, lens up, where the pack model had a flask (scripts/arah-pack-pocket.mjs). */
const torchSpot = new Vector3(-.334, -.043, -.03);
const torchTurn = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(-.2, .98, .078).normalize());

/** The right hand takes one thing at a time: what it holds goes on the pack before it reaches for the next. */
export class HandChange {
  readonly weapon = new EquipMotion();
  readonly torch = new EquipMotion(true);
  /** The one whose clip was last on the arm. */
  moving = this.weapon;

  /** `keep`: both hands hold on to something else, the torch stays where it is. */
  advance(armed: boolean, { has, wanted, out }: { has: boolean; wanted: boolean; out: boolean }, mounted: boolean, dt: number, duration: number, keep = false, holster: Holster = "back") {
    const { weapon, torch } = this;
    // Thrown away: the hand is simply free.
    if (!has) torch.progress = 0;
    const light = keep ? torch.progress > 0 : wanted && !armed;
    // Picked up from a table: in the hand already.
    if (out && light && torch.progress < EQUIP.swap) torch.progress = 1;
    if (mounted && armed) this.pass(torch, weapon);
    else if (mounted && light) this.pass(weapon, torch);
    if (!keep) torch.advance(light && (!mounted || !weapon.progress), mounted, dt, duration);
    weapon.advance(armed && (!mounted || !torch.progress), mounted, dt, duration, holster);
    if (torch.progress) this.moving = torch;
    else if (weapon.progress) this.moving = weapon;
    return { torchOut: torch.progress > EQUIP.swap, busy: weapon.progress !== Number(armed) || (!keep && torch.progress !== Number(light)) };
  }

  /** The empty hand turns round on its way back for the other thing. */
  private pass(from: EquipMotion, to: EquipMotion) {
    if (!from.progress || from.progress > EQUIP.next || to.progress) return;
    to.progress = from.progress;
    from.progress = 0;
  }

  /** Nothing in the hand, and it may take something else. */
  get free() { return Math.max(this.torch.progress, this.weapon.progress) <= EQUIP.next; }
}

/** Progress is one line for both ways: at `EQUIP.swap` the hand is with the weapon in its place,
 * whatever moment of the two recordings that is. */
export class EquipMotion {
  progress = 0;
  clipTime = 0;
  clipWeight = 0;
  private started = false;

  /** `light`: no second hand comes to it, so the clip keeps the arm to its end. */
  constructor(private readonly light = false) {}

  get active() { return this.progress > 0 && this.progress < 1; }

  advance(armed: boolean, mounted: boolean, dt: number, duration: number, holster: Holster = "back") {
    const meet = HOLSTERS[holster][armed ? "out" : "in"], half = EQUIP.swap;
    if (!this.started || !mounted) {
      this.started = true;
      this.progress = Number(armed);
      this.clipWeight = 0;
    } else if (this.progress !== Number(armed)) {
      // Each half of the way takes as long as its part of the recording.
      const first = armed ? this.progress < half : this.progress > half;
      const step = Math.min(dt, .08) * EQUIP.rate / duration * half / (first ? meet : 1 - meet);
      this.progress = MathUtils.clamp(this.progress + (armed ? step : -step), 0, 1);
      // Keep the original upper-body fades, including the end of the disarm
      // while the regular locomotion layer takes over.
      this.clipWeight = armed
        ? MathUtils.smoothstep(this.progress, 0, .12) * (this.light ? 1 : 1 - MathUtils.smoothstep(this.progress, .6, .95))
        : MathUtils.smoothstep(1 - this.progress, 0, .15);
    }
    const way = armed ? this.progress : 1 - this.progress;
    this.clipTime = Math.min(way < half ? way / half * meet : meet + (way - half) / (1 - half) * (1 - meet), .999) * duration;
    return this.progress;
  }
}

/** +X points out of the right side of the pack, +Y up the rail. */
export class BackMount extends Group {
  /** A bulky hem can put the belt farther back on the hips. */
  readonly beltAt = BELT.at.clone();
  private readonly target = new Matrix4();
  private readonly inverse = new Matrix4();
  private readonly positionInHand = new Vector3();
  private readonly rotationInHand = new Quaternion();
  private readonly size = new Vector3();
  private readonly offset = new Vector3();
  private readonly rotationOnPack = new Quaternion();
  /** Whose belt it is. */
  private rig?: Rig;
  private pending: Group | null = null;
  private hand: Object3D | null = null;
  /** The second blade of a pair, on its way to the left hand. */
  private second: { blade: Group; hand: Object3D } | null = null;
  private readonly secondTarget = new Matrix4();
  private progress = 0;
  /** Size of guns and of swords on this pack. Zero until the first `carry`. */
  private gunScale = 0;
  private bladeScale = 0;

  constructor(private readonly panel = fieldPanel) {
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
    const world = this.getWorldScale(this.size).x;
    this.gunScale = grip.scale / world;
    this.bladeScale = grip.saw.scale / world;
    this.rig = rig;
    const home = this.place(holder, weapon);
    if (held) holder.matrix.copy(inHand);
    const parent = held ? hand : home;
    if (holder.parent !== parent) parent.add(holder);
    holder.matrixWorldNeedsUpdate = true;
    return held;
  }

  /** Returns what it hangs on. */
  private place(item: Group, weapon: Weapon): Object3D {
    const hips = this.rig?.grip.hips;
    if (hips && holsterOf(weapon) === "belt") {
      const world = this.getWorldScale(this.size).x, metre = this.gunScale * world, unit = hips.getWorldScale(this.size).x;
      const k = this.bladeScale * world / unit;
      along.lerpVectors(BELT.blade, BELT.lying, this.rig!.grip.lying).normalize().applyQuaternion(hips.getWorldQuaternion(hipTurn));
      const height = hips.localToWorld(edge.copy(this.beltAt).multiplyScalar(metre / unit)).y - this.rig!.root.getWorldPosition(side).y;
      const lowest = (BELT.clear - height) / (BELT.length * this.bladeScale * world);
      if (along.y < lowest) {
        const flat = Math.hypot(along.x, along.z) || 1, y = Math.min(.95, lowest), out = Math.sqrt(1 - y * y) / flat;
        along.set(along.x * out, y, along.z * out);
      }
      along.applyQuaternion(hipTurn.invert());
      edge.copy(BELT.edge).projectOnPlane(along).normalize();
      beltTurn.setFromRotationMatrix(basis.makeBasis(side.crossVectors(edge, along), edge, along));
      this.offset.copy(BELT.throat).applyQuaternion(beltTurn).multiplyScalar(-k).addScaledVector(this.beltAt, metre / unit);
      item.matrix.compose(this.offset, beltTurn, this.size.setScalar(k));
      return hips;
    }
    const melee = WEAPONS[weapon].melee, k = melee ? this.bladeScale : this.gunScale;
    const slot = weapon === "dual" || weapon === "pistol" ? this.panel[weapon] : null;
    const orientation = slot?.turn ?? (melee ? blade : firearm);
    this.offset.copy(sockets[weapon]).applyQuaternion(orientation).multiplyScalar(-k).add(slot?.at ?? rail);
    item.matrix.compose(this.offset, orientation, this.size.setScalar(k));
    return this;
  }

  /** A weapon that is not in use now, in its own place. `second`: the other one of a pair. */
  hang(item: Group, weapon: Weapon, second = false) {
    item.visible = this.gunScale > 0;
    const home = this.place(item, weapon);
    if (second) item.matrix.multiply(this.panel.beside);
    if (item.parent !== home) home.add(item);
    item.matrixWorldNeedsUpdate = true;
  }

  /** The torch, `size` metres to its unit. */
  hangTorch(item: Group, size: number) {
    item.visible = this.gunScale > 0;
    item.matrix.compose(torchSpot, torchTurn, this.size.setScalar(size / this.getWorldScale(this.size).x));
    if (item.parent !== this) this.add(item);
    item.matrixWorldNeedsUpdate = true;
  }

  /** Call after `carry`. The second blade lies beside the first one and leaves with it. */
  carryPair(rig: Rig, holder: Group, blade: Group) {
    const { left: { hand }, offhand } = rig.grip;
    const held = holder.parent !== this;
    this.second = this.pending ? { blade, hand } : null;
    this.secondTarget.copy(offhand);
    if (held) blade.matrix.copy(offhand);
    else blade.matrix.copy(holder.matrix).multiply(this.panel.beside);
    const parent = held ? hand : this;
    if (blade.parent !== parent) parent.add(blade);
    blade.matrixWorldNeedsUpdate = true;
  }

  /** Read the finished Mixamo pose and pack sway without writing to any bone. */
  updateTransfer() {
    const holder = this.pending, hand = this.hand, second = this.second;
    this.pending = this.hand = this.second = null;
    const home = holder?.parent;
    if (!holder || !hand || !home || (home !== this && home !== this.rig?.grip.hips)) return;
    home.updateWorldMatrix(true, false);
    this.inverse.copy(home.matrixWorld).invert();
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
    if (item.parent === this) this.offset.z += .19 * (4 * t * (1 - t));
    this.rotationOnPack.slerp(this.rotationInHand, t);
    item.matrix.compose(this.offset, this.rotationOnPack, this.size);
    item.matrixWorldNeedsUpdate = true;
  }
}
