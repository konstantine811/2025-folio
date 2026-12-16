import { FLASHLIGHT_HEAD_RADIUS, FLASHLIGHT_SCALE, FLASHLIGHT_URL } from "../../../character-controller/character-attachment/flashlight-model";

/**
 * The pilot's flashlight: lying on the berth desk beside the family photo
 * (deck units, the desk top is at 0.88 m). Taken with E, thrown with G.
 */
export const berthTorch = {
  id: "berth-torch",
  url: FLASHLIGHT_URL,
  // lying on its side: the head's radius above the desk
  position: [-5.95, 0.88 + FLASHLIGHT_HEAD_RADIUS * FLASHLIGHT_SCALE, 2.78] as [number, number, number],
  rotation: [0, 2.2, 0] as [number, number, number],
  scale: [FLASHLIGHT_SCALE, FLASHLIGHT_SCALE, FLASHLIGHT_SCALE] as [number, number, number],
};

export const carriedItems = [berthTorch.id] as const;
