import { create } from "zustand";
import { RIFLE } from "./rifle-config";

type RifleState = {
  /** the rifle is in the hands */
  armed: boolean;
  /** right mouse button held */
  aiming: boolean;
  /** Keep the body facing the sights through the last shot's recoil. */
  firing: boolean;
  ammo: number;
  reloading: boolean;
};

/** What React needs (controller props, HUD). Re-renders only on change. */
export const useRifle = create<RifleState>(() => ({
  armed: false,
  aiming: false,
  firing: false,
  ammo: RIFLE.magazine,
  reloading: false,
}));

/**
 * Per-frame weapon state, outside React. The pose reads it every frame; the
 * input writes it; `stepRifle` turns the trigger into shots and reloads.
 */
export const rifleRuntime = {
  trigger: false,
  /** seconds until the next round can leave */
  cooldown: 0,
  /** seconds since the last shot (drives the fire clip and the flash) */
  sinceShot: Infinity,
  /** reload progress 0..1, or −1 when not reloading */
  reload: -1,
  /** increments on every shot */
  shots: 0,
};

export function resetRifle() {
  useRifle.setState({ armed: false, aiming: false, firing: false, ammo: RIFLE.magazine, reloading: false });
  Object.assign(rifleRuntime, { trigger: false, cooldown: 0, sinceShot: Infinity, reload: -1, shots: 0 });
}

export function toggleRifle() {
  const { armed } = useRifle.getState();
  rifleRuntime.trigger = false;
  if (armed) {
    rifleRuntime.reload = -1;
    useRifle.setState({ armed: false, aiming: false, firing: false, reloading: false });
  } else {
    useRifle.setState({ armed: true });
  }
}

export function startReload() {
  const { armed, ammo } = useRifle.getState();
  if (!armed || rifleRuntime.reload >= 0 || ammo >= RIFLE.magazine) return;
  rifleRuntime.reload = 0;
  useRifle.setState({ reloading: true, firing: false });
}

/** Advance the trigger, the rate of fire and the reload. Returns true on a shot. */
export function stepRifle(delta: number) {
  const r = rifleRuntime;
  r.sinceShot += delta;
  r.cooldown = Math.max(0, r.cooldown - delta);
  const state = useRifle.getState();
  if (!state.armed) return false;
  if (r.reload >= 0) {
    r.reload += delta / RIFLE.reloadSeconds;
    if (r.reload >= 1) {
      r.reload = -1;
      useRifle.setState({ ammo: RIFLE.magazine, reloading: false });
    }
    return false;
  }
  if (!r.trigger || r.cooldown > 0) {
    if (state.firing && r.sinceShot >= 1.5 / RIFLE.fireRate) useRifle.setState({ firing: false });
    return false;
  }
  if (state.ammo <= 0) {
    r.trigger = false;
    startReload();
    return false;
  }
  r.cooldown = 1 / RIFLE.fireRate;
  r.sinceShot = 0;
  r.shots++;
  useRifle.setState({ ammo: state.ammo - 1, firing: true });
  return true;
}
