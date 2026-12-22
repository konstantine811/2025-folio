import type { Dot } from "./skill-volume";

const { sin, cos, PI, hypot } = Math;
const height = 1.025, radius = .205, twist = 2.36 * PI;
const length = hypot(height, radius * twist);

// Two ribbons on one cylinder, sampled across the pitch of the helix.
// Projecting the width onto both axes keeps the spacing even at the turns.
export function helixPoints(dot: Dot) {
  const steps = Math.ceil(length / .025);
  for (const phase of [0, PI]) {
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      for (let j = -3; j <= 3; j++) {
        const across = j * .024;
        const angle = phase + twist * t - across * height / (radius * length);
        const y = (t - .5) * height + across * radius * twist / length;
        const r = radius - .0017 * j * j;
        dot([r * cos(angle), y, r * sin(angle)], .88 + .12 * cos(j * .8 - .7), 3.25);
      }
    }
  }
  // The sparse rungs sit below the brighter ribbons.
  for (let i = 0; i < 13; i++) {
    const t = (i + .5) / 13;
    for (let j = -7; j <= 7; j++) {
      const r = j * radius / 8;
      dot([r * cos(twist * t), (t - .5) * height, r * sin(twist * t)], .66, 2.7);
    }
  }
}
