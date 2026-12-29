import { Vector3, type Vector3Like } from "three";
import { create } from "zustand";
import { BladeCombat, type Technique } from "./blade-combat";
import { isBlade, type SwordLook } from "./weapons";
import { RIFLE } from "./rifle-config";
import { CUT_TIME, KICK, READY_SAW, SAW_ATTACKS, SAW_BITE, loaded, WEAPONS, type Loadout } from "./weapons";

type RifleState = Loadout & {
  /** Player's requested stance. A pack may still be transferring the weapon. */
  armed: boolean;
  equipping: boolean;
  /** right mouse button held */
  aiming: boolean;
  blocking: boolean;
  counterReady: boolean;
  /** Keep the body facing the sights through the last shot's recoil. */
  firing: boolean;
  /** A push kick with a gun or empty hands (boot-kick.ts). */
  kicking: boolean;
  reloading: boolean;
  /** The long sword last taken. The number key draws the same one. */
  look: SwordLook;
};

/** What React needs (controller props, HUD). Re-renders only on change. */
export const useRifle = create<RifleState>(() => ({
  armed: false,
  equipping: false,
  aiming: false,
  blocking: false,
  counterReady: false,
  firing: false,
  kicking: false,
  ...loaded("ak"),
  reloading: false,
  look: "flat",
}));

/**
 * Per-frame weapon state, outside React. The pose reads it every frame; the
 * input writes it; `stepRifle` turns the trigger into shots and reloads.
 */
export const rifleRuntime = {
  /** Set by the pilot's pose so the input can reserve the hand before the next frame. */
  mounted: false,
  /** Runs once the weapon in the hands is back on the pack (see `switchWeapon`). */
  change: undefined as (() => void) | undefined,
  /** Both hands hold on to an edge: nothing is drawn until they are free. */
  handsFull: false,
  trigger: false,
  /** seconds until the next round can leave */
  cooldown: 0,
  /** seconds since the last shot (drives the fire clip and the flash) */
  sinceShot: Infinity,
  /** reload progress 0..1, or −1 when not reloading */
  reload: -1,
  /** increments on every shot */
  shots: 0,
  cut: false,
  bite: 0,
  ...READY_SAW,
  nextAttack: 0,
  kickCooldown: 0,
  /** The saw kicks as soon as its current swing ends. */
  push: false,
  queued: false,
  forward: new Vector3(0, 0, 1),
  clashes: 0,
  blades: new BladeCombat(),
};

export function setSawGuard(blocking: boolean) {
  const state = useRifle.getState();
  if (blocking && (!state.armed || !WEAPONS[state.weapon].melee)) return;
  if (blocking) rifleRuntime.blades.request = undefined;
  rifleRuntime.queued = false;
  if (state.blocking !== blocking) useRifle.setState({ blocking });
}

export function bladeMove(move: Technique) {
  const state = useRifle.getState();
  if (!state.armed || !isBlade(state.weapon) || state.equipping || (state.blocking && move !== "kick")) return;
  rifleRuntime.blades.queue(move,rifleRuntime);
}

export function pressTrigger() {
  const r = rifleRuntime;
  const { weapon, blocking } = useRifle.getState();
  // A quick tap can begin and end between frames. Buffer a single shot,
  // never repeat it while held or save it through a reload.
  if (weapon === "pistol") {
    if (r.reload < 0 && r.cooldown <= .09) r.queued = true;
    return;
  }
  if (isBlade(weapon)) {
    if (blocking && r.blades.counter > 0) setSawGuard(false);
    bladeMove("light");
  }
  r.trigger = true;
  // Remember a short click in the last quarter of the recovery.
  if (weapon === "saw" && !blocking && r.cooldown <= 0.28) r.queued = true;
}

/** Only the front 120 degrees of a raised bar catch melee attacks. */
export function blockMelee(player: Vector3Like, source: Vector3Like) {
  const { armed, weapon, blocking } = useRifle.getState();
  const r = rifleRuntime;
  if (!armed || !WEAPONS[weapon].melee || !blocking || r.guard < 0.75 || r.cooldown) return false;
  const x = source.x - player.x, z = source.z - player.z;
  const distance = Math.hypot(x, z);
  if (!distance || x * r.forward.x + z * r.forward.z < distance * 0.5) return false;
  if (isBlade(weapon) && r.blades.guardAge <= .23) {
    r.blades.counter = .78;
    useRifle.setState({counterReady:true});
  }
  r.deflect = 1;
  r.clashes++;
  return true;
}

export function equipWeapon(next: Loadout, armed = true): Loadout {
  const { weapon, ammo } = useRifle.getState();
  rifleRuntime.blades.reset();
  rifleRuntime.change = undefined;
  Object.assign(rifleRuntime, { ...READY_SAW, kickCooldown: 0, push: false, nextAttack: 0, queued: false, trigger: false, cooldown: 0, sinceShot: Infinity, reload: -1, cut: false, bite: 0 });
  useRifle.setState({ ...next, armed, counterReady:false, equipping: false, aiming: false, blocking: false, firing: false, reloading: false });
  return { weapon, ammo };
}

export function resetRifle() {
  rifleRuntime.shots = 0;
  equipWeapon(loaded("ak"), false);
  useRifle.setState({ look: "flat" });
}

/** Another weapon: the one in the hands goes on the pack first, then `swap` equips the
 * next one and it is drawn from there. Without a pack the change is instant. */
export function switchWeapon(swap: () => void) {
  if (!rifleRuntime.mounted) {
    swap();
    return;
  }
  if (useRifle.getState().armed) toggleRifle();
  rifleRuntime.change = swap;
}

/** Every frame, once the pose knows that nothing is in the hands. False when nothing waits for them. */
export function finishSwitch() {
  const { change, handsFull } = rifleRuntime;
  if (!change || handsFull) return false;
  rifleRuntime.change = undefined;
  change();
  if (useRifle.getState().armed) useRifle.setState({ equipping: true });
  return true;
}

export function toggleRifle() {
  rifleRuntime.change = undefined;
  const { armed } = useRifle.getState();
  const equipping = rifleRuntime.mounted;
  rifleRuntime.trigger = rifleRuntime.queued = false;
  if (armed) {
    if (WEAPONS[useRifle.getState().weapon].melee) {
      rifleRuntime.blades.reset();
      Object.assign(rifleRuntime, READY_SAW, { nextAttack: 0, push: false, queued: false, cooldown: 0 });
    }
    rifleRuntime.reload = -1;
    rifleRuntime.cut = false;
    rifleRuntime.bite = 0;
    rifleRuntime.sinceShot = Infinity;
    useRifle.setState({ armed: false, counterReady:false, equipping, aiming: false, blocking: false, firing: false, reloading: false });
  } else {
    useRifle.setState({ armed: true, equipping });
  }
}

export function startReload() {
  const { armed, ammo, weapon, equipping } = useRifle.getState();
  if (!armed || equipping || rifleRuntime.reload >= 0 || ammo >= WEAPONS[weapon].magazine) return;
  rifleRuntime.reload = 0;
  rifleRuntime.queued = false;
  useRifle.setState({ reloading: true, firing: false });
}

/** Let the running chain pull through a target for a fraction of a second.
 * A miss keeps its momentum. This never queues a second damage event. */
export function resistSawCut() {
  rifleRuntime.bite = SAW_BITE;
}

/** Advance the trigger, the rate of fire and the reload. Returns true on a shot. */
export function stepRifle(delta: number, chooseKick?: () => string | undefined) {
  const r = rifleRuntime;
  const state = useRifle.getState();
  const before = r.sinceShot;
  const dt = delta;
  r.kickCooldown = Math.max(0, r.kickCooldown - dt);
  if (r.bite > 0) {
    const loaded = Math.min(delta, r.bite);
    r.bite -= loaded;
    // A saw chews through. An edge stands still in the body for these frames.
    delta -= loaded * (isBlade(state.weapon) ? 0.94 : 0.84);
  }
  if (isBlade(state.weapon)) {
    if (!state.armed || state.equipping) return false;
    r.blades.step(r,state.weapon,state.blocking,dt,delta);
    const firing = r.cooldown > 0, counterReady = r.blades.counter > 0;
    if (firing !== state.firing || counterReady !== state.counterReady) useRifle.setState({ firing, counterReady });
    return false;
  }
  // The grip, motor, contact and authored animation share one playhead.
  if (state.weapon === "saw" && !r.groundCut) delta *= r.kick ? KICK.rate : SAW_ATTACKS[r.attack].rate;
  r.sinceShot += delta;
  const remaining = r.cooldown - delta;
  const overshoot = r.cooldown > 0 ? Math.max(0, -remaining) : 0;
  r.cooldown = remaining < 1e-8 ? 0 : remaining;
  if (!state.armed || state.equipping) return false;
  const { magazine, fireRate, melee } = WEAPONS[state.weapon];
  if (melee) {
    if (!r.cooldown) {
      r.groundCut = undefined;
      r.kick = undefined;
    }
    const raise = state.blocking && !r.cooldown;
    r.guard = raise ? Math.min(1, r.guard + dt / 0.2) : Math.max(0, r.guard - dt / 0.14);
    r.deflect = Math.max(0, r.deflect - dt / 0.24);
    if (r.sinceShot >= CUT_TIME && before < CUT_TIME) {
      r.cut = true;
      // Show the contact pose even if a slow frame crossed it.
      r.sinceShot = CUT_TIME;
    }
    if (r.push && !r.cooldown) {
      // The player's own kick needs no crowd and may leave the guard.
      r.push = false;
      r.kick = "push";
      r.cooldown = 1 / fireRate;
      r.sinceShot = 0;
      useRifle.setState({ firing: true });
    } else if ((r.trigger || r.queued) && !r.cooldown && !state.blocking && !r.guard) {
      r.queued = false;
      r.kick = r.kickCooldown ? undefined : chooseKick?.();
      if (r.kick) {
        r.kickCooldown = 3.6;
        // A short click also gets the follow-up. Guard or holster cancels it.
        r.queued = true;
      } else {
        r.attack = r.nextAttack;
        r.nextAttack = (r.nextAttack + 1) % SAW_ATTACKS.length;
      }
      r.cooldown = 1 / fireRate;
      r.sinceShot = 0;
      useRifle.setState({ firing: true });
    } else if (!r.cooldown && state.firing) useRifle.setState({ firing: false });
    return false;
  }
  if (r.reload >= 0) {
    r.reload += delta / RIFLE.reloadSeconds;
    if (r.reload >= 1) {
      r.reload = -1;
      useRifle.setState({ ammo: magazine, reloading: false });
    }
    return false;
  }
  if (!(r.trigger || (state.weapon === "pistol" && r.queued)) || r.cooldown > 0) {
    if (state.firing && r.sinceShot >= 1.5 / fireRate) useRifle.setState({ firing: false });
    return false;
  }
  if (state.weapon === "pistol") r.trigger = r.queued = false;
  if (state.ammo <= 0) {
    r.trigger = false;
    startReload();
    return false;
  }
  r.cooldown = Math.max(0, 1 / fireRate - overshoot);
  r.sinceShot = 0;
  r.shots++;
  useRifle.setState({ ammo: state.ammo - 1, firing: true });
  return true;
}
