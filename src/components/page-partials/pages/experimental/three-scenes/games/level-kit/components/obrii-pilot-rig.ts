/** Controller settings that fit this rig (the deck uses the same capsule). */
export const obriiPilotRig = {
  modelPath: "/3d-models/obrii/pilot.glb",
  capsuleHalfHeight: 0.6,
  capsuleRadius: 0.29,
  /** capsule centre above the soles */
  centre: 0.89,
  scale: 0.92,
  /** Ankle and toe joint above the boot sole in metres at this scale. */
  footRest: { ankle: 0.095, toe: 0.009 },
  runSpeed: 4.4,
  walkMultiplier: 0.44,
  jumpHeight: 0.82,
};
