import { MathUtils, Vector3 } from "three";
import type { EnemyBrain } from "./enemy-brain";
import type { StalkerBrain } from "./stalker-brain";
import type { Encounter } from "./level-combat";

type Actor = EnemyBrain | StalkerBrain;
type Step = (p: Vector3, dx: number, dz: number, out: Vector3) => boolean;
type Roster = Pick<Encounter, "living" | "stalkers">;

// Shoulder clearance is wider than the rifle hit capsules. Keep the latter
// independent so shots through the gap between two hunters still miss.
const radius = (a: Actor) => "motion" in a ? 0.59 : 0.42;
const height = (a: Actor) => "motion" in a ? 2.62 : 2.26;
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
  const groups: ReadonlySet<Actor>[] = roster ? [roster.living, roster.stalkers] : [];
  const diff = new Vector3(), target = new Vector3();

  function blocker(actor: Actor, from: Vector3, to: Vector3) {
    const bottom = Math.min(from.y, to.y), top = Math.max(from.y, to.y) + height(actor);
    for (const group of groups) for (const other of group) {
      if (other === actor) continue;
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
    const inward = Math.min(length, gap);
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

  return { place, advance, leapClear };
}
