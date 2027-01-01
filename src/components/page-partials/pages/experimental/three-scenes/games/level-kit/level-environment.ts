import type { LevelDocument } from "./level.types";
import type { StormLook } from "./storm";

/**
 * Reflection / image-based light source. "procedural" is built locally from the
 * World Settings colors (no network); the rest are drei HDR presets streamed
 * from a CDN — if one fails to load the scene falls back to procedural.
 */
export const ENV_MAPS = [
  "procedural",
  "sunset",
  "dawn",
  "night",
  "park",
  "forest",
  "city",
  "warehouse",
  "apartment",
  "lobby",
  "studio",
] as const;
export type EnvMapPreset = (typeof ENV_MAPS)[number];

export type LevelParticles = {
  enabled: boolean;
  count: number;
  color: string;
  size: number;
  opacity: number;
  /** additive glow (fireflies, embers) instead of soft dust */
  glow: boolean;
};

/** World Settings: sky, sun/moon, ambient light, fog, particles. Saved with the level. */
export type LevelEnvironment = {
  /** active time of day ("custom" only in older saves) */
  preset: EnvironmentPresetId | "custom";
  /** the user's own tweaks of each time of day, restored when switching back */
  saved?: Partial<Record<EnvironmentPresetId, EnvironmentValues>>;
  /** background and fog color */
  skyColor: string;
  /** exponential fog density in play mode (0 = off) */
  fogDensity: number;
  sunColor: string;
  sunIntensity: number;
  /** degrees above the horizon */
  sunElevation: number;
  /** degrees around Y */
  sunAzimuth: number;
  ambientSky: string;
  ambientGround: string;
  ambientIntensity: number;
  envMap: EnvMapPreset;
  envIntensity: number;
  /** renderer tone-mapping exposure */
  exposure: number;
  particles: LevelParticles;
  /** play: flashlight brightness multiplier (1 = default; not lowered by exposure) */
  flashlightIntensity?: number;
  /** play: flashlight reach (m) */
  flashlightRange?: number;
  /** Under Greenhouse 9 there is no time of day: these stay when it changes. */
  depths?: Partial<DepthsLook>;
  /** A view of a kilometre: long camera range, layered mist, shadows across the
   * whole land. Belongs to the land, so it stays when the time of day changes. */
  vista?: VistaLook;
  /** A blizzard over the whole level. Stays when the time of day changes. */
  storm?: StormLook;
};

export type VistaLook = {
  /** how far the camera draws (m) */
  range: number;
  /** mist at its level: per mille of the view lost in a metre */
  mist: number;
  /** height of that level, and the climb (m) over which the mist thins to a third */
  level: number;
  depth: number;
  /** the land the far shadows cover: centre on the ground plane and radius (m) */
  shade: [x: number, z: number, radius: number];
};

/** The bunker and the gorge around its lift. Numbers count from one. */
export type DepthsLook = {
  /** density of the mist in the gorge, and what its colour is multiplied by */
  mist: number;
  tint: string;
  /** daylight from the opening above */
  light: number;
  /** dust and ash around the lift, up to twice the usual number */
  motes: number;
  /** mist over the floor of the hall */
  haze: number;
  /** light that reaches the hall and the room past the lamps */
  fill: number;
};
export const DEPTHS: DepthsLook = { mist: 1, tint: "#ffffff", light: 1, motes: 1, haze: 1, fill: 1 };
export const depthsLook = (env: LevelDocument["environment"]): DepthsLook => ({ ...DEPTHS, ...env?.depths });

/** The editor shows the same look, but with thinner fog so the level stays readable. */
export const EDITOR_FOG_SCALE = 0.3;

export const FLASHLIGHT_DEFAULTS = { intensity: 1, range: 40 } as const;

export type EnvironmentPresetId = "day" | "sunset" | "night" | "overcast" | "desert";

/** The tunable part of an environment (no preset bookkeeping). */
export type EnvironmentValues = Omit<LevelEnvironment, "preset" | "saved" | "depths" | "vista" | "storm">;

const dust: LevelParticles = {
  enabled: true,
  count: 700,
  color: "#fff4dc",
  size: 34,
  opacity: 0.75,
  glow: false,
};

export const ENVIRONMENT_PRESETS: Record<
  EnvironmentPresetId,
  { label: string; env: EnvironmentValues }
> = {
  day: {
    label: "День",
    env: {
      skyColor: "#9fb4c8",
      fogDensity: 0.022,
      sunColor: "#ffffff",
      sunIntensity: 1.6,
      sunElevation: 50,
      sunAzimuth: 56,
      ambientSky: "#dbeafe",
      ambientGround: "#57534e",
      ambientIntensity: 0.45,
      envMap: "procedural",
      envIntensity: 0.55,
      exposure: 1,
      particles: dust,
    },
  },
  sunset: {
    label: "Захід",
    env: {
      skyColor: "#d99a78",
      fogDensity: 0.026,
      sunColor: "#ffad66",
      sunIntensity: 1.9,
      sunElevation: 11,
      sunAzimuth: 250,
      ambientSky: "#ffd1a6",
      ambientGround: "#4a3640",
      ambientIntensity: 0.4,
      envMap: "procedural",
      envIntensity: 0.75,
      exposure: 1,
      particles: { ...dust, color: "#ffd9a8", opacity: 0.8 },
    },
  },
  desert: {
    label: "Пустеля",
    env: {
      skyColor: "#f3c39a", fogDensity: .011, sunColor: "#ffce99", sunIntensity: 3.6,
      sunElevation: 16, sunAzimuth: 238, ambientSky: "#bcb6e1", ambientGround: "#945945",
      ambientIntensity: .54, envMap: "procedural", envIntensity: .4, exposure: 1,
      particles: { ...dust, enabled: true, color: "#ffda99", opacity: .45 },
    },
  },
  night: {
    label: "Ніч",
    env: {
      skyColor: "#0b1426",
      fogDensity: 0.03,
      sunColor: "#9fb6ff",
      sunIntensity: 0.35,
      sunElevation: 38,
      sunAzimuth: 120,
      ambientSky: "#2c3d6b",
      ambientGround: "#07080d",
      ambientIntensity: 0.3,
      envMap: "procedural",
      envIntensity: 0.35,
      exposure: 0.95,
      particles: { enabled: true, count: 260, color: "#d4ff8a", size: 42, opacity: 0.95, glow: true },
    },
  },
  overcast: {
    label: "Хмарно",
    env: {
      skyColor: "#b6bec6",
      fogDensity: 0.045,
      sunColor: "#f1f5f9",
      sunIntensity: 0.55,
      sunElevation: 70,
      sunAzimuth: 30,
      ambientSky: "#e5e7eb",
      ambientGround: "#6b7280",
      ambientIntensity: 0.95,
      envMap: "procedural",
      envIntensity: 0.45,
      exposure: 1,
      particles: { ...dust, color: "#f8fafc", opacity: 0.55 },
    },
  },
};

export const presetEnvironment = (id: EnvironmentPresetId): LevelEnvironment => ({
  preset: id,
  ...ENVIRONMENT_PRESETS[id].env,
  particles: { ...ENVIRONMENT_PRESETS[id].env.particles },
});

export function environmentValues(env: LevelEnvironment): EnvironmentValues {
  const values: Partial<LevelEnvironment> = { ...env, particles: { ...env.particles } };
  delete values.preset;
  delete values.saved;
  delete values.depths;
  delete values.vista;
  delete values.storm;
  return values as EnvironmentValues;
}

/** Does this environment differ from its time of day's factory settings? */
export function isPresetModified(id: EnvironmentPresetId, values: EnvironmentValues): boolean {
  return JSON.stringify(environmentValues({ preset: id, ...values })) !== JSON.stringify(ENVIRONMENT_PRESETS[id].env);
}

/**
 * Switch the time of day: the current one's tweaks are kept in `saved`,
 * the target's own tweaks (if any) come back.
 */
export function switchEnvironmentPreset(current: LevelEnvironment, id: EnvironmentPresetId): LevelEnvironment {
  const saved = { ...current.saved };
  if (current.preset !== "custom") {
    const values = environmentValues(current);
    if (isPresetModified(current.preset, values)) saved[current.preset] = values;
    else delete saved[current.preset];
  }
  const base = presetEnvironment(id);
  const own = saved[id];
  return {
    ...base,
    ...own,
    particles: { ...base.particles, ...own?.particles },
    preset: id,
    saved,
    ...(current.depths && { depths: current.depths }),
    ...(current.vista && { vista: current.vista }),
    ...(current.storm && { storm: current.storm }),
  };
}

/** Back to the factory settings of the active time of day (its tweaks are dropped). */
export function resetEnvironmentPreset(current: LevelEnvironment): LevelEnvironment {
  const id = current.preset === "custom" ? "day" : current.preset;
  const saved = { ...current.saved };
  delete saved[id];
  return { ...presetEnvironment(id), saved, ...(current.depths && { depths: current.depths }),
    ...(current.vista && { vista: current.vista }), ...(current.storm && { storm: current.storm }) };
}

/** The level's environment, filled in for older saves that lack (part of) it. */
export function levelEnvironment(env: LevelDocument["environment"]): LevelEnvironment {
  const base = presetEnvironment("day");
  if (!env) return base;
  return { ...base, ...env, particles: { ...base.particles, ...env.particles } };
}

/** Sun direction (unit) from elevation / azimuth in degrees. */
export function sunDirection(env: LevelEnvironment): [number, number, number] {
  const el = (env.sunElevation * Math.PI) / 180;
  const az = (env.sunAzimuth * Math.PI) / 180;
  return [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
}
