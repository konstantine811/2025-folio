import { create } from "zustand";

type SceneSound = { enabled: boolean; toggle: () => void };

interface SoundEnabledState {
  isSoundEnabled: boolean;
  siteSoundEnabled: boolean;
  sceneSound?: SceneSound;
  setSoundEnabled: (enabled: boolean) => void;
  setSceneSound: (sound?: SceneSound) => void;
}

export const useSoundEnabledStore = create<SoundEnabledState>((set) => ({
  isSoundEnabled: true,
  siteSoundEnabled: true,
  // A scene can own the header switch for one visit without overwriting the site preference.
  setSoundEnabled: enabled => set(state => ({
    siteSoundEnabled: enabled, isSoundEnabled: state.sceneSound?.enabled ?? enabled,
  })),
  setSceneSound: sceneSound => set(state => ({
    sceneSound, isSoundEnabled: sceneSound?.enabled ?? state.siteSoundEnabled,
  })),
}));
