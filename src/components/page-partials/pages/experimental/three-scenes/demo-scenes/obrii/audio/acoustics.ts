import { radio, portal, servers, terminals, vents, type Point } from "../deck/deck-layout";

export type Ear = { x: number; y: number; z: number; rightX: number; rightZ: number };

function fade(n: number, lo: number, hi: number) {
  const t = Math.min(1, Math.max(0, (n - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

// The side rooms have a single door. Voices attenuate across the bulkhead
// even if the listener and the machine are only a metre apart in plan.
function cabin(x: number, z: number) {
  if (z < 0 || z > 10.4 || Math.abs(x) <= 2.25) return 0;
  return Math.sign(x) * (z < 5.2 ? 1 : 2);
}

export function transmission(ear: Ear, [x, , z]: Point) {
  const a = cabin(ear.x, ear.z);
  const b = cabin(x, z);
  if (a && b && a !== b) return .024;
  let amount = 1;
  if (a !== b) {
    const doorZ = Math.abs(a || b) === 1 ? 2.6 : 7.8;
    const t = (Math.sign(a || b) * 2.25 - ear.x) / (x - ear.x);
    const crossing = ear.z + (z - ear.z) * Math.min(1, Math.max(0, t || 0));
    amount *= 1 - .94 * fade(Math.abs(crossing - doorZ), .64, 1.16);
  }
  for (const end of [0, 12.7]) {
    if ((ear.z - end) * (z - end) >= 0) continue;
    const crossing = ear.x + (x - ear.x) * (end - ear.z) / (z - ear.z);
    amount *= 1 - .94 * fade(Math.abs(crossing), 1.4, 2.1);
  }
  return amount;
}

export function sourceAt(ear: Ear, p: Point, radius: number, near = 1) {
  const dx = p[0] - ear.x, dz = p[2] - ear.z;
  const distance = Math.hypot(dx, p[1] - ear.y, dz);
  const pan = .88 * (dx * ear.rightX + dz * ear.rightZ) / Math.max(1, distance);
  const openness = transmission(ear, p);
  const level = (1 - fade(distance, near, radius)) ** 2 * openness;
  return { level, pan, openness, distance };
}

// Share a channel across similar devices. Blend direction at the midpoint
// instead of suddenly swapping left and right or stacking identical loops.
function equipment(ear: Ear, points: readonly Point[], radius: number) {
  let level = 0, pan = 0, total = 0, openness = 0;
  for (const point of points) {
    if (Math.abs(point[2] - ear.z) >= radius || Math.abs(point[0] - ear.x) >= radius) continue;
    const sound = sourceAt(ear, point, radius, 1.35);
    const weight = sound.level ** 2;
    level = Math.max(level, sound.level);
    pan += weight * sound.pan;
    openness += weight * sound.openness;
    total += weight;
  }
  return { level, pan: total ? pan / total : 0, openness: total ? openness / total : 0 };
}

export function soundField(ear: Ear) {
  const { x, z } = ear;
  const rear = fade(z, -10, 1);
  const cabinDepth = fade(Math.abs(x), 2.1, 4.5) * fade(z, -.3, .6) * (1 - fade(z, 10, 10.7));
  const window = fade(-z, 25, 49);
  const service = fade(z, 7, 12) * (1 - fade(z, 12, 19));
  const gateRoom = fade(z, 11.8, 15.4);
  const podL = Math.hypot(x + 9.03, z + 2.6);
  const podR = Math.hypot(x - 9.03, z + 2.6);
  const pods = 1 - fade(Math.min(podL, podR), 2, 22);
  const hull = (.63 - .45 * window + .18 * rear) * (1 - .7 * cabinDepth) * (1 - .65 * gateRoom);
  const drive = (.65 * pods + .72 * service) * (1 - .8 * cabinDepth);
  return {
    hull, drive, cabinDepth, gateRoom, window,
    drivePan: (podL - podR) * ear.rightX * .047,
    engine: (.07 + .63 * pods + .30 * service) * (1 - .6 * cabinDepth),
    // The broad hall carries a faint passing draft even on the centre line.
    vent: equipment(ear, vents, 6.25 + 5 * fade(-z, 0, 6)),
    computer: equipment(ear, terminals, 6.55),
    server: equipment(ear, servers, 4.9),
    portal: sourceAt(ear, portal, 12.5, 2.55),
    receiver: sourceAt(ear, radio, 7.7, 2.4),
    // A rectangular threshold avoids accidentally tuning in from the café.
    atRadio: x < -2.28 && z > 5.26 && z < 10.36,
  };
}

