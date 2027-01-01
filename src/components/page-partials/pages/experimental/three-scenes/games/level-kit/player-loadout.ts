import { create } from "zustand";
import { equipWeapon, rifleRuntime, switchWeapon, toggleRifle, useRifle } from "../../character-controller/rifle/rifle-store";
import { isBlade, WEAPONS, loaded, type Blade, type Loadout, type SwordLook, type Weapon } from "../../character-controller/rifle/weapons";
import { useTorch } from "../../character-controller/carry/torch";
import { useVitals } from "./enemies/level-combat";
import { usePlaySession } from "./play-session";
import type { RackSlot } from "./weapon-rack";

export const GRENADE_LIMIT = 4;
type Inventory = {
  enabled: boolean;
  near: boolean;
  rack: [Loadout,Loadout];
  /** The other holster. Null until the pilot takes the pistol. */
  spare: Loadout | null;
  sheathed: Loadout | null;
  grenades: number;
  throwing: boolean;
  /** What the weapon stand beside the player offers on E. */
  offer: { rack: string; slot: RackSlot } | null;
};
export const useLoadout = create<Inventory>(() => ({
  enabled: false, near: false, rack: [loaded("machineGun"),loaded("flamethrower")], spare: null, sheathed: null, grenades: 0, throwing: false, offer: null,
}));

export function resetLoadout(start: Weapon = "ak", enabled = false) {
  useLoadout.setState({ ...useLoadout.getInitialState(), enabled,
    rack: [loaded(start === "machineGun" ? "ak" : "machineGun"),loaded("flamethrower")] });
}

function canUseGear() {
  const session = usePlaySession.getState();
  const {enabled,throwing} = useLoadout.getState();
  return session.playStatus === "ready" && !session.playMenu && useVitals.getState().hp > 0
    && enabled && !throwing;
}

/** Both a rack swap and E on a robot drop exchange the long gun. */
export function replacePrimary(next: Loadout) {
  const { spare,sheathed } = useLoadout.getState();
  const previous = equipWeapon(next);
  const old = sheathed ?? previous;
  if (sheathed) useLoadout.setState({sheathed:null});
  if (old.weapon === "pistol" && spare) {
    useLoadout.setState({ spare:old });
    return spare;
  }
  return old;
}

/** Take a sword. The gun waits with its rounds. */
export function drawBlade(blade: Blade) {
  const old = equipWeapon(loaded(blade));
  if (!isBlade(old.weapon)) useLoadout.setState({ sheathed: old });
}
/** Back to the gun that was in use before the sword. */
function drawGun() {
  const { sheathed } = useLoadout.getState(), current = useRifle.getState();
  equipWeapon(sheathed ?? (isBlade(current.weapon) ? loaded("ak") : { weapon: current.weapon, ammo: current.ammo }));
  useLoadout.setState({ sheathed: null });
}
/** The other gun, whatever is in use now. */
function drawSpare() {
  const { spare, sheathed } = useLoadout.getState();
  const prior = equipWeapon(spare ?? loaded("pistol"));
  useLoadout.setState({ spare: sheathed ?? prior, sheathed: null });
}

export type WheelSlot = "none" | "gun" | "side" | "sword" | "dual" | "torch";
type Guns = { gun: Loadout; side: Loadout | null; first: "gun" | "side" };
/** Both guns in places of their own: a pistol is always the second one. `first`: the one in use or used last. */
export function gunSlots({ weapon, ammo }: Loadout, { sheathed, spare }: Pick<Inventory, "sheathed" | "spare">): Guns {
  const now = sheathed ?? { weapon, ammo };
  return spare && now.weapon === "pistol" ? { gun: spare, side: now, first: "side" } : { gun: now, side: spare, first: "gun" };
}

/** The torch lights up on the way to the hand and goes dark on the way back. */
export function holdTorch(wanted: boolean) {
  useTorch.setState({ wanted });
  usePlaySession.setState({ flashlightOn: wanted });
}
/** F: take the torch, and once it is in the hand switch it on and off. */
export function torchKey() {
  if (useTorch.getState().wanted) usePlaySession.getState().toggleFlashlight();
  else chooseWeapon("torch");
}

/** A choice on the weapon wheel. Nothing changes hands except by way of the pack. */
export function chooseWeapon(slot: WheelSlot) {
  const session = usePlaySession.getState(), current = useRifle.getState(), loadout = useLoadout.getState();
  if (session.playStatus !== "ready" || session.playMenu || loadout.throwing || useVitals.getState().hp <= 0) return false;
  const torch = slot === "torch";
  if (torch && !useTorch.getState().has) return false;
  if (torch || slot === "none") {
    if (current.armed) toggleRifle();
    rifleRuntime.change = undefined;
    holdTorch(torch);
    return true;
  }
  if (slot === "sword" || slot === "dual") {
    if (current.weapon !== slot) switchWeapon(() => drawBlade(slot));
    else if (!current.armed) toggleRifle();
    return true;
  }
  const guns = gunSlots(current, loadout);
  if (!guns[slot]) return false;
  if (guns.first !== slot) switchWeapon(drawSpare);
  else if (isBlade(current.weapon)) switchWeapon(drawGun);
  else if (!current.armed) toggleRifle();
  return true;
}

/** What hangs on the pack besides the weapon in use. The swords are always there. */
export function packed(current: Weapon, { sheathed, spare }: Pick<Inventory, "sheathed" | "spare">): Weapon[] {
  return [sheathed?.weapon, spare?.weapon, "sword", "dual"].filter((w): w is Weapon => !!w && w !== current);
}

/** Swords occupy their own slot. Switching styles preserves both guns. */
export function selectBlade(code:"Digit6" | "Digit7") {
  const session = usePlaySession.getState();
  const {throwing} = useLoadout.getState();
  const current = useRifle.getState();
  if (session.playStatus !== "ready" || session.playMenu || throwing || useVitals.getState().hp<=0
      || (isBlade(current.weapon) && current.firing)) return false;
  const next = code==="Digit6" ? "sword" : "dual";
  if (current.weapon===next && current.armed) switchWeapon(drawGun);
  else switchWeapon(()=>drawBlade(next));
  return true;
}

export type WeaponKey = "Digit2" | "Digit4" | "Digit6" | "Digit7";
/** The number keys, the same everywhere: 2 the main gun, 4 the pistol, 6 the long sword, 7 the pair.
 * At the armoury 2 and 4 take from the rack instead (see Armory). */
export function weaponKey(code: WeaponKey) {
  if (code === "Digit6" || code === "Digit7") return selectBlade(code);
  if (useLoadout.getState().near) return false;
  const slot = code === "Digit2" ? "gun" : "side", current = useRifle.getState();
  const there = gunSlots(current, useLoadout.getState())[slot];
  // The same key again puts it away.
  return chooseWeapon(current.armed && there?.weapon === current.weapon ? "none" : slot);
}

/** From a stand that never runs out. A gun goes to the holster and arrives loaded;
 * a sword is drawn over it. */
export function takeWeapon(weapon: Weapon, look?: SwordLook) {
  const session = usePlaySession.getState();
  const current = useRifle.getState();
  if (session.playStatus !== "ready" || session.playMenu || useVitals.getState().hp <= 0
      || useLoadout.getState().throwing || (isBlade(current.weapon) && current.firing)) return false;
  if (weapon === "sword" && look) useRifle.setState({ look });
  if (!isBlade(weapon)) replacePrimary(loaded(weapon));
  else if (current.weapon !== weapon || !current.armed) drawBlade(weapon);
  return true;
}

export type GearAction = "Digit6" | "Digit7" | "Digit2" | "Digit3" | "Digit4" | "Digit5" | "KeyG";
export function selectGear(action: GearAction) {
  if (action==="Digit6" || action==="Digit7") return selectBlade(action);
  if (!canUseGear()) return false;
  const current=useRifle.getState();
  if (isBlade(current.weapon) && current.firing) return false;
  const { rack,near,spare,grenades } = useLoadout.getState();
  if (action === "KeyG") {
    const { equipping,reloading,blocking,weapon,firing } = useRifle.getState();
    if (!grenades || equipping || reloading || blocking || (WEAPONS[weapon].melee && firing)) return false;
    rifleRuntime.trigger = rifleRuntime.queued = false;
    useRifle.setState({aiming:false});
    useLoadout.setState({ throwing:true, grenades:grenades-1 });
  } else if (action === "Digit4") {
    if (!near && !spare) return false;
    switchWeapon(drawSpare);
  } else if (!near) return false;
  else if (action === "Digit5") {
    if (grenades>=GRENADE_LIMIT) return false;
    useLoadout.setState({ grenades:grenades+1 });
  } else {
    const slot = action === "Digit2" ? 0 : 1;
    const next: Inventory["rack"] = [...rack];
    next[slot] = replacePrimary(rack[slot]);
    useLoadout.setState({rack:next});
  }
  return true;
}
