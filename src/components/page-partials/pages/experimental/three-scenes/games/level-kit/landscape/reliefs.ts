import type { LevelObject, Vec3 } from "../level.types";
import { glacierHeight, GLACIER_LAKE, GLACIER_SIZE } from "./glacier-height.ts";
import { redwallHeight, REDWALL_SIZE } from "./redwall-height.ts";

type Shape = {
  name: string;
  /** Size in metres at the authored scale. */
  size: Vec3;
  height: (x: number, z: number) => number;
  /** Bare ice: no snow on it, and no footprints. */
  lake?: { x: number; z: number; rx: number; rz: number };
};

/** Snow landscapes of the "glacier" object. Render grid, collider and tracks share the sampler. */
export const RELIEFS = {
  glacier: { name: "Льодовик", size: GLACIER_SIZE, height: glacierHeight, lake: GLACIER_LAKE },
  redwall: { name: "Долина під стіною", size: REDWALL_SIZE, height: redwallHeight },
} satisfies Record<string, Shape>;
export type Relief = keyof typeof RELIEFS;

export const reliefOf = (o: Pick<LevelObject, "type" | "relief">): Relief | undefined =>
  o.type === "glacier" ? o.relief ?? "glacier" : undefined;
export const reliefShape = (relief: Relief): Shape => RELIEFS[relief];
