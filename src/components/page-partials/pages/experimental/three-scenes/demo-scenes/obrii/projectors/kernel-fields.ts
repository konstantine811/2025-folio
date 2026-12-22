import type { Dot } from "./skill-volume";

const { sin, cos } = Math;
const track = (x: number) => .122 * sin(7.5 * x + .38) - .058 * cos(11 * x);
const ground = (x: number, z: number) =>
  .054 * cos(5 * x - 3 * z) + .062 * sin(9 * z + 3 * x) - .024 * x;

// An aerial survey. Farm tracks separate parcels, each ploughed along
// its own bearing. Slight differences in elevation catch the light.
export function fieldPoints(dot: Dot) {
  for (let j = -17; j <= 17; j++) {
    const z = j * .025;
    for (let i = -20; i <= 20; i++) {
      const x = i * .025;
      const lane = z - track(x);
      if (Math.abs(lane) < .059) continue;
      const u = x + (lane < 0 ? .07 + z * .31 : -.075 - z * .17);
      if (Math.abs(Math.abs(u) - .162) < .024) continue;
      const column = u < -.162 ? 0 : u < .162 ? 1 : 2;
      const parcel = (column + (lane > 0 ? 2 : 0)) % 3;
      const furrow = parcel === 0 ? i + j : parcel === 1 ? j : i;
      const ridge = (furrow & 1) === 0;
      const y = ground(x, z) + .027 * parcel + (ridge ? .009 : 0);
      const sun = .72 + .18 * sin(3 * z - 5 * x) - .1 * cos(9 * z + 3 * x);
      dot([x, y, z], sun * (ridge ? 1 : .52), ridge ? 3.45 : 2.85);
    }
  }
  // Pack distance along the GPS trace into a byte for the travelling light.
  for (let i = 0; i <= 48; i++) {
    const x = i / 48 - .5, z = track(x);
    dot([x, ground(x, z) + .043, z], 1, i === 0 || i === 48 ? 5 : 3.05, 1 + Math.round(254 * i / 48));
  }
}
