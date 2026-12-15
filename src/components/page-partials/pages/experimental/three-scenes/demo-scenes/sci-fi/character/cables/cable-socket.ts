import { Vector3, type Matrix4 } from "three";
import type { RopePoint } from "./cable-rope-state";

export const SOCKET_PINS = 1;
export const EXIT_LENGTH = .15;
const axis = new Vector3();
const midpoint = new Vector3();

export function pinCableSocket(port: RopePoint, matrix: Matrix4) {
  port.current.setFromMatrixPosition(matrix);
  port.previous.copy(port.current);
}

// Spread the jackets with a small load, without steering the first free
// particle back to a position relative to the helmet.
export function swayCableExit(
  point: RopePoint, matrix: Matrix4, lane: number, spread: number, time: number, dt: number,
) {
  const side = lane * spread * 320 + 4 * Math.sin(time * 2.1 + lane * .41);
  const back = 14 + 6 * Math.sin(time * 2.8 + lane * .85);
  point.current.addScaledVector(axis.setFromMatrixColumn(matrix, 0), side * dt * dt);
  point.current.addScaledVector(axis.setFromMatrixColumn(matrix, 2), -back * dt * dt);
}

// Relax sharp bends towards the line between neighbours. Project the
// result outwards from the socket so tension cannot stretch the taper.
export function solveCableExit(points: RopePoint[], length: number) {
  for (let i = 1; i <= 4 && i + 1 < points.length; i++) {
    const prev = points[i - 1].current, p = points[i].current;
    const rest = i === 1 ? EXIT_LENGTH : length;
    midpoint.lerpVectors(prev, points[i + 1].current, rest / (rest + length));
    const offset = p.distanceTo(midpoint);
    if (offset > .012) p.lerp(midpoint, (1 - .012 / offset) * (5 - i) * .1);
    p.sub(prev).clampLength(0, rest + .004 * (i - 1)).add(prev);
  }
}
