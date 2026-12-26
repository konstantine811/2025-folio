import type { Ray, World } from "@dimforge/rapier3d-compat";
import { Vector3, type Vector3Like } from "three";
import { livingTargets, targetOf, type TargetHit } from "./rifle-targets";
import { SAW_ATTACKS, WEAPONS } from "./weapons";

const up = new Vector3(0, 1, 0);

/** Start a push kick only under crowd pressure. On contact, recheck
 * the same opponent even if the other enemies have since moved away. */
export function crowdKick(world: World, ray: Ray, filter: number, player: Vector3Like,
  facing: Vector3, locked?: string) {
  const origin = new Vector3().copy(player);
  const forward = facing.clone().setY(0).normalize();
  let count = 0, best = Infinity;
  let choice: { target: string; push: () => void } | undefined;
  for (const [target, { aim }] of livingTargets()) {
    if ((locked && target !== locked) || !aim?.kick || !aim.alive() || !aim.canKick?.()) continue;
    const dir = aim.feet.clone().sub(origin);
    const distance = Math.hypot(dir.x, dir.z);
    if (distance > 2.65 || distance < 0.05 || Math.abs(dir.y + 1.1) > 0.62) continue;
    dir.y += 1.08;
    const length = dir.length();
    ray.origin = origin;
    ray.dir = dir.normalize();
    if (world.castRay(ray, length, true, undefined, filter, undefined, undefined,
      collider => targetOf(collider.parent()?.userData) !== target)) continue;
    count++;
    dir.setY(0).normalize();
    const dot = dir.dot(forward);
    const score = distance + 2 * (1 - dot);
    if (distance > 1.65 || dot < 0.85 || score >= best) continue;
    best = score;
    const kick = aim.kick;
    choice = { target, push: () => kick(dir) };
  }
  return locked || count >= 2 ? choice : undefined;
}

/** A crawler can be directly below the reticle. Use its actual spine,
 * independently of camera height and the height of its physics capsule.
 * Recheck the same opponent on contact so a dodge or a wall stops the cut. */
export function groundSawTarget(world: World, ray: Ray, filter: number, player: Vector3Like,
  facing: Vector3, locked?: string) {
  if (facing.y > 0.45) return;
  const origin = new Vector3().copy(player);
  const forward = facing.clone().setY(0).normalize();
  let best = Infinity;
  let choice: (TargetHit & { target: string; damage: number }) | undefined;
  for (const [target, { aim }] of livingTargets()) {
    if ((locked && target !== locked) || !aim?.proneTorso || !aim.alive()) continue;
    const torso = aim.proneTorso();
    if (!torso) continue;
    const bone = torso.center;
    const point = bone.getWorldPosition(new Vector3());
    // At the limit of arm extension, slide the contact along the trunk
    // towards the nearer shoulder or hip instead of cutting empty air.
    const distance = Math.hypot(point.x - player.x, point.z - player.z);
    if (distance > 1.15) {
      const near = point.clone();
      let shortest = distance;
      const candidate = new Vector3();
      for (const part of torso.ends) {
        part.getWorldPosition(candidate);
        const gap = Math.hypot(candidate.x - player.x, candidate.z - player.z);
        if (gap < shortest) {
          shortest = gap;
          near.copy(candidate);
        }
      }
      if (shortest < distance) point.lerp(near, Math.min(1, (distance - 1.15) / (distance - shortest)));
    }
    const dir = point.clone().sub(origin);
    const radius = Math.hypot(dir.x, dir.z);
    const along = dir.dot(forward);
    if (radius > 1.34 || along < 0.74 * radius || dir.y > 0.12 || dir.y < -1.5) continue;
    const score = radius + 1.5 * (radius - along);
    if (score >= best) continue;
    const reach = dir.length();
    ray.origin = origin;
    ray.dir = dir.normalize();
    if (world.castRay(ray, reach, true, undefined, filter, undefined, undefined,
      collider => targetOf(collider.parent()?.userData) !== target)) continue;
    const normal = dir.clone().negate();
    choice = { saw: true, target, point, dir, normal, damage: WEAPONS.saw.damage,
      contact: { point, normal, bone } };
    best = score;
  }
  return choice;
}

/** Everybody on the ground under a long blade that comes down in front of the
 * player. A plain cut takes the nearest one, a slam all of them. */
export function groundBladeTargets(world: World, ray: Ray, filter: number, player: Vector3Like, facing: Vector3, slam: boolean) {
  const forward = facing.clone().setY(0).normalize();
  const width = slam ? 0.75 : 0.5;
  const hits: (TargetHit & { target: string; gap: number })[] = [];
  const at = new Vector3();
  for (const [target, { aim }] of livingTargets()) {
    const torso = aim?.alive() ? aim.proneTorso?.() : undefined;
    if (!torso) continue;
    let gap = width;
    let hit: (typeof hits)[number] | undefined;
    for (const bone of [torso.center, ...torso.ends]) {
      bone.getWorldPosition(at);
      const x = at.x - player.x, z = at.z - player.z, drop = at.y - player.y;
      const along = x * forward.x + z * forward.z;
      // The edge lies on the floor between the hilt and the tip.
      const away = Math.hypot(x * forward.z - z * forward.x, along - Math.max(0.35, Math.min(2, along)));
      if (away >= gap || drop > 0.2 || drop < -1.6) continue;
      const dir = at.clone().sub(player);
      const reach = dir.length();
      ray.origin = player;
      ray.dir = dir.normalize();
      if (world.castRay(ray, reach, true, undefined, filter, undefined, undefined,
        collider => !targetOf(collider.parent()?.userData))) continue;
      gap = away;
      const point = at.clone();
      const blow = forward.clone().multiplyScalar(0.3).setY(-1).normalize();
      const normal = blow.clone().negate();
      hit = { target, gap, point, dir: blow, normal, saw: slam, contact: { point, normal, bone } };
    }
    if (hit) hits.push(hit);
  }
  hits.sort((a, b) => a.gap - b.gap);
  return slam ? hits : hits.slice(0, 1);
}

/** Sample the blade arc from the player's chest. A wall or a nearer
 * opponent blocks that ray. Only one opponent can take damage per cut. */
export function sawContact(world: World, ray: Ray, filter: number, player: Vector3Like, facing: Vector3, camera?: Vector3, attack = 0, groundTarget?: string) {
  if (groundTarget) return groundSawTarget(world, ray, filter, player, facing, groundTarget);
  const origin = new Vector3().copy(player);
  origin.y += 0.22;
  const forward = facing.clone().setY(0).normalize();
  const arc = SAW_ATTACKS[attack].arc;
  let distance = 1.95;
  let contact: (TargetHit & { target: string; damage: number }) | undefined;
  // Resolve the crosshair against actual skin first. A reaching arm can
  // extend well outside the movement capsule. Check reach and cover from
  // the player as well, since the camera can see around a corner.
  if (camera) {
    const depth = new Vector3().subVectors(origin, camera).dot(facing);
    const through = camera.clone().addScaledVector(facing, depth + 0.8);
    const across = new Vector3().crossVectors(up, forward).multiplyScalar(0.05);
    for (const [target, { aim }] of livingTargets()) {
      if (!aim || !aim.alive() || aim.feet.distanceToSquared(origin) > 16) continue;
      // Sample the width of the bar as well as its centre. Thin shins
      // and open robot frames can leave a small gap under the reticle.
      const hit = aim.surface.locate(through, facing, true)
        ?? aim.surface.locate(through.clone().add(across), facing, true)
        ?? aim.surface.locate(through.clone().sub(across), facing, true);
      if (!hit) continue;
      const dir = hit.point.clone().sub(origin);
      const horizontal = Math.hypot(dir.x, dir.z);
      if (horizontal > 1.95 || dir.dot(forward) < horizontal * Math.cos(arc + 0.23) || dir.length() > 2.28) continue;
      const reach = dir.length();
      ray.origin = origin;
      ray.dir = dir.normalize();
      const obstacle = world.castRay(ray, reach, true, undefined, filter, undefined, undefined,
        collider => targetOf(collider.parent()?.userData) !== target);
      if (obstacle) continue;
      if (!contact || hit.point.distanceToSquared(camera) < contact.point.distanceToSquared(camera)) {
        contact = { saw: true, contact: hit, point: hit.point, normal: hit.normal,
          dir, target, damage: WEAPONS.saw.damage };
      }
    }
    if (contact) return contact;
  }
  const prone = groundSawTarget(world, ray, filter, player, facing);
  if (prone) return prone;
  for (const angle of [0, -arc / 3, arc / 3, -2 * arc / 3, 2 * arc / 3, -arc, arc]) {
    const dir = forward.clone().applyAxisAngle(up, angle);
    dir.y = Math.max(-0.85, Math.min(0.42, facing.y));
    dir.normalize();
    ray.origin = origin;
    ray.dir = dir;
    const hit = world.castRayAndGetNormal(ray, distance, true, undefined, filter);
    const target = hit && targetOf(hit.collider.parent()?.userData);
    if (!hit || !target) continue;
    distance = hit.timeOfImpact;
    contact = { saw: true, point: origin.clone().addScaledVector(dir, distance),
      normal: new Vector3().copy(hit.normal), dir, target, damage: WEAPONS.saw.damage };
  }
  return contact;
}
