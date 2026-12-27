import { MathUtils, Vector3, type Vector3Like } from "three";
import { hold, Slope } from "./climb-pose";
import type { Terrain } from "./enemy-navigation";
import type { StalkerBrain } from "./stalker-brain";

const { clamp, smoothstep } = MathUtils;
const flat = (a: Vector3Like, b: Vector3Like) => Math.hypot(a.x - b.x, a.z - b.z);
/** The most bodies on top of one another, above those on the floor. */
const TIERS = 3;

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
  private pace = 0;
  private readonly floor = new Vector3();
  private readonly next = new Vector3();
  private readonly heights = [0, 0, 0];

  get ground() { return this.floor.y; }

  /** False when there is nobody to climb over. */
  start(self: StalkerBrain, player: Vector3Like, terrain: Terrain, pace: number) {
    const { pack } = terrain, p = self.position, { size } = self;
    if (!pack || this.rest > 0) return false;
    const range = flat(p, player), dx = (player.x - p.x) / range, dz = (player.z - p.z) / range;
    let near = 0, climbing = 0, front = 0;
    for (const other of pack) {
      const q = other.position;
      if (other === self || flat(q, player) > 6 || Math.abs(q.y - p.y) > 3.5) continue;
      near++;
      if (other.climbing) climbing++;
      const x = q.x - p.x, z = q.z - p.z, d = Math.hypot(x, z), reach = 1.45 * Math.max(size, other.size);
      if (other.airborne || d > reach + 0.1) continue;
      // Beside the player the way leads over a neighbour, otherwise over the one ahead.
      const along = x * dx + z * dz;
      if (along > (range < 1.7 * size ? -0.6 : 0.3) * size) front++;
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
    return true;
  }

  /** Returns the metres it has covered. */
  step(self: StalkerBrain, player: Vector3Like, terrain: Terrain, dt: number) {
    const p = self.position, { size } = self, { floor, heights } = this;
    const t = this.age += dt, { air } = this;
    const range = flat(p, player), close = self.reach;
    // At the front it hangs over the player and works its way sideways.
    const yaw = Math.atan2(player.x - p.x, player.z - p.z) + (1 - smoothstep(range, close * 1.05, close * 1.7)) * this.side * 0.75;
    const turn = yaw - self.yaw;
    self.yaw += clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -4.5 * dt, 4.5 * dt);
    const speed = (1.15 + 0.5 * this.pace) * Math.sqrt(size) * (0.4 + 0.6 * smoothstep(t, 0.05, 0.4)) * (0.45 + 0.55 * Math.cos(this.pitch));
    let vx = this.falling ? 0 : speed * Math.sin(yaw), vz = this.falling ? 0 : speed * Math.cos(yaw), below = 0;
    heights.fill(0);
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
      if (layer ? layer.age <= t || layer.falling || layer.tier >= TIERS || layer.air < 0.5 * other.back : other.leaping) continue;
      const bearer = { position: other.position, yaw: other.yaw, size: other.size, back: other.back, layer };
      this.probes(p, self.yaw, (px, pz, part) => {
        const height = hold(bearer, px, pz);
        if (height <= heights[part]) return;
        heights[part] = height;
        if (!part) below = layer?.tier ?? 0;
      });
    }
    this.tier = below + 1;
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
