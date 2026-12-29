import { MathUtils, Vector3, type Vector3Like } from "three";
import { hold, Slope } from "./climb-pose";
import type { Terrain } from "./enemy-navigation";
import type { StalkerBrain } from "./stalker-brain";

const { clamp, smoothstep } = MathUtils;
const flat = (a: Vector3Like, b: Vector3Like) => Math.hypot(a.x - b.x, a.z - b.z);
/** The most bodies on top of one another, above those on the floor. */
const TIERS = 3;
/** Beyond one step, there may be a different floor between the bodies. */
const FLOOR_GAP = 0.55;

/** A hand can reach beyond the weight-bearing point. Taper the approach
 * there, leaving the actual surface height directly over each contact. */
function skinHeight(points: readonly Vector3[], x: number, z: number, ground: number, size: number) {
  let top = 0;
  const inner = 0.13 * size, outer = 0.82 * size;
  for (const p of points) {
    const y = p.y - ground;
    if (y <= top) continue;
    const d2 = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d2 < outer * outer) top = Math.max(top, y * (1 - smoothstep(Math.sqrt(d2), inner, outer)));
  }
  return top;
}

/** One hunter up the heap of its packmates, as in the crowd of the bunker
 * (`crowd-climb.ts`). The backs are sampled again every step, so those below
 * keep pressing, fighting and moving. When the support goes, it comes down. */
export class PackClimb extends Slope {
  falling = false;
  age = 0;
  tier = 1;
  /** Seconds before the next climb. */
  rest = 0;
  done = false;
  /** It lashes out at the player from above in this step. */
  strike = false;
  private wait = 0;
  private side = 1;
  private approach?: number;
  private pace = 0;
  private readonly floor = new Vector3();
  private readonly next = new Vector3();
  private readonly heights = [0, 0, 0];
  private readonly tiers = [0, 0, 0];
  /** Only surfaces that can carry this climber in the current step. */
  readonly contacts: Vector3[] = [];

  clear() {
    super.clear();
    this.contacts.length = 0;
  }

  get ground() { return this.floor.y; }

  /** False when there is nobody to climb over. */
  start(self: StalkerBrain, player: Vector3Like, terrain: Terrain, pace: number) {
    const { pack } = terrain, p = self.position, { size } = self;
    if (!pack || this.rest > 0) return false;
    const range = flat(p, player) || 1e-6, dx = (player.x - p.x) / range, dz = (player.z - p.z) / range;
    let near = 0, climbing = 0, front = 0, best = Infinity;
    this.approach = undefined;
    for (const other of pack) {
      const q = other.position;
      if (other === self || other.down || flat(q, player) > 6 || Math.abs(q.y - p.y) > 3.5) continue;
      near++;
      if (other.climbing) climbing++;
      const x = q.x - p.x, z = q.z - p.z, d = Math.hypot(x, z), reach = 1.45 * Math.max(size, other.size);
      if (other.airborne || d > reach + 0.1 || Math.abs(q.y - p.y) > FLOOR_GAP) continue;
      // Beside the player the way leads over a neighbour, otherwise over the one ahead.
      const along = x * dx + z * dz;
      if (along <= (range < 1.7 * size ? -0.6 : 0.3) * size) continue;
      front++;
      if (!self.handholds || !other.handholds) continue;
      // Begin towards a reachable shoulder, even when it is beside us.
      // Keep just the heading. Nobody below has to wait or change pose.
      for (const point of other.handholds) {
        if (point.y < q.y + other.back * .85) continue;
        const ax = point.x - p.x, az = point.z - p.z;
        const score = (ax - dx * .45 * size) ** 2 + (az - dz * .45 * size) ** 2;
        if (score >= best) continue;
        best = score;
        this.approach = Math.atan2(ax, az);
      }
    }
    if (!front || near < 2 || climbing >= Math.max(1, Math.ceil(near * 0.65))) return false;
    this.floor.copy(p);
    this.falling = this.done = this.strike = false;
    this.clear();
    this.size = size;
    this.age = 0;
    this.tier = 1;
    this.pace = pace;
    this.wait = 0.5 + 0.7 * pace;
    this.side = climbing % 2 ? -1 : 1;
    if (this.approach !== undefined) this.side = Math.sin(this.approach) * dz > Math.cos(this.approach) * dx ? 1 : -1;
    return true;
  }

  /** Returns the metres it has covered. */
  step(self: StalkerBrain, player: Vector3Like, terrain: Terrain, dt: number) {
    const p = self.position, { size } = self, { floor, heights, tiers } = this;
    const t = this.age += dt, { air } = this;
    const range = flat(p, player), close = self.reach;
    // At the front it hangs over the player and works its way sideways.
    let yaw = Math.atan2(player.x - p.x, player.z - p.z) + (1 - smoothstep(range, close * 1.05, close * 1.7)) * this.side * 0.75;
    if (this.approach !== undefined) {
      const angle = this.approach - yaw;
      yaw += Math.atan2(Math.sin(angle), Math.cos(angle)) * (1 - smoothstep(t, .3, .85));
    }
    const turn = yaw - self.yaw;
    self.yaw += clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -4.5 * dt, 4.5 * dt);
    const speed = (1.15 + 0.5 * this.pace) * Math.sqrt(size) * (0.4 + 0.6 * smoothstep(t, 0.05, 0.4)) * (0.45 + 0.55 * Math.cos(this.pitch));
    let vx = this.falling ? 0 : speed * Math.sin(yaw), vz = this.falling ? 0 : speed * Math.cos(yaw);
    heights.fill(0);
    tiers.fill(0);
    this.contacts.length = 0;
    for (const other of terrain.pack!) {
      const x = other.position.x - p.x, z = other.position.z - p.z, d = Math.max(0.01, Math.hypot(x, z));
      if (other === self || d > 2.6 || Math.abs(other.position.y - p.y) > 3.5) continue;
      const layer = other.supports, scale = Math.max(size, other.size);
      // Side by side on one level they shoulder each other away. On the way down it makes for a gap.
      const push = layer ? Math.abs(layer.air - air) < 0.32 * size ? Math.max(0, 0.72 * scale - d) * 9 / d : 0
        : this.falling ? Math.max(0, 0.95 * scale - d) * 7 / d : 0;
      vx -= x * push;
      vz -= z * push;
      // Only an older climber with a hold of its own carries another. No circles, no riding a leap.
      if (this.falling || other.down || other.leaping) continue;
      if (Math.abs((layer?.ground ?? other.position.y) - floor.y) > FLOOR_GAP) continue;
      if (layer && (layer.age <= t || layer.falling || layer.tier >= TIERS || layer.air < 0.5 * other.back)) continue;
      const bearer = { position: other.position, yaw: other.yaw, size: other.size, back: other.back, layer };
      const points = other.handholds;
      if (points && self.handholds && d < 2.1 * scale) this.contacts.push(...points);
      this.probes(p, self.yaw, (px, pz, part) => {
        const height = points ? skinHeight(points, px, pz, floor.y, other.size) : hold(bearer, px, pz);
        if (height <= heights[part]) return;
        heights[part] = height;
        tiers[part] = layer?.tier ?? 0;
      });
    }
    // When spanning a gap, the hands and trailing feet also carry the hips.
    const bridge = MathUtils.lerp(heights[2], heights[1], .58);
    if (this.contacts.length && bridge > heights[0]) {
      heights[0] = bridge;
      tiers[0] = Math.max(tiers[1], tiers[2]);
    }
    this.tier = tiers[0] + 1;
    if (t > 3.4 + 2.4 * this.pace || (t > 0.9 && Math.max(...heights) < 0.25 * size) || range > 6.5) this.falling = true;
    const stride = dt * Math.min(1, 3.4 / Math.max(0.01, Math.hypot(vx, vz)));
    let mx = vx * stride, mz = vz * stride;
    // It never comes down on the player.
    const { next } = this, after = Math.hypot(p.x + mx - player.x, p.z + mz - player.z);
    if (after < close * 0.92 && after < range) {
      const nx = (p.x - player.x) / (range || 1), nz = (p.z - player.z) / (range || 1), inward = mx * nx + mz * nz;
      mx -= nx * inward;
      mz -= nz * inward;
    }
    const x = p.x, z = p.z;
    if (terrain.step(floor, mx, mz, next)) floor.copy(next);
    else this.falling = true;
    if (this.falling) this.contacts.length = 0;
    if (this.settle(heights, this.falling, dt)) {
      this.done = true;
      this.rest = 0.3 + 0.4 * this.pace;
      this.air = this.rise;
    }
    p.copy(floor).y += Math.max(0, this.air - this.rise);
    this.strike = false;
    if (!this.falling && range < close + 0.85 * size && this.air > 0.5 * self.back && (this.wait -= dt) <= 0) {
      this.strike = true;
      this.wait = 1.5 + 1.2 * this.pace;
    }
    return Math.hypot(p.x - x, 0.8 * (this.air - air), p.z - z);
  }
}
