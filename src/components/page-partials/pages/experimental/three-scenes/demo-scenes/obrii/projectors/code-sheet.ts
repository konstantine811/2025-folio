import type { Dot } from "./skill-volume";

// A curled browser sheet. Leave a gutter around the raised </> so that
// the glyph survives even when a bead occupies only a couple of pixels.
export function codePoints(dot: Dot) {
  for (let j = -14; j <= 14; j++) {
    for (let i = -21; i <= 21; i++) {
      const x = i / 21, y = j / 14;
      const corner = Math.abs(i) + Math.abs(j);
      if (corner > 33) continue;
      const wave = 2.9 * x + .8 * y;
      const z = .106 * Math.sin(wave) - .045 * x * y;
      const edge = Math.abs(j) === 14 || Math.abs(i) === 21 || corner === 33;
      const control = j === 12 && (i === -17 || i === -14 || i === -11);
      if (j > 10 && !control && !edge) continue;

      const v = j + 2;
      const bracket = Math.max(Math.abs(Math.abs(i) + Math.abs(v) - 14), Math.abs(v) - 5);
      const slash = Math.max(Math.abs(i - v * .375), Math.abs(v) - 7);
      const distance = Math.min(bracket, slash);
      const ink = distance <= 1.15;
      if (!ink && distance < 3.3) continue;
      const shade = .34 + .2 * Math.cos(wave) + .1 * y;
      dot([.026 * i, .026 * j, z + (ink ? .045 : 0)],
        ink || control ? 1 : edge || j === 10 ? .74 : shade,
        control ? 4.7 : ink ? 3.65 : 3.1);
    }
  }
}
