import { MathUtils, type Camera, type Object3D, type Vector3, type Vector4 } from "three";
import type { Chapter } from "./portfolio-route";
import type { DeckAudio } from "../audio/deck-audio";
import type { Album } from "./keepsakes";

// Distances are in metres, positive towards the window (world −Z).
// Start in the glazed gallery. The full hall is still accessible in Play.
export const SEAT = 25.2;
export const CAMERA_DISTANCE = 10.2;
export const CAMERA_FOV = 30;
// The deck is 74 m long. The sky is drawn at the windows, so the depth
// buffer only needs to resolve the ship and its millimetre-scale trim.
export const CAMERA_NEAR = .15;
export const CAMERA_FAR = 100;
export const SCALE = 0.92;
export const START = SEAT + 0.545 * SCALE; // root travel of StandUp
export const END = 47.81;
export const LIFT = 2.05; // virtual scroll distance for standing up
export const TOTAL = LIFT + END - START;
export const APPROACH = .22;
export const SYMBOL_HEIGHT = .85;
const turn = .30; // half of the clear space between two projections
const firstChapter = LIFT + .45;
const introEnd = firstChapter + turn; // first projector starts here
export const MAX_LEAD = 3.5;
// Keep the relaxed SadWalking cadence independent of wheel and swipe distance.
export const WALK_SPEED = .88;
const standSpeed = LIFT / 1.95;
const revealDistance = .4;
export const WHEEL_PX_PER_METRE = 84;
export const TOUCH_PX_PER_METRE = 52;
// End a whole number of SadWalking cycles with the right foot planted.
const walkDistance = END - START;
export const WALK_CYCLE = walkDistance / Math.round(walkDistance / 1.16);
const lastStep = .16;

export type Station = {
  module: Chapter & { id: string };
  from: number;
  to: number;
  x: number;
  distance: number;
  side: number;
};
export type Journey = {
  arc: Vector4;
  album?: Album;
  audio?: DeckAudio;
  progress: number;
  target: number;
  speed: number;
  stations: Station[];
};

// Shared support heights for PIK, cable particles and contact shadows.
// The player and IK query the original collision mesh.
export function deckHeight(z: number, x = 0) {
  if (z < -46.25 && Math.abs(x) > 4.32) return z < -46.56 ? .28 : .142;
  if (z < 10.56) return 0;
  if (z < 10.94) return 0.16;
  if (z < 11.32) return 0.32;
  if (z < 17.87 || z > 21.36) return 0.48;
  const side = Math.abs(x);
  if (z >= 19.15 && side < 1.78) return 1.08;
  if (z >= 18.73 && side < 1.99) return 0.93;
  if (z >= 18.30 && side < 2.2) return 0.78;
  return side < 2.41 ? 0.63 : 0.48;
}

// Position the cloned deck before building collision shapes. Keep the seat,
// the pilot and the guide's path in the same coordinate system.
export function placeStations(deck: Object3D, chapters: Chapter[]): Station[] {
  deck.getObjectByName("ObservationChair")!.position.z = -SEAT;
  deck.getObjectByName("WalkStart")!.position.z = -START;
  let cursor = firstChapter;
  return chapters.map((chapter, index) => {
    const id = String(index + 1).padStart(2, "0");
    const anchor = deck.getObjectByName("Hologram_" + id)!.position;
    const x = anchor.x;
    const from = cursor + turn;
    cursor += chapter.metres;
    const to = cursor - turn;
    const distance = START + (from + to) / 2 - LIFT + APPROACH;
    anchor.z = -distance;
    return { module: { ...chapter, id }, x, side: Math.sign(x), distance, from, to };
  });
}

export function stopAt({ from, to }: Station) {
  return (from + to) / 2;
}

// A single reversible envelope for both the DOM and the 3D projector.
// It follows actual travel, including jumps and reversals, never queued input.
export function projectionAmount({ from, to }: Station, progress: number) {
  return MathUtils.smoothstep(Math.min(progress - from, to - progress), 0, revealDistance);
}

// The title and the StandUp clip share one reversible playhead.
function standProgress(progress: number) {
  return MathUtils.clamp(progress / LIFT, 0, 1);
}

export function introFrame(progress: number) {
  return {
    reveal: standProgress(progress),
    // Keep the complete text visible as the pilot takes his first step.
    opacity: 1 - MathUtils.smoothstep(progress, introEnd - revealDistance, introEnd),
  };
}

export function tourStage(stations: Station[], progress: number) {
  if (progress >= TOTAL) return stations.length + 1;
  if (progress < introEnd) return -1;
  return stations.findIndex(s => projectionAmount(s, progress) > 0) + 1;
}

// A flick cannot queue the rest of the hall. Reversing direction cancels
// outstanding travel first, even while the trackpad is still sending inertia.
export function scrollBy(trip: Journey, metres: number) {
  const queued = trip.target - trip.progress;
  const next = (metres * queued < 0 ? 0 : queued) + metres;
  trip.target = MathUtils.clamp(trip.progress + MathUtils.clamp(next, -MAX_LEAD, MAX_LEAD), 0, TOTAL);
}

// Keep the pilot near the centre on wide screens. On a phone, turn in a
// little further to leave room for the heading above each projection.
export function tourFraming(stations: Station[], progress: number, aspect: number) {
  const halfWidth = Math.max(.365, Math.tan(MathUtils.degToRad(CAMERA_FOV / 2)) * aspect);
  const offset = Math.atan((.2 + .24 * MathUtils.smoothstep(aspect, .68, 1.6)) * halfWidth);
  // Keep the Demo Scene sightline down the aisle until the pilot is upright.
  let yaw = 0;
  let focus = 0;
  for (const stop of stations) {
    const start = stop.from - turn, end = stop.to + turn;
    const weight = MathUtils.smoothstep(progress, Math.max(LIFT, start - .66), start + .66)
      - MathUtils.smoothstep(progress, end - .66, end + .66);
    if (weight === 0) continue;
    const ahead = APPROACH + stopAt(stop) - MathUtils.clamp(progress, stop.from, stop.to);
    const bearing = Math.atan2(Math.abs(stop.x), CAMERA_DISTANCE + ahead);
    const angle = Math.max(0, bearing - offset);
    yaw += stop.side * weight * angle;
    focus += weight;
  }
  return {
    x: (CAMERA_DISTANCE + .8) * Math.tan(yaw),
    y: 1.35 + .25 * focus,
    fov: Math.max(CAMERA_FOV, MathUtils.radToDeg(2 * Math.atan(.365 / aspect))),
  };
}

// Project the symbol's centre and an upper edge through the current lens.
// The DOM uses CSS pixels even when the drawing buffer has a different DPR.
export function captionAnchor(
  station: Station, camera: Camera, width: number, height: number, padHeight: number, point: Vector3,
) {
  camera.updateMatrixWorld();
  const centre = padHeight + SYMBOL_HEIGHT;
  point.set(station.x, centre, -station.distance).project(camera);
  const x = (1 + point.x) * width / 2;
  const y = (1 - point.y) * height / 2;
  point.set(station.x, centre + .62, -station.distance).project(camera);
  const radius = y - (1 - point.y) * height / 2;
  return { x, y, radius };
}

export function advance(trip: Journey, delta: number) {
  const gap = trip.target - trip.progress;
  if (gap === 0 || delta <= 0) return;
  const dt = Math.min(delta, 0.08);
  let cruise = MathUtils.lerp(standSpeed, WALK_SPEED, MathUtils.smoothstep(trip.progress, LIFT - .42, LIFT));
  // Keep the final braking independent of the queued scroll distance.
  if (gap > 0) cruise = Math.min(cruise, Math.sqrt(3 * (TOTAL - trip.progress)));
  const brake = Math.min(cruise, Math.sqrt(7 * Math.abs(gap)));
  trip.speed = Math.min(brake, trip.speed + 5.2 * dt);
  const step = trip.speed * dt;
  if (Math.abs(gap) <= step) {
    trip.progress = trip.target;
    trip.speed = 0;
  } else {
    trip.progress += Math.sign(gap) * step;
  }
}

export function pose(progress: number) {
  const rise = standProgress(progress);
  const travel = Math.max(0, progress - LIFT);
  const blend = MathUtils.smoothstep(progress, LIFT - 0.42, LIFT);
  const closing = MathUtils.clamp(1 - (TOTAL - progress) / lastStep, 0, 1);
  const rest = closing * closing;
  // Keep the support foot fixed during the blend to Idle. The walk clip
  // contributes (1 - rest) of its remaining stride to the final pose.
  const stride = closing > 0 ? walkDistance - lastStep / (1 + closing) : travel;
  // StandUp already translates the hips. Only add its travel as its weight fades.
  const root = SEAT + (START - SEAT) * blend + travel;
  return { rise, blend, rest, root, stride };
}
