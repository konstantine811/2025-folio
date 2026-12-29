import type { Ray, World } from "@dimforge/rapier3d-compat";
import { Quaternion, Vector3, type Group, type Object3D, type Vector3Like } from "three";
import { setBoneWorldQuaternion } from "../character-animation/ik-utils";
import { rifleTarget, targetOf } from "./rifle-targets";
import { bladeMove, rifleRuntime, useRifle } from "./rifle-store";
import { buildSawMotion, KICK_URL } from "./saw-motion";
import { stance } from "../stance/stance";
import { CUT_TIME, isBlade, READY_SAW, SAW_PERIOD, swordWeight, type SawPose } from "./weapons";

export const KICK_URLS = [KICK_URL];
const SECONDS = 0.72, COOLDOWN = 1.05;
/** A press this early before the boot is ready again still counts. */
const BUFFER = 0.3;
/** Share of the pelvis turn that the chest does not follow, so a gun stays on target. */
const STEADY = 0.65;
const POSE: SawPose = { ...READY_SAW, kick: "push" };

/** The push kick with a gun or with empty hands. It owns only the legs, so
 * aiming, firing and reloading go on. Melee weapons kick on their own clock. */
export const boot = {
  /** in clip time, like a melee swing */
  time: Infinity,
  cooldown: 0,
  serial: 0,
  /** the boot lands in this frame */
  hit: false,
  queued: false,
  weight: () => swordWeight(boot.time, POSE),
  reset() {
    Object.assign(boot, { time: Infinity, cooldown: 0, hit: false, queued: false });
    if (useRifle.getState().kicking) useRifle.setState({ kicking: false });
  },
  step(dt: number) {
    boot.cooldown = Math.max(0, boot.cooldown - dt);
    if (boot.queued && !boot.cooldown) {
      Object.assign(boot, { time: 0, cooldown: COOLDOWN, queued: false });
      boot.serial++;
      useRifle.setState({ kicking: true });
      return;
    }
    if (boot.time >= SAW_PERIOD) return;
    const before = boot.time;
    boot.time += dt * SAW_PERIOD / SECONDS;
    if (before < CUT_TIME && boot.time >= CUT_TIME) {
      // Show the contact pose even if a slow frame crossed it.
      boot.time = CUT_TIME;
      boot.hit = true;
    }
    if (boot.time >= SAW_PERIOD) {
      boot.time = Infinity;
      useRifle.setState({ kicking: false });
    }
  },
};

/** V: push an enemy away with whatever is in the hands. */
export function pressKick() {
  const { armed, equipping, weapon } = useRifle.getState();
  // The legs are folded: the first press gets the body up.
  if (stance.low) return stance.stand();
  if (boot.time < SAW_PERIOD) return;
  if (armed && !equipping && isBlade(weapon)) bladeMove("kick");
  else if (armed && !equipping && weapon === "saw") rifleRuntime.push = true;
  else if (boot.cooldown <= BUFFER) boot.queued = true;
}

const up = new Vector3(0, 1, 0);

/** Push the first body in front of the boot. Scenery stops the ray. */
export function kickContact(world: World, ray: Ray, filter: number, player: Vector3Like, facing: Vector3) {
  const forward = facing.clone().setY(0).normalize();
  const dir = new Vector3();
  ray.origin = { x: player.x, y: player.y + 0.06, z: player.z };
  // Seek the centre first.
  for (let i = 0; i < 16; i++) {
    dir.copy(forward).applyAxisAngle(up, Math.ceil(i / 2) * (i % 2 ? 1 : -1) * 0.0575);
    ray.dir = dir;
    const hit = world.castRay(ray, 1.56, true, undefined, filter);
    const target = hit && targetOf(hit.collider.parent()?.userData);
    const victim = target ? rifleTarget(target) : undefined;
    if (!victim) continue;
    if (victim.shove?.(dir.clone())) return target;
    if (victim.aim?.kick && victim.aim.canKick?.()) {
      victim.aim.kick(dir.clone());
      return target;
    }
  }
}

/** Lay the recorded kick over the legs and pelvis of any pose. */
export function buildBootMotion(asset: Object3D, sources: Group[]) {
  const legs = buildSawMotion(asset, sources, true, true);
  const spine = asset.getObjectByName("mixamorigSpine");
  const before = new Quaternion(), after = new Quaternion();
  return (dt: number) => {
    spine?.getWorldQuaternion(before);
    legs(dt, boot.time, 1, 0, 0, false, POSE);
    if (spine) setBoneWorldQuaternion(spine, spine.getWorldQuaternion(after).slerp(before, STEADY));
  };
}
