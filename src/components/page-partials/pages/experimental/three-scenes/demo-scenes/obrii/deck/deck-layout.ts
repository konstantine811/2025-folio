// World coordinates measured from the fan and CRT atlas faces of deck.glb.
// Keep the visible rotor and the source of the draft on the same grille.
export type Point = readonly [x: number, y: number, z: number, ...details: unknown[]];
export type Vent = readonly [x: number, y: number, z: number, width: number, height: number,
  facing: "x" | "-x" | "z" | "-z" | "y", red: number, green: number, blue: number];

export const vents: readonly Vent[] = [
  [-1.96, 1.41, 0.76, 0.8736, 0.91, "x", 159, 182, 165],
  [1.96, 1.41, 9.64, 0.8736, 0.91, "-x", 160, 187, 171],
  [1.96, 1.986, 11.9, 0.9792, 1.02, "-x", 170, 207, 196],
  [5.13, 1.44, -0.275, 0.8928, 0.93, "-z", 97, 112, 119],
  [-5.13, 1.44, -0.275, 0.8928, 0.93, "-z", 86, 100, 110],
  [-3.523, 1.42, 5.483, 0.9725, 1.013, "z", 72, 112, 128],
  [6.136, 1.87, 13.75, 0.8966, 0.934, "-x", 15, 19, 26],
  [6.136, 1.87, 20.05, 0.8966, 0.934, "-x", 22, 30, 43],
  [-6.136, 1.87, 13.75, 0.8966, 0.934, "x", 73, 84, 108],
  [-6.136, 1.87, 20.05, 0.8966, 0.934, "x", 19, 25, 35],
  [-7.209, 1.68, -1.399, 1.311, 1.311, "x", 136, 155, 155],
  [-7.256, 1.862, -9.861, 1.16, 1.178, "x", 157, 189, 195],
  [-7.033, .343, -21.061, .539, .539, "x", 80, 95, 102],
  [-7.033, .343, -34.999, .539, .539, "x", 74, 88, 94],
  [7.256, 1.862, -6.939, 1.16, 1.178, "-x", 157, 189, 195],
  [7.033, .343, -29.339, .539, .539, "-x", 82, 97, 104],
];

export const exteriorVents: readonly Vent[] = [
  [-3.798, 6.492, 12.99, 1.14, 1.12, "y", 212, 216, 231],
  [3.798, 6.492, 12.99, 1.14, 1.12, "y", 212, 216, 231],
  [-9.032, 2.014, -2.601, 2.284, 2.372, "-z", 121, 119, 118],
  [9.032, 2.014, -2.601, 2.284, 2.372, "-z", 154, 151, 150],
  [-3.524, 2.927, 11.572, 1.499, 1.449, "y", 200, 204, 223],
  [-5.601, 2.927, 11.572, 1.499, 1.449, "y", 205, 209, 226],
  [3.524, 2.927, 11.572, 1.499, 1.449, "y", 196, 200, 219],
  [5.601, 2.927, 11.572, 1.499, 1.449, "y", 200, 204, 223],
];

// The RX-03 sits on the left of the worktop, facing +X. The speaker,
// dial clearance and rubber feet all follow the same local dimensions.
export const radioDesk = .957;
const size = .46;
const rx = -5.841, ry = radioDesk + .008 + .24 * .94 * size, rz = 8.918;
export const receiverMount = {
  size,
  origin: [rx, ry, rz] as [number, number, number],
  position: [rx + .024 * size, ry - .004, rz] as [number, number, number],
  half: [.121 * size, .226 * size + .004, .424 * size] as [number, number, number],
};
export const radio: Point = [rx + .092 * size, ry + .031 * .94 * size, rz + .244 * .94 * size];

export const cycleRack = {
  position: [-4.79, 1.45, .454] as [number, number, number],
  half: [.9, .56, .283] as [number, number, number],
};

// A suspended ring just behind the chair. Each piston runs from the lip
// of its socket to a point on the lower race, along the same axis as the plug.
export const dockRing = { z: -24.35, y: 3.16, radius: 1.30, ceiling: 4.18, travel: .21 };
export const dockPorts = Array.from({ length: 8 }, (_, i) => {
  // The helmet faces -Z. Port01 is the outermost socket on the viewer's right.
  const side = i < 4 ? 1 : -1;
  const lane = Math.abs(i - 3.5) - .5;
  const angle = side * [.195, .53, .91, 1.33][lane];
  const { radius, z, y } = dockRing;
  const mx = radius * Math.sin(angle), mz = z + radius * Math.cos(angle);
  const mount = [mx, y, mz] as const;
  // Spread the tips across the projected arc, with room for the name below.
  const port = [side * [.17, .51, .875, 1.26][lane], [2.54, 2.425, 2.49, 2.59][lane], mz - .16] as const;
  return { side, lane, mount, port };
});
// The avatar and the orbit camera only reach this assembly after release.
export const dockSupports = [
  { position: [0, (dockRing.y + dockRing.ceiling) / 2 - .04, dockRing.z],
    half: [1.47, (dockRing.ceiling - dockRing.y) / 2 + .04, 1.47] } as const,
  ...dockPorts.map(({ mount, port }) => {
    const base = port[1] + dockRing.travel - .025;
    return {
      position: [(mount[0]+port[0])/2, (dockRing.y+base)/2, (mount[2]+port[2])/2],
      half: [.16, (dockRing.y-base)/2, .18],
    } as const;
  }),
];

// The desk tops are below the old painted key planes by 4–8 mm.
// +Z on a keyboard points away from the typist, towards the monitor.
export const workstations = [
  ...[8.654, 7.8, 6.946].map(z => ({ x: -5.586, y: radioDesk, z, yaw: -Math.PI/2, scale: .547 })),
  { x: 5.975, y: .95, z: 2.6, yaw: Math.PI/2, scale: .61 },
  ...[-1, 1].map(sign => ({
    x: sign * 5.4045, y: 1.23, z: -47.6386, yaw: Math.PI + sign * .38, scale: .68,
  })),
];
export const portal = [0, 3.15, 20.222] as const satisfies Point;
export const terminals: readonly Point[] = [
  [-5.34, 1.62, -47.795], [5.34, 1.62, -47.795],
  [6.15, 1.34, 2.6], [-6.06, 1.54, 7.8], [2.663, 1.822, 17.388],
];
export const servers: readonly Point[] = [
  [-7.033, .343, -26.661], [7.256, 1.862, -12.539], [7.033, .343, -23.739],
  [-6.027, 2.09, 15.85], [6.027, 2.09, 15.85], [-6.027, 2.09, 22.15], [6.027, 2.09, 22.15],
];
// A torn branch of each feeder hangs down into the service passage.
// The baked copper tips, light bursts and positional sound share one anchor.
export const wiring = [
  { mount: [-1.978, 2.725, 4.713], tip: [-1.59, 2.18, 4.69] },
  { mount: [1.978, 2.603, 9.656], tip: [1.53, 2.06, 9.6] },
] as const;


// The berth desk lamp beside the family photos. The baked lamp's 30 faces in
// deck.glb are dropped (fitCollection) and desk-lamp.glb stands in their place.
export const oldDeskLamp = { min: [-6.5, .885, 3.02], max: [-6.13, 1.51, 3.36] } as const;
export const deskLamp = {
  /** the lamp body's footprint centre on the desk top */
  position: [-6.33, .88, 3.19] as [number, number, number],
  /** the model's cable runs along its -z: turn it to the wall */
  yaw: Math.PI / 2,
  /** the body's offset along the model's z from the bounds origin */
  body: .152,
  half: [.075, .195, .075] as [number, number, number],
};
