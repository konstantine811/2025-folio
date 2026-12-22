import { MathUtils, Vector3, type Vector3Like } from "three";
import { foundryYaw } from "../foundry-shape";
import type { LevelObject } from "../level.types";
import type { EnemyFall } from "./enemy-fall";
import type { Encounter } from "./level-combat";
import type { Terrain } from "./enemy-navigation";

export type Deployment = { object: LevelObject; exit: Vector3; fall?: EnemyFall; number: number };

/** One production line per placed foundry. Pending React mounts also reserve
 * a place, so streaming a weapon or a rig can't double a wave. */
export class FoundryLine {
  readonly units = new Set<Deployment>();
  private remaining = 0.85;
  private serial = 0;
  private wave = 1;
  pulse = 0;
  offline = false;
  readonly yaw: number;
  constructor(readonly site: LevelObject) {
    this.yaw = foundryYaw(site.rotation);
  }

  private local(x: number, z: number) {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    const [ox, y, oz] = this.site.position;
    return new Vector3(ox + c * x + s * z, y + 0.16, oz + c * z - s * x);
  }

  step(dt: number, encounter: Encounter, terrain: Terrain, player: Vector3Like, retire: (id: string) => void) {
    this.pulse = Math.max(0, this.pulse - dt * 1.8);
    let changed = false, live = 0;
    for (const unit of this.units) {
      if (!unit.fall) live++;
      else if (!encounter.fallen.has(unit.fall)) {
        this.units.delete(unit);
        retire(unit.object.id);
        changed = true;
      }
    }
    const progress = encounter.run?.progress.getState();
    this.offline = progress?.phase === "escape" || !!encounter.run?.finished;
    if (this.offline) return changed;
    if (progress && progress.wave !== this.wave) {
      this.wave = progress.wave;
      this.remaining = 4;
    }
    this.remaining -= dt;
    // Arah has a single gate. Living and pending units count towards the
    // remaining wave quota, even after the wave grows beyond the live cap.
    const cap = MathUtils.clamp(Math.round(this.site.robotLimit ?? 12), 1, 24);
    const limit = progress ? Math.min(cap, progress.remaining) : cap;
    if (live >= limit || this.remaining > 0) return changed;
    this.remaining = 0.45;
    const blocked = (p: Vector3) => {
      const near = (v: Vector3Like) => Math.abs(p.y - v.y) < 2.2 && Math.hypot(p.x - v.x, p.z - v.z) < 1.32;
      if (near(player)) return true;
      for (const hunter of encounter.hunters) if (near(hunter.position)) return true;
      for (const guard of encounter.guards) if (near(guard.position)) return true;
      return false;
    };
    for (const lane of [0, -1, 1]) {
      if (live >= limit) break;
      const depth = progress && this.wave === 1 ? 1.8 : 10;
      const p = this.local(lane * 1.85, -depth - Math.abs(lane) * 1.45);
      if (blocked(p)) continue;
      const floor = terrain.ground(p.x, p.z, p.y + 0.35, 0.75);
      if (!floor || floor.ny < 0.7) continue;
      p.y = floor.y + 0.04;
      const number = ++this.serial;
      const object: LevelObject = {
        id: this.site.id + ":unit:" + number, type: "enemy", enemyKind: "robot", name: "Робот " + number,
        weapon: (progress && number === 4) || number % 6 === 0 ? "machineGun" : number % 3 === 2 ? "saw" : undefined,
        position: p.toArray(), rotation: [0, this.yaw, 0], scale: [1, 1, 1], physics: "none",
      };
      this.units.add({ object, number, exit: this.local(lane * 2, 1.6) });
      const interval = MathUtils.clamp(this.site.waveSeconds ?? 4, 1, 60);
      this.remaining = progress ? Math.max(1.8, interval - .2 * (this.wave - 1)) : interval;
      this.pulse = 1;
      live++;
      changed = true;
    }
    return changed;
  }
}
