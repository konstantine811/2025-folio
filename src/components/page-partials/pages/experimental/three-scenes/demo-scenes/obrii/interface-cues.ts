// Lengths in milliseconds. Shared by the offline synthesizer and Web Audio.
// All cuts start/end at zero so adjacent gestures can be played independently.
export type Cut = { bank: "assembly" | "hologram" | "portal" | "life"; offset: number; length: number };

function cuts<K extends string>(bank: Cut["bank"], lengths: Record<K, number>) {
  const spans = {} as Record<K, Cut>;
  let ms = 0;
  for (const key in lengths) {
    spans[key] = { bank, offset: ms / 1000, length: lengths[key] / 1000 };
    ms += lengths[key];
  }
  return spans;
}

export const particles = cuts("assembly", {
  // A shared swell, four soft clusters and a diffuse tail for the exhibits.
  drift: 880, haze: 175, sparks: 175, mist: 175, glints: 175, halo: 680,
  // The portal crossing keeps its mechanical character.
  spectrum: 820, glass: 120, sweep: 120, seal: 490,
});

export const signals = cuts("hologram", {
  tick: 65, ping: 125, close: 245, confirm: 315, power: 570,
});

// The ring itself: the charge and bloom after the console runs its code, the
// channel lock on a route change, and the pilot breaking into light.
export const portalCues = cuts("portal", {
  ignite: 2800, retune: 1300, dissolve: 3300,
});

// Small life aboard: rodents, drips, failing fixtures, the alarm and the PA.
export const lifeCues = cuts("life", {
  squeak: 480, squeal: 600, scurry: 1000, nibble: 1200, steam: 2000,
  klaxon: 1480, breaker: 1280, powerdown: 2000, chime: 1600, static: 1000,
  trace1: 1100, trace2: 1100, trace3: 1100,
});
