/**
 * Where blood has landed lately, for ground that is drawn above its collider:
 * deep snow and loose sand have no body of their own, so a blood decal ends up on
 * the floor under the layer. The layer reads these marks and stains itself instead.
 * World metres; the oldest mark gives way to the newest.
 */
export const SOAK_MARKS = 64;
/** x, z, radius, strength per mark. A free slot lies far away with no strength. */
export const soakMarks = new Float32Array(SOAK_MARKS * 4);
let next = 0;

export function clearSoak() {
  for (let i = 0; i < SOAK_MARKS; i++) soakMarks.set([1e6, 1e6, 0.01, 0], i * 4);
  next = 0;
}
clearSoak();

export function soakBlood(x: number, z: number, radius: number, strength = 1) {
  soakMarks.set([x, z, Math.max(0.01, radius), strength], (next++ % SOAK_MARKS) * 4);
}
