import { fieldModel } from "../../arah/field-armor";
import { sampleHubConfig } from "../../starter-hub/sample-hub.config";
import type { LevelHero } from "../level.types";
import { obriiPilotRig } from "./obrii-pilot-rig";

/** Preloading, recorded movements and the visible body need the same bind pose. */
export const heroModels = {
  hub: sampleHubConfig.modelPath,
  obrii: obriiPilotRig.modelPath,
  arah: fieldModel,
  ronin: "/3d-models/ronin/human.glb",
  viter: "/3d-models/viter/viter.glb",
} satisfies Record<LevelHero, string>;
