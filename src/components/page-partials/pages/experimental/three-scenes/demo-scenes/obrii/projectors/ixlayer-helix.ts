type Dot = (point: [number, number, number], light: number, size: number, role?: number) => void;
const { sin, cos, PI } = Math;
const height = 1.075;
const radius = .181;
const twist = 2 * PI * 1.14;
const length = Math.hypot(height, radius * twist);

export function helixPoints(dot: Dot) {
  for (const phase of [0, PI]) {
    // Sweep a circular cross-section perpendicular to the strand. Stagger
    // consecutive rings so the beads nest together along the curve.
    for (let i = 0; i <= 148; i++) {
      const t = i / 148;
      const angle = twist * t + phase;
      for (let j = 0; j < 5; j++) {
        const a = (j + .5 * (i % 2)) * 2 * PI / 5;
        const r = radius + .016 * cos(a);
        const b = .016 * sin(a) / length;
        dot([
          r * cos(angle) - b * height * sin(angle),
          (t - .5) * height - b * radius * twist,
          r * sin(angle) + b * height * cos(angle),
        ], .81 + .17 * cos(a - .63), 2.95);
      }
    }

    // Loose filaments peel off and curl back into the two outer edges.
    for (let i = 0; i < 9; i++) {
      const seed = i * 2.4 + phase;
      for (let j = 0; j < 34; j++) {
        const u = j / 33;
        const lift = sin(PI * u);
        const t = (i + .5) / 9 + (u - .5) * .104 + .026 * lift * cos(seed + u * 5);
        const angle = twist * t + phase + .45 * lift * sin(5 * u + seed);
        const r = radius + .022 + lift * (.088 + .042 * cos(seed) + .017 * sin(j * 13 + seed));
        const x = r * cos(angle), y = (t - .5) * height, z = r * sin(angle);
        dot([x, y, z], .8 + .2 * cos(j * 3.7), 1.35 + .5 * sin(j * 8), 2);
        if (j % 5 === 0) {
          const a = seed + j * 1.37;
          dot([x + .036 * cos(a), y + .026 * sin(a), z + .032 * sin(a * 5)], 1, 1.25, 2);
        }
      }
    }
  }

  // Recess the bridges into the tubes, with a bright joint at either end.
  for (let i = 0; i < 16; i++) {
    const t = (i + .5) / 16;
    for (let j = -9; j <= 9; j++) {
      const r = j * radius / 10;
      const joint = Math.abs(j) === 9;
      dot([r * cos(twist * t), (t - .5) * height, r * sin(twist * t)], joint ? .96 : .72, joint ? 3.35 : 2.55, 1);
    }
  }

  // Emit the soft light last so its transparent edge never occludes the beads.
  for (const phase of [0, PI]) {
    for (let i = 0; i < 32; i++) {
      const t = (i + .5) / 32;
      const angle = twist * t + phase;
      dot([radius * cos(angle), (t - .5) * height, radius * sin(angle)], 1, 4, 3);
    }
  }
}
