import type { Dot } from "./skill-volume";

const { sin, cos, PI } = Math;
const tau = 2 * PI;
export const gateY = .17;
export const gateZ = -.165;
const floor = -.116;

// A suspended outcrop tapering into basalt columns. Omit the faces at
// the back of the island. The projector always turns towards the viewer.
export function arenaPoints(dot: Dot) {
  for (let i = -18; i <= 18; i++) {
    const x = i * .026;
    const span = Math.sqrt(1 - (i / 18.5) ** 2);
    const edge = .38 * span + .032 * sin(i * 1.58);
    const end = -.205 * span - .038 * (1 + cos(i * 1.57)) - .064 * cos(i * .47);
    const rise = (z: number) => .071 * (1 - Math.exp(-26 * x * x)) * (.95 + .42 * sin(18 * x + 10 * z)) - .103 * z;
    for (let j = -14; j <= 14; j++) {
      const z = j * .026;
      if (z > edge || z < -.21 * span) continue;
      const y = floor + rise(z);
      const stair = Math.abs(i) < 4 && z >= gateZ;
      if (stair && j % 2) continue;
      const light = .46 + .25 * cos(18 * x + 10 * z) - .3 * x;
      dot([x, stair ? floor - .16 * z : y, z], stair ? 1 : light, 3.35, stair ? 1 : 0);
    }
    const top = rise(edge);
    for (let h = top - .025; h > end; h -= .026) {
      const depth = (top - h) / (top - end);
      dot([x * (1 - .25 * depth), floor + h, edge - depth * .096],
        (.55 + .22 * cos(i * 1.58) - .18 * x) * (1 - .77 * depth), 3.3);
    }
  }

  // Concentric courses of the gateway with recessed seams between segments.
  for (let i = 0; i < 80; i++) {
    const a = i * tau / 80;
    for (let j = 0; j < 5; j++) {
      const r = .237 + j * .024;
      const y = gateY + r * sin(a);
      if (y < floor + .016 || (j > 0 && i % 8 === 4)) continue;
      const lip = j === 1 || j === 4;
      const light = .71 + .26 * sin(a - .78);
      dot([r * cos(a), y, gateZ + (lip ? .022 : 0)],
        !j ? 1 : lip ? light : light * .62, 3.2, j === 0 ? 2 : 0);
    }
  }

  // A faceted pickup hangs in the opening. Sample only its surface.
  for (let i = -6; i <= 6; i++) {
    const n = 6 - Math.abs(i);
    const steps = Math.max(1, n);
    for (let j = 0; j < Math.max(1, 4 * n); j++) {
      const a = j % steps, side = Math.floor(j / steps) * PI / 2;
      const x = ((n - a) * cos(side) - a * sin(side)) * .017;
      const z = ((n - a) * sin(side) + a * cos(side)) * .017;
      dot([x, gateY + i * .021, gateZ + z], a === 0 || !i ? 1 : i > 0 ? .93 : .49, 3, 3);
    }
  }
}
