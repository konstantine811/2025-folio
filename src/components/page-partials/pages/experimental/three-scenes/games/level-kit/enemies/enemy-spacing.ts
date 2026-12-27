import { MathUtils, Vector3, type Vector3Like } from "three";
import type { EnemyBrain } from "./enemy-brain";
import type { StalkerBrain } from "./stalker-brain";
import type { Encounter } from "./level-combat";

type Actor = EnemyBrain | StalkerBrain;
type Step = (p: Vector3, dx: number, dz: number, out: Vector3) => boolean;
type Roster = Pick<Encounter, "guards" | "hunters">;

// Shoulder clearance is wider than the rifle hit capsules. Keep the latter
// independent so shots through the gap between two hunters still miss.
const radius = (a: Actor) => "motion" in a ? 0.59 * a.size : 0.42;
const height = (a: Actor) => "motion" in a ? 2.62 * a.size : 2.26;
/** On the backs of the others: it takes no room on the floor. */
const above = (a: Actor) => "motion" in a && a.climbing;
const destination = (a: Actor) => "motion" in a ? a.jumpTarget : a.position;

// Offset from the closest point of a reserved path, projected onto the floor.
function offset(p: Vector3, a: Vector3, b: Vector3, out: Vector3) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const lengthSq = dx * dx + dz * dz;
  const x = p.x - a.x, z = p.z - a.z;
  const t = lengthSq ? MathUtils.clamp((x * dx + z * dz) / lengthSq, 0, 1) : 0;
  return out.set(x - t * dx, 0, z - t * dz);
}

function side(a: Vector3, b: Vector3, p: Vector3) {
  return (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x);
}

/** Rapier does not separate two position-driven kinematic bodies. Test the
 * entire requested step against live positions before moving either rig.
 * A committed jump reserves its remaining corridor, including the skid. */
export function enemySpacing(step: Step, roster?: Roster) {
  const groups: ReadonlySet<Actor>[] = roster ? [roster.guards, roster.hunters] : [];
  const diff = new Vector3(), target = new Vector3();

  function blocker(actor: Actor, from: Vector3, to: Vector3) {
    if (above(actor)) return;
    const bottom = Math.min(from.y, to.y), top = Math.max(from.y, to.y) + height(actor);
    for (const group of groups) for (const other of group) {
      if (other === actor || above(other)) continue;
      const a = other.position, b = destination(other);
      const limit = radius(actor) + radius(other);
      if (Math.min(a.y, b.y) >= top || Math.max(a.y, b.y) + height(other) <= bottom ||
          Math.max(a.x, b.x) + limit < Math.min(from.x, to.x) || Math.min(a.x, b.x) - limit > Math.max(from.x, to.x) ||
          Math.max(a.z, b.z) + limit < Math.min(from.z, to.z) || Math.min(a.z, b.z) - limit > Math.max(from.z, to.z)) continue;

      const minSq = limit * limit - 1e-8;
      if (offset(a, from, to, diff).lengthSq() < minSq) return other;
      if (a === b) continue;
      // Two segments are closest at an endpoint unless they cross.
      if (offset(b, from, to, diff).lengthSq() < minSq ||
          offset(from, a, b, diff).lengthSq() < minSq || offset(to, a, b, diff).lengthSq() < minSq ||
          (side(a, b, from) * side(a, b, to) < 0 && side(from, to, a) * side(from, to, b) < 0)) return other;
    }
  }

  /** Resolve stacked editor spawns on walkable floor in Play only. */
  function place(actor: Actor) {
    const p = actor.position;
    if (!blocker(actor, p, p)) return;
    for (let ring = 1; ring <= 3; ring++) {
      const d = ring * (radius(actor) + 0.61);
      const samples = 6 * ring;
      for (let i = 0; i < samples; i++) {
        const angle = 2 * Math.PI * i / samples;
        if (step(p, Math.cos(angle) * d, Math.sin(angle) * d, target) && !blocker(actor, target, target)) {
          p.copy(target);
          return;
        }
      }
    }
  }

  function advance(actor: Actor, dx: number, dz: number, out: Vector3) {
    const p = actor.position;
    target.set(p.x + dx, p.y, p.z + dz);
    const other = blocker(actor, p, target);
    if (!other) return step(p, dx, dz, out);

    // Slide along the neighbour's tangent. A shared right-hand rule also
    // separates two agents walking straight at each other.
    offset(p, other.position, destination(other), diff);
    const length = Math.hypot(dx, dz);
    const distance = diff.length();
    if (distance > 1e-6) diff.divideScalar(distance);
    else diff.set(-dz, 0, dx).normalize();
    const nx = diff.x, nz = diff.z;
    const along = dz * nx - dx * nz;
    const sign = along < -0.1 * length ? -1 : 1;
    const gap = distance - radius(actor) - radius(other);
    // Out of an overlap too it goes no faster than it walks.
    const inward = Math.max(-length, Math.min(length, gap));
    const lateral = Math.sqrt(Math.max(0, length * length - inward * inward));
    // Only try the opposite side head-on. Reversing a diagonal slide
    // otherwise alternates two footsteps forever against a wall.
    const options = Math.abs(along) < 0.1 * length ? 2 : 1;
    for (let i = 0; i < options; i++) {
      const slide = (i ? -sign : sign) * lateral;
      const sx = -nx * inward - nz * slide, sz = -nz * inward + nx * slide;
      if (!step(p, sx, sz, out)) continue;
      if (gap < 0 ? !blocker(actor, out, out) : !blocker(actor, p, out)) return true;
    }
    // A queue is temporary. Wait here without starting a world path search.
    out.copy(p);
    return true;
  }

  function leapClear(actor: Actor, landing: Vector3) {
    return !blocker(actor, actor.position, landing);
  }

  /** Only first-hand sightings travel through the pack. A neighbour
   * following a tip cannot keep the others tracking a hidden player. */
  function packSight(actor: StalkerBrain) {
    if (!roster) return;
    let nearest = 15 * 15, report: Vector3 | undefined;
    for (const other of roster.hunters) {
      if (other === actor || !other.visible || other.contact !== "sight") continue;
      const d = actor.position.distanceToSquared(other.position);
      if (d < nearest) {
        nearest = d;
        report = other.lastKnown;
      }
    }
    return report;
  }

  /** Look several steps ahead and steer towards the open tangent before
   * reaching the hard clearance limit. Consider reserved landings too. */
  function steeringOffset(actor: StalkerBrain, yaw: number, remaining: number) {
    if (!roster || remaining < 0.12) return 0;
    const p = actor.position;
    const dx = Math.sin(yaw), dz = Math.cos(yaw);
    const ahead = Math.min(3.2, remaining + 2 * radius(actor));
    let left = 0, right = 0;
    for (const group of groups) for (const other of group) {
      if (other === actor || above(other)) continue;
      const q = destination(other);
      if (Math.abs(q.y - p.y) > 1.1) continue;
      const x = q.x - p.x, z = q.z - p.z;
      const front = x * dx + z * dz;
      if (front <= 0 || front >= ahead) continue;
      const lateral = x * dz - z * dx;
      const margin = radius(actor) + radius(other) + 0.24;
      if (Math.abs(lateral) >= margin) continue;
      const tangent = Math.asin(Math.min(1, margin / Math.hypot(x, z)));
      const bearing = Math.atan2(lateral, front);
      left = Math.max(left, tangent - bearing);
      right = Math.max(right, tangent + bearing);
    }
    // Both exits are occupied. Wait instead of alternating between two
    // neighbours. Head-on approaches choose their own right consistently.
    if (Math.min(left, right) > (remaining < 1.8 ? 1.2 : Math.PI / 2)) return null;
    return right <= left ? right : -left;
  }

  /** Bodies that came down between others make room for each other, a little every frame. */
  function part(actor: StalkerBrain, dt: number, prey: Vector3Like, near: number) {
    const p = actor.position;
    let x = 0, z = 0;
    for (const group of groups) for (const other of group) {
      if (other === actor || above(other) || Math.abs(other.position.y - p.y) > 1.1) continue;
      const dx = p.x - other.position.x, dz = p.z - other.position.z, d = Math.hypot(dx, dz);
      const depth = radius(actor) + radius(other) - d;
      if (depth < 1e-4) continue;
      // Exactly on one spot: each to its own side.
      const angle = d > 1e-4 ? Math.atan2(dx, dz) : actor.yaw + Math.PI / 2;
      x += Math.sin(angle) * depth;
      z += Math.cos(angle) * depth;
    }
    if (!x && !z) return;
    // Never into the player.
    const qx = prey.x - p.x, qz = prey.z - p.z, range = Math.hypot(qx, qz) || 1, inward = (x * qx + z * qz) / range;
    if (range < near && inward > 0) { x -= qx / range * inward; z -= qz / range * inward; }
    const depth = Math.hypot(x, z) || 1, pace = Math.min(depth, MathUtils.clamp(5 * depth, 0.15, 1.5) * dt) / depth;
    if (step(p, x * pace, z * pace, target)) p.copy(target);
  }

  return { pack: roster?.hunters, part, place, advance, leapClear, packSight, steeringOffset };
}
