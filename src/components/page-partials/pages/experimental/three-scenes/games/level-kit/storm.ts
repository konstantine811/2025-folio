/** A blizzard of the whole level. Belongs to the land, so it stays when the time of day changes. */
export type StormLook = {
  /** percent: 30 is a snowy wind, 100 hides everything past a hundred metres */
  power: number;
  /** where the wind comes from, degrees around Y like the sun */
  from: number;
};
export const STORM: StormLook = { power: 80, from: 200 };

const { sin, cos, PI } = Math;
/** 0 in a lull, 1 at the height of a gust. Slow swells with a sharp blow now and then. */
export function stormGust(t: number) {
  const swell = .5 + .5 * sin(t * .46 + 1.4 * sin(t * .17));
  const blow = (.5 + .5 * sin(t * 1.13 + 2.2 * sin(t * .29))) ** 5;
  return Math.min(1, .16 + .5 * swell + .44 * blow + .05 * sin(t * 5.3));
}

/** The air of the level on screen. Snow, mist, sound, cloth and the walk read the same gust. */
export const storm = { power: 0, gust: 0, time: 0, x: 0, z: 1, /** metres of air gone by */ path: 0, /** share of it that reaches the listener */ open: 1 };

export function setStorm(look?: StormLook) {
  storm.power = look ? Math.max(0, Math.min(100, look.power)) / 100 : 0;
  const from = (look?.from ?? 0) * PI / 180;
  storm.x = -sin(from);
  storm.z = -cos(from);
}
export function blowStorm(dt: number) {
  storm.time += Math.min(.1, dt);
  storm.gust = storm.power ? stormGust(storm.time) : 0;
  storm.path += Math.min(.1, dt) * storm.power * (8 + 12 * storm.gust);
}
/** Direction the wind blows in, for cloth that takes an angle from +X. */
export const stormHeading = (look: StormLook) => Math.atan2(-cos(look.from * PI / 180), -sin(look.from * PI / 180));
