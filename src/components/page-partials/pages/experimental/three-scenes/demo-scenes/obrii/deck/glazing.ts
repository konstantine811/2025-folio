import type { Camera } from "@react-three/fiber";
import { Box3, BufferGeometry, Euler, Float32BufferAttribute, Matrix4, Quaternion, Ray, Vector3 } from "three";

// Distances from the aft doors, in metres. The final gallery bay is wider.
const bays = [16.8, 22.4, 28, 33.6, 39.2, 45.54];
const bridge = bays[bays.length - 1];
const bow = 50.08;
const galleryX = 7.49;
const bridgeX = 8.27;
const bowWidth = 17.2;

type XYZ = [number, number, number];
type Barrier = { position: XYZ; half: XYZ; quaternion?: Quaternion };
// The pilot stops at the sill. The camera can use the space above it up to
// the actual glass. Extend the limits vertically for steep orbits and jumps.
// Keep the boxes finite so a parallel ray cannot intersect them at infinity.
const extent = 2 * bow;
const cameraWalls = [
  new Box3(new Vector3(-extent, -extent, -extent), new Vector3(extent, extent, -bow)),
];
export const glassColliders: Barrier[] = [
  { position: [0, 2.2, -49.94], half: [8.4, 2.2, .06] },
];
for (const sign of [-1, 1]) {
  for (const [x, start, end] of [[galleryX, bays[0], bridge], [bridgeX, bridge, bow]]) {
    cameraWalls.push(new Box3(
      new Vector3(sign < 0 ? -extent : x, -extent, -end),
      new Vector3(sign < 0 ? -x : extent, extent, -start),
    ));
    glassColliders.push({
      position: [sign * x, 2.2, -(start + end) / 2],
      half: [.05, 2.2, (end - start) / 2],
    });
  }
}

// The two sections of Hull project inside the bridge glazing.
// Fit a tilted box to each section's upper inboard edge, measured in deck.glb.
function podSection(start: Vector3, end: Vector3): Required<Barrier> {
  const { x, y, z } = end.clone().sub(start);
  const quaternion = new Quaternion().setFromEuler(new Euler(
    Math.atan2(y, Math.hypot(x, z)), Math.atan2(-x, -z), 0, "YXZ",
  ));
  const half: XYZ = [.52, .96, start.distanceTo(end) / 2 + .025];
  const offset = new Vector3(Math.sign(start.x) * half[0], -half[1], 0).applyQuaternion(quaternion);
  const position = start.clone().lerp(end, .5).add(offset).toArray();
  return { position, half, quaternion };
}

export const bridgePods = [-1, 1].flatMap(s => {
  const aft = new Vector3(s * 7.8713, 1.8264, -bridge);
  const seam = new Vector3(s * 7.891, 1.289, -47.701);
  const tip = new Vector3(s * 7.435, .847, -50.659);
  return [podSection(aft, seam), podSection(seam, tip)];
});
export const deckBarriers = [...glassColliders, ...bridgePods];

const podBounds = bridgePods.map(({ position, half, quaternion }) => ({
  inverse: new Matrix4().makeRotationFromQuaternion(quaternion).setPosition(...position).invert(),
  bounds: new Box3(new Vector3(...half).negate(), new Vector3(...half)),
}));
const localOrbit = new Ray();
const orbit = new Ray();
const expanded = new Box3();
const hit = new Vector3();

// A ball at the centre of the near plane enclosing both the eye and all
// four corners. Re-evaluate after FOV changes and viewport rotation.
export function cameraClearance({ near, projectionMatrix }: Camera) {
  const m = projectionMatrix.elements;
  return near * Math.max(1, Math.hypot(1 / m[0], 1 / m[5])) + .01;
}

export function constrainWindowCamera(camera: Camera, target: Vector3, margin = cameraClearance(camera), position = camera.position) {
  const { near } = camera;
  if (position.z > -bow + margin && Math.max(Math.abs(position.x), Math.abs(target.x)) < galleryX - margin) return;

  orbit.origin.copy(target);
  orbit.direction.subVectors(position, target);
  const distance = orbit.direction.length();
  if (distance <= near) return;
  orbit.direction.divideScalar(distance);
  let limit = distance;
  for (const wall of cameraWalls) {
    expanded.copy(wall).expandByScalar(margin);
    if (orbit.intersectBox(expanded, hit)) {
      limit = Math.min(limit, target.distanceTo(hit) + near);
    }
  }
  if (Math.min(position.z, target.z) < -bridge + margin) {
    for (const { inverse, bounds } of podBounds) {
      localOrbit.copy(orbit).applyMatrix4(inverse);
      expanded.copy(bounds).expandByScalar(margin);
      if (localOrbit.intersectBox(expanded, hit)) {
        limit = Math.min(limit, localOrbit.origin.distanceTo(hit) + near);
      }
    }
  }
  if (limit < distance) orbit.at(limit, position);
}

// One opaque draw. UVs are centred, in metres, so that glass wear has the
// same scale on the bow and side panes. The frame hides the outer overlap.
export function observationGeometry() {
  const position: number[] = [], normal: number[] = [], uv: number[] = [];
  const span: number[] = [], indices: number[] = [];
  function pane(x: number, y: number, distance: number, width: number, height: number) {
    const side = Math.sign(x);
    const index = position.length / 3;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const a = u * width / 2, b = v * height / 2;
      position.push(side ? x : a, y + b, -distance + a * side);
      normal.push(-side, 0, side ? 0 : 1);
      uv.push(a, b);
      span.push(width / 2, height / 2);
    }
    indices.push(index, index + 1, index + 2, index, index + 2, index + 3);
  }
  pane(0, 2.1, bow, bowWidth, 4.4);
  for (const sign of [-1, 1]) {
    for (let i = 1; i < bays.length; i++) {
      const start = bays[i - 1], end = bays[i];
      pane(sign * galleryX, 2.203, (start + end) / 2, end - start, 3.006);
    }
    pane(sign * bridgeX, 2.1, (bridge + bow) / 2, bow - bridge, 4.4);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normal, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geometry.setAttribute("span", new Float32BufferAttribute(span, 2));
  geometry.setIndex(indices);
  return geometry;
}
