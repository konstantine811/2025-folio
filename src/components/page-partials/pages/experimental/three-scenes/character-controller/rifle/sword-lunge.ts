import type { RapierContext } from "@react-three/rapier";
import { interactionGroups } from "@react-three/rapier";
import { MathUtils, Vector3, type Vector3Like } from "three";
import type { GuidedMovement } from "../useCharacterControllerPhysics";
import { rifleRuntime as r, useRifle } from "./rifle-store";
import { rifleTarget, TARGET_GROUP, targetOf } from "./rifle-targets";
import { swordFrame, swordTravel } from "./sword-moves";
import { CUT_TIME, isBlade } from "./weapons";

const TARGETS = interactionGroups(0, [TARGET_GROUP]);
const SCENERY = interactionGroups(0, [1]);
/** Look for a victim this far away and this far off the view, in radians. */
const SEEK = 3.5, CONE = .92;
/** Distance between the bodies at which the edge, not the hilt, lands. */
const SPACING = 1.3, PAIR_SPACING = 1.08;
/** The same down to a body on the ground, where the edge meets the floor. */
const LOW_SPACING = 1.18;
/** The most a step can stretch past the recorded one to close a gap. */
const EXTRA = .95;

const angle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const spot = new Vector3();
const state = { serial: 0, moved: 0, stretch: 1, inertia: 0, speed: 0, x: 0, z: 0, blocked: false, prey: undefined as Prey | undefined };

export const swordSteps = () => {
  const { weapon, firing } = useRifle.getState();
  return firing && isBlade(weapon) && !r.kick && !r.groundCut;
};

type Physics = Pick<RapierContext, "world" | "rapier">;
type Prey = { distance: number; low: boolean; at: () => Vector3Like | undefined };

/** The enemy a new strike goes for: the nearest one close to the view. A
 * body on the ground gives way to an opponent who is still on their feet. */
function seek({ world, rapier }: Physics, player: Vector3Like, facing: number) {
  let best = Infinity;
  let prey: Prey | undefined;
  world.intersectionsWithShape(player, { x: 0, y: 0, z: 0, w: 1 }, new rapier.Ball(SEEK), collider => {
    const body = collider.parent();
    const id = body && targetOf(body.userData);
    // Never lunge at a prop, such as an oil drum.
    if (!body || !id || (body.userData as { prop?: boolean }).prop) return true;
    const aim = rifleTarget(id)?.aim;
    const lying = () => aim?.alive() ? aim.proneTorso?.()?.center : undefined;
    const low = !!lying();
    const at = () => {
      const torso = lying();
      return torso ? torso.getWorldPosition(spot) : body.isValid() ? body.translation() : undefined;
    };
    const p = at()!, dx = p.x - player.x, dz = p.z - player.z;
    const away = Math.hypot(dx, dz), off = Math.abs(angle(Math.atan2(dx, dz) - facing));
    // Straight below, the direction says nothing.
    const score = away * (1 + off) + (low ? .5 : 0);
    if ((off > CONE && away > .45) || Math.abs(p.y - player.y) > 1.6 || score >= best) return true;
    const wall = world.castRay(new rapier.Ray(player, { x: dx, y: 0, z: dz }), 1, true, undefined, SCENERY);
    if (wall) return true;
    best = score;
    prey = { distance: away, low, at };
    return true;
  }, undefined, TARGETS);
  return prey;
}

/** For BladeCombat: is the next strike one against a body on the ground? */
export function scanGround(physics: Physics, player: Vector3Like, view: Vector3Like) {
  const prey = seek(physics, player, Math.atan2(view.x, view.z));
  return prey?.low ? prey : undefined;
}

const DROP = 60;
/** For BladeCombat: how long the player will still fall, at the pull it falls with. */
export function measureFall({ world, rapier }: Physics, player: Vector3Like, vy: number, gravity: number, standing: number, grounded: boolean) {
  const b = r.blades;
  if (grounded) {
    b.air = undefined;
    return;
  }
  const floor = world.castRay(new rapier.Ray(player, { x: 0, y: -1, z: 0 }), DROP, true, undefined, SCENERY);
  const height = Math.max(0, (floor?.timeOfImpact ?? DROP) - standing);
  // Rising first counts too: a jump into the strike.
  b.air = (vy + Math.sqrt(vy * vy + 2 * gravity * height)) / gravity;
  if (!b.plunge || r.sinceShot >= CUT_TIME) b.drop = 0;
  b.drop = Math.max(b.drop, height);
}

/** Pick the enemy for a new strike and keep turning into it until contact. */
export function aimBlade(physics: Physics, player: Vector3Like, view: Vector3) {
  const { world, rapier } = physics;
  const { weapon, firing } = useRifle.getState();
  const b = r.blades;
  if (!firing || !isBlade(weapon)) {
    b.yaw = undefined;
    state.prey = undefined;
    return;
  }
  const facing = Math.atan2(view.x, view.z);
  if (state.serial !== b.serial) {
    state.serial = b.serial;
    const prey = state.prey = seek(physics, player, facing);
    const move = b.move;
    state.moved = swordTravel(move.clip, move.start);
    const step = swordTravel(move.clip, move.hit) - state.moved;
    const spacing = b.low ? LOW_SPACING : weapon === "dual" ? PAIR_SPACING : SPACING;
    // Too close to a body on the ground, step back to bring the edge onto it.
    state.stretch = prey ? MathUtils.clamp(prey.distance - spacing, b.low ? -.55 : 0, step + EXTRA) / Math.max(.05, step) : 1;
    state.inertia = prey && prey.distance < spacing + .4 ? 0 : Math.min(4, state.speed);
    b.yaw = facing;
  }
  if (r.sinceShot < CUT_TIME) {
    const p = state.prey?.at();
    if (!p) state.prey = undefined;
    // Hold the heading once the body is under the feet.
    if (!p || Math.hypot(p.x - player.x, p.z - player.z) > .3) b.yaw = p ? Math.atan2(p.x - player.x, p.z - player.z) : facing;
  }
  // A committed step must not carry the player over an edge.
  const ahead = { x: player.x + .55 * Math.sin(b.yaw!), y: player.y, z: player.z + .55 * Math.cos(b.yaw!) };
  state.blocked = !world.castRay(new rapier.Ray(ahead, { x: 0, y: -1, z: 0 }), 2.2, true, undefined, SCENERY);
}

/** Physics repeats the pelvis travel of the recording, so the feet stay
 * where the actor put them. Walking takes over during the recovery. */
export function swordDrive(fallback: GuidedMovement, walking: () => boolean): GuidedMovement {
  return (p, yaw, grounded, dt) => {
    const guided = fallback(p, yaw, grounded, dt);
    const b = r.blades;
    // In the air gravity owns the travel. The step goes on from the landing.
    if (!grounded && swordSteps() && state.serial === b.serial) state.moved = swordTravel(b.move.clip, swordFrame(b.move, r.sinceShot, b.flow));
    if (guided || !swordSteps() || b.yaw === undefined || !grounded || state.serial !== b.serial
      || (r.sinceShot > .78 && !b.flowing && walking())) {
      state.speed = Math.hypot(p.x - state.x, p.z - state.z) / dt;
      if (!(state.speed < 12)) state.speed = 0;
      state.x = p.x;
      state.z = p.z;
      return guided;
    }
    state.speed = 0;
    state.x = p.x;
    state.z = p.z;
    const move = b.move;
    const at = swordTravel(move.clip, swordFrame(move, r.sinceShot, b.flow));
    const scale = r.sinceShot > CUT_TIME ? Math.min(1, state.stretch) : state.stretch;
    state.inertia *= Math.exp(-7 * dt);
    const v = state.blocked ? 0 : MathUtils.clamp((at - state.moved) * scale / dt + state.inertia, -1.6, 7);
    state.moved = at;
    return { vx: v * Math.sin(b.yaw), vz: v * Math.cos(b.yaw), facing: b.yaw };
  };
}
