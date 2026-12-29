import { create } from "zustand";

/** The torch the hero carries. It shares the right hand with the weapons, so the pose moves it
 * to the pack and back (see RiflePose). */
export const useTorch = create<{
  /** The hero has one. */
  has: boolean;
  /** Asked for on the weapon wheel or with F. */
  wanted: boolean;
  /** In the hand now. Until then it hangs on the pack. */
  out: boolean;
}>(() => ({ has: false, wanted: false, out: false }));
