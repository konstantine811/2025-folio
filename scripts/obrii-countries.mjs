// Builds public/3d-models/obrii/countries.json for the bow window's globe.
//   node scripts/obrii-countries.mjs <ne_10m_admin_0_countries_ukr.geojson>
// Source: Natural Earth 1:10m admin 0, Ukraine point of view (public domain),
// https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_10m_admin_0_countries_ukr.geojson
// Borders as seen by Ukraine, with Ukrainian names (NAME_UK). Rings are
// simplified to ~0.12° and specks of islands dropped: the view is from orbit.
import { readFileSync, writeFileSync } from "node:fs";

const [source] = process.argv.slice(2);
if (!source) throw Error("Pass the path to ne_10m_admin_0_countries_ukr.geojson");
const { features } = JSON.parse(readFileSync(source, "utf8"));
const TOLERANCE = .12, MIN_SPAN = .7;

function simplify(points, tolerance) {
  if (points.length < 4) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = points[a], [bx, by] = points[b];
    const dx = bx - ax, dy = by - ay, length = Math.hypot(dx, dy) || 1e-9;
    let worst = 0, index = -1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = points[i];
      const d = Math.abs(dy * px - dx * py + bx * ay - by * ax) / length;
      if (d > worst) { worst = d; index = i; }
    }
    if (worst > tolerance) {
      keep[index] = 1;
      stack.push([a, index], [index, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

// A closed ring starts and ends on one point: split it at the far side first.
function simplifyRing(ring, tolerance) {
  const open = ring.slice(0, -1);
  let far = 1, best = 0;
  open.forEach(([x, y], i) => {
    const d = Math.hypot(x - open[0][0], y - open[0][1]);
    if (d > best) { best = d; far = i; }
  });
  const a = simplify(open.slice(0, far + 1), tolerance), b = simplify([...open.slice(far), open[0]], tolerance);
  return [...a, ...b.slice(1)];
}

const span = ring => {
  const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]);
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
};

const countries = [];
for (const { properties: p, geometry } of features) {
  if (!geometry) continue;
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  // Outer rings only; keep the largest even if it is small (island states).
  const outer = polygons.map(poly => poly[0]).sort((a, b) => span(b) - span(a));
  const rings = outer.filter((ring, i) => i === 0 || span(ring) >= MIN_SPAN)
    .map(ring => simplifyRing(ring, TOLERANCE).map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]))
    .filter(ring => ring.length >= 4);
  if (!rings.length) continue;
  const all = rings.flat();
  const box = [
    Math.min(...all.map(q => q[0])), Math.min(...all.map(q => q[1])),
    Math.max(...all.map(q => q[0])), Math.max(...all.map(q => q[1])),
  ];
  countries.push({ name: p.NAME_UK || p.NAME, code: p.ISO_A2_EH && p.ISO_A2_EH !== "-99" ? p.ISO_A2_EH : p.ISO_A2, box, rings });
}
writeFileSync("public/3d-models/obrii/countries.json", JSON.stringify(countries));
console.log(countries.length, "countries,", countries.reduce((n, c) => n + c.rings.flat().length, 0), "points");
