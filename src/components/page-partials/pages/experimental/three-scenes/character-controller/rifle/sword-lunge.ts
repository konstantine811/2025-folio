import type { RapierContext, RapierRigidBody } from "@react-three/rapier";
import { interactionGroups } from "@react-three/rapier";
import { MathUtils, type Vector3, type Vector3Like } from "three";
import type { GuidedMovement } from "../useCharacterControllerPhysics";
import { rifleRuntime as r, useRifle } from "./rifle-store";
import { TARGET_GROUP, targetOf } from "./rifle-targets";
import { swordFrame, swordTravel } from "./sword-moves";
import { CUT_TIME, isBlade } from "./weapons";

const TARGETS = interactionGroups(0, [TARGET_GROUP]);
const SCENERY = interactionGroups(0, [1]);
/** Look for a victim this far away and this far off the view, in radians. */
const SEEK = 3.5, CONE = .92;
/** Distance between the bodies at which the edge, not the hilt, lands. */
const SPACING = 1.3;
/** The most a step can stretch past the recorded one to close a gap. */
const EXTRA = .95;

const angle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const state = { serial: 0, moved: 0, stretch: 1, inertia: 0, speed: 0, x: 0, z: 0, blocked: false, body: null as RapierRigidBody | null };

export const swordSteps = () => {
  const { weapon, firing } = useRifle.getState();
  return firing && weapon === "sword" && !r.kick && !r.groundCut;
};

/** Pick the enemy for a new strike and keep turning into it until contact. */
export function aimBlade({ world, rapier }: Pick<RapierContext, "world" | "rapier">, player: Vector3Like, view: Vector3) {
  const { weapon, firing } = useRifle.getState();
  const b = r.blades;
  if (!firing || !isBlade(weapon)) {
    b.yaw = undefined;
    state.body = null;
    return;
  }
  const facing = Math.atan2(view.x, view.z);
  if (state.serial !== b.serial) {
    state.serial = b.serial;
    state.body = null;
    let best = Infinity, distance = 0;
    world.intersectionsWithShape(player, { x: 0, y: 0, z: 0, w: 1 }, new rapier.Ball(SEEK), collider => {
      const body = collider.parent();
      // Never lunge at a prop, such as an oil drum.
      if (!body || !targetOf(body.userData) || (body.userData as { prop?: boolean }).prop) return true;
      const p = body.translation(), dx = p.x - player.x, dz = p.z - player.z;
      const away = Math.hypot(dx, dz), off = Math.abs(angle(Math.atan2(dx, dz) - facing));
      const score = away * (1 + off);
      if (off > CONE || Math.abs(p.y - player.y) > 1.6 || score >= best) return true;
      const wall = world.castRay(new rapier.Ray(player, { x: dx, y: 0, z: dz }), 1, true, undefined, SCENERY);
      if (wall) return true;
      best = score;
      distance = away;
      state.body = body;
      return true;
    }, undefined, TARGETS);
    const move = b.move;
    state.moved = swordTravel(move.clip, move.start);
    const step = swordTravel(move.clip, move.hit) - state.moved;
    state.stretch = state.body ? MathUtils.clamp(distance - SPACING, 0, step + EXTRA) / Math.max(.05, step) : 1;
    state.inertia = state.body && distance < SPACING + .4 ? 0 : Math.min(4, state.speed);
    b.yaw = facing;
  }
  if (r.sinceShot < CUT_TIME) {
    if (state.body && !state.body.isValid()) state.body = null;
    const p = state.body?.translation();
    b.yaw = p ? Math.atan2(p.x - player.x, p.z - player.z) : facing;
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
    const v = state.blocked ? 0 : MathUtils.clamp((at - state.moved) * scale / dt + state.inertia, -1, 7);
    state.moved = at;
    return { vx: v * Math.sin(b.yaw), vz: v * Math.cos(b.yaw), facing: b.yaw };
  };
}
