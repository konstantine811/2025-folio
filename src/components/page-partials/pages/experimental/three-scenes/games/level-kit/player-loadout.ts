import { create } from "zustand";
import { equipWeapon, rifleRuntime, useRifle } from "../../character-controller/rifle/rifle-store";
import { isBlade, WEAPONS, loaded, type Loadout, type SwordLook, type Weapon } from "../../character-controller/rifle/weapons";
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

/** Swords occupy their own slot. Switching styles preserves both guns. */
export function selectBlade(code:"Digit6" | "Digit7") {
  const session = usePlaySession.getState();
  const {throwing,sheathed} = useLoadout.getState();
  const current = useRifle.getState();
  if (session.playStatus !== "ready" || session.playMenu || throwing || useVitals.getState().hp<=0
      || (isBlade(current.weapon) && current.firing)) return false;
  const next = code==="Digit6" ? "sword" : "dual";
  if (current.weapon===next && current.armed) {
    equipWeapon(sheathed ?? loaded("ak"));
    useLoadout.setState({sheathed:null});
  } else {
    const old = equipWeapon(loaded(next));
    if (!isBlade(old.weapon)) useLoadout.setState({sheathed:old});
  }
  return true;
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
  else if (current.weapon !== weapon || !current.armed) {
    const old = equipWeapon(loaded(weapon));
    if (!isBlade(old.weapon)) useLoadout.setState({ sheathed: old });
  }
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
    const saved = useLoadout.getState().sheathed;
    const prior = equipWeapon(spare ?? loaded("pistol"));
    useLoadout.setState({ spare:saved ?? prior, sheathed:null });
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
