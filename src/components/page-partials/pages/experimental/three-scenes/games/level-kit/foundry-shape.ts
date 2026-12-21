import type { Vec3 } from "./level.types";

// Decomposing a Y turn past 90° can give XYZ angles (π, π-yaw, π).
// Project local +Z onto the ground to recover the full gate heading.
export function foundryYaw([x, y]: Vec3) {
  return Math.atan2(Math.sin(y), Math.cos(y) * Math.cos(x));
}

// The gate pivot is at the front lip. Keep glass, fabric, light strips and
// small roof details out of the collision and navigation queries.
type Block = { center: Vec3; half: Vec3; yaw: number };
export const foundryColliders: Block[] = [];
function box(center: Vec3, half: Vec3, yaw = 0) {
  foundryColliders.push({ center, half, yaw });
}
box([0, -0.25, -13], [5, 0.355, 13]);
box([0, 4.86, -11.2], [5.4, 0.86, 11.6]);
box([0, 2.3, -24.3], [5, 2.5, 1.32]);
for (const side of [-1, 1]) {
  box([side * 4.9, 2.22, -11.6], [1.43, 2.46, 11.64]);
  box([side * 5.98, 2.3, -2.35], [0.87, 2.64, 2.59]);
}
// An overlapping faceted perimeter follows the circular bunker.
for (let i = 1; i <= 22; i++) {
  const yaw = (i + 0.5) * Math.PI / 12;
  const radius = i % 6 === 3 ? 20.5 : 19.95;
  box([Math.sin(yaw) * radius, 2.5, Math.cos(yaw) * radius - 23], [2.74, 3, 0.98], yaw);
}
for (let i = 0; i < 4; i++) {
  const yaw = Math.PI / 4 + i * Math.PI / 2;
  box([0, 5, -23], [7.34, 0.57, 18.1], yaw);
  box([Math.sin(yaw) * 12, 7.37, Math.cos(yaw) * 12 - 23], [0.6, 1.85, 0.73], yaw);
}
box([0, 7.51, -23], [2.7, 2.1, 2.7]);
