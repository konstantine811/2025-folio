import type { Vector3Like } from "three";
import { CLAW_IMPACT, SPRINT_STRIDE, STALKER_SCALE } from "../enemies/stalker-motion";
import type { LevelObject } from "../level.types";
import { insideCabin, liftThreshold } from "./cabin";
import { CLEAR, crawlway, CRAWL_STRIDE, JAMB, TUNNEL, type Crawlway } from "./crawlway";
import { randomSequence } from "./geometry";
import { SWIPE, type Contact, type Runner } from "./pursuit";

type Rect = { x0: number; x1: number; z0: number; z1: number };
const footprint = (o: LevelObject, grow = 0): Rect => ({
  x0: o.position[0] - o.scale[0]/2 - grow, x1: o.position[0] + o.scale[0]/2 + grow,
  z0: o.position[2] - o.scale[2]/2 - grow, z1: o.position[2] + o.scale[2]/2 + grow,
});
const inside = (r: Rect, x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

export type BunkerParts = {
  cell: LevelObject; vault: LevelObject; hatch: LevelObject; hoist: LevelObject; cage: LevelObject;
  pillars: LevelObject[]; vents: LevelObject[];
};

/** The lift unlocks at this score. It never drains the tunnels. */
export const SLEEPERS = 16, LIFT_KILLS = 40, EXIT_INTERVAL = 1.2;
const BODY = .55, WALK_STRIDE = .492*STALKER_SCALE;
const APPROACH = 1.65, EXIT_SPEED = 2.85;
type Mind = {
  alert: boolean; hp: number; x: number; z: number; pause: number;
  lastX: number; lastZ: number; speed: number; vent?: Crawlway;
};

/** The hall's tenants borrow the pursuit's slots, targets and poses.
 * They read the room, hall, door and pillars from the level, so an edited
 * plan keeps working. */
export class Horde {
  kills = 0;
  get hasTunnels() { return this.vents.length > 0; }
  get remaining() { return Math.max(0,(this.hasTunnels ? LIFT_KILLS : SLEEPERS)-this.kills); }
  private readonly random = randomSequence(5113);
  private readonly hall: Rect;
  private readonly cell: Rect;
  private readonly pass: Rect;
  private readonly cabin: Rect;
  private readonly sill: Rect;
  private readonly floors: Rect[];
  private readonly blocks: Rect[];
  private readonly floor: number;
  private readonly mind = new Map<Runner, Mind>();
  private readonly vents: Crawlway[];
  private nextVent = 0;
  private delay = 0;
  private nextClaw = 0;
  private noise = 0;
  private born = 0;

  constructor(readonly pack: Runner[], readonly site: BunkerParts) {
    this.hall = footprint(site.vault, -BODY);
    this.cell = footprint(site.cell, -BODY);
    const door = site.hatch.position[2], reach = site.hatch.scale[2]/2 - BODY + .1;
    this.pass = { x0: this.cell.x1 - .2, x1: this.hall.x0 + .2, z0: door - reach, z1: door + reach };
    this.cabin = footprint(site.cage, -BODY);
    const { hallEdge, deckEdge, z, width } = liftThreshold(site.vault,site.cage);
    this.sill = { x0: hallEdge-BODY, x1: deckEdge+BODY, z0: z-width/2+BODY, z1: z+width/2-BODY };
    this.floors = [this.hall,this.cell,this.pass,this.sill,this.cabin];
    this.blocks = [...site.pillars,site.hoist].map(o => footprint(o, BODY));
    this.floor = site.vault.position[1] + site.vault.scale[1]/2;
    this.vents = site.vents.map(o => crawlway(o, site.vault)).filter(v => {
      const x = v.x + CLEAR*v.dx, z = v.z + CLEAR*v.dz;
      return inside(this.hall,x,z) && !this.blocks.some(b => inside(b,x,z));
    });
    for (let i = 0; i < SLEEPERS; i++) {
      // Leave the first metres past the door clear: the pilot needs a moment to take the room in.
      let x = 0, z = 0;
      do {
        x = this.hall.x0 + 11 + this.random() * (this.hall.x1 - this.hall.x0 - 12);
        z = this.hall.z0 + 1 + this.random() * (this.hall.z1 - this.hall.z0 - 2);
      } while (this.blocks.some(b => inside(b, x, z)));
      this.wake(pack[i], x, z);
      this.confine(pack[i]);
    }
  }

  private wake(r: Runner, x: number, z: number, vent?: Crawlway) {
    const rand = this.random;
    r.id = 100000 + ++this.born;
    r.active = true;
    r.swing = r.rest = r.recoil = r.shoveTime = r.side = 0;
    r.impact.reset();
    r.age = 0;
    r.gait = vent ? 2 : 0;
    r.passage = vent ? -APPROACH : Infinity;
    r.hp = rand() < .32 ? 20 : 10;
    r.size = .72 + rand() * .21;
    r.phase = rand();
    r.paceVariation = rand();
    r.flank = rand() < .5 ? 1 : -1;
    r.yaw = vent ? Math.atan2(vent.dx, vent.dz) : rand() * Math.PI * 2;
    r.ground = this.floor;
    r.position.set(x, this.floor, z);
    this.mind.set(r, { alert: !!vent, hp: r.hp, x, z, lastX:x, lastZ:z, speed: vent ? EXIT_SPEED : 0, pause: rand() * 3, vent });
  }

  private reinforce(dt: number) {
    if (!this.hasTunnels) return;
    // The first tick already launches a crawler at t=0.
    if (this.delay > 0) this.delay -= dt;
    if (this.delay > 1e-8) return;
    const r = this.pack.find(q => !q.active);
    // A full hall waits for room. Don't bank a burst or teleport a live runner.
    if (!r) { this.delay = 0; return; }
    const vent = this.vents[this.nextVent++ % this.vents.length];
    this.wake(r, vent.x-vent.dx*APPROACH, vent.z-vent.dz*APPROACH, vent);
    // Carry the fractional step so the cadence is independent of the frame rate.
    this.delay += EXIT_INTERVAL;
  }

  private emerge(r: Runner, mind: Mind, vent: Crawlway, p: Vector3Like, dt: number) {
    const step = EXIT_SPEED * dt;
    r.passage += step;
    // If the pilot camps at the opening, pick a shoulder and make room
    // while rising. Inside, leave enough clearance for both jambs.
    const along = (p.x-vent.x)*vent.dx + (p.z-vent.z)*vent.dz;
    const across = (p.x-vent.x)*vent.dz - (p.z-vent.z)*vent.dx;
    if (r.passage > 0 && along < CLEAR+2.5 && along > 0 && Math.abs(across) < 1.2 && p.y-this.floor < 2.6) {
      const room = Math.max(0,vent.half-JAMB-.8) + Math.max(0,r.passage-TUNNEL+.3);
      const sign = Math.abs(across) < .12 ? r.flank : -Math.sign(across);
      const goal = sign*Math.min(1.2-Math.abs(across),room);
      r.side += Math.max(-step,Math.min(step,goal-r.side));
    }
    r.position.x = vent.x + vent.dx*r.passage + vent.dz*r.side;
    r.position.z = vent.z + vent.dz*r.passage - vent.dx*r.side;
    const stride = SPRINT_STRIDE + (CRAWL_STRIDE-SPRINT_STRIDE)*r.crouch;
    r.phase = (r.phase + step/(r.size*stride)) % 1;
    mind.lastX = r.position.x;
    mind.lastZ = r.position.z;
    if (!r.crouch) {
      mind.vent = undefined;
      r.passage = Infinity;
    }
  }

  private confine(r: Runner, from?: Mind) {
    const p = r.position;
    for (const v of this.vents) {
      const x = p.x-v.x, z = p.z-v.z;
      const along = x*v.dx+z*v.dz, side = x*v.dz-z*v.dx;
      const front = TUNNEL+BODY-along, edge = v.half+BODY-Math.abs(side);
      if (edge <= 0 || front <= 0 || along < -2*v.depth-BODY) continue;
      if (edge < front && side !== 0) {
        p.x += Math.sign(side)*edge*v.dz;
        p.z -= Math.sign(side)*edge*v.dx;
      } else {
        p.x += front*v.dx;
        p.z += front*v.dz;
      }
    }
    for (const b of this.blocks) {
      if (!inside(b, p.x, p.z)) continue;
      // A shortened step can end inside a pillar at a corner. Slide on
      // the approach face instead of snapping ahead to the next one.
      if (from) {
        if (from.lastX <= b.x0) { p.x = b.x0; continue; }
        if (from.lastX >= b.x1) { p.x = b.x1; continue; }
        if (from.lastZ <= b.z0) { p.z = b.z0; continue; }
        if (from.lastZ >= b.z1) { p.z = b.z1; continue; }
      }
      const left = p.x - b.x0, right = b.x1 - p.x, near = p.z - b.z0, far = b.z1 - p.z;
      const least = Math.min(left, right, near, far);
      if (least === left) p.x = b.x0; else if (least === right) p.x = b.x1;
      else if (least === near) p.z = b.z0; else p.z = b.z1;
    }
    let best = Infinity, bx = p.x, bz = p.z;
    for (const a of this.floors) {
      if (inside(a,p.x,p.z)) return;
      const x = Math.max(a.x0, Math.min(a.x1, p.x)), z = Math.max(a.z0, Math.min(a.z1, p.z));
      const d = (x - p.x) ** 2 + (z - p.z) ** 2;
      if (d < best) { best = d; bx = x; bz = z; }
    }
    p.x = bx; p.z = bz;
  }

  get alive() { return this.pack.reduce((n, r) => n + (r.alive && this.mind.has(r) ? 1 : 0), 0); }

  /** Someone who has noticed the pilot is close enough to matter. */
  hunted(p: Vector3Like, reach: number) {
    for (const [r, mind] of this.mind)
      if (r.alive && mind.alert && Math.hypot(p.x - r.position.x, p.z - r.position.z) < reach) return true;
    return false;
  }

  /** `open`: the door is up. Until then the hall only shuffles in the dark. */
  step(p: Vector3Like, dt: number, open: boolean, hit: Contact, lift = 0) {
    this.nextClaw -= dt;
    // Fragments have their own lifetime. Free the target immediately and
    // assign the next occupant a fresh id, even in a completely full hall.
    for (const r of this.mind.keys()) {
      if (r.hp) continue;
      this.kills++;
      this.noise += 3;
      r.active = false;
      this.mind.delete(r);
    }
    if (open && !lift) this.reinforce(dt);
    const alive = this.alive;
    const pilotInCell = p.x < this.pass.x1;
    const doorZ = (this.pass.z0 + this.pass.z1) / 2;
    for (let i = 0; i < this.pack.length; i++) {
      const r = this.pack[i], mind = this.mind.get(r);
      if (!r.active || !mind) continue;
      r.impact.step(dt);
      const riding = lift > 0 && insideCabin(this.site.cage,r.position.x,r.position.z,0);
      if (riding) r.ground = r.position.y = this.floor + lift;
      r.age += dt;
      r.rest -= dt;
      r.recoil = Math.max(0, r.recoil - dt);
      // No pursuit, separation or wall projection until the shoulders clear the rim.
      if (mind.vent) {
        this.emerge(r,mind,mind.vent,p,dt);
        continue;
      }
      const q = r.position;
      const dx = p.x - q.x, dz = p.z - q.z, range = Math.hypot(dx, dz);
      // Every round that lands carries further down the hall.
      if (r.hp < mind.hp) {
        mind.hp = r.hp;
        mind.alert = true;
        this.noise += 1.5;
      }
      if (open && !mind.alert && (range < Math.min(70, 16 + this.noise) || alive <= 6)) mind.alert = true;
      let u = 0, v = 0, speed = 0;
      if (mind.alert) {
        const runnerInCell = q.x < this.pass.x0;
        u = dx; v = dz;
        // Lead the group through the open side, both when chasing the
        // pilot into the lift and when following them back to the hall.
        const entering = q.x <= this.sill.x0 && p.x > this.sill.x0+BODY;
        const leaving = q.x >= this.sill.x1 && p.x < this.sill.x1-BODY;
        const turnCorner = (entering || leaving) && (q.z < this.sill.z0 || q.z > this.sill.z1);
        if (turnCorner) {
          u = (entering ? this.sill.x1 : this.sill.x0) - q.x;
          v = (this.sill.z0+this.sill.z1)/2 + r.flank*.7 - q.z;
        } else if (runnerInCell !== pilotInCell && !inside(this.pass, q.x, q.z)) {
          u = (runnerInCell ? this.pass.x0 - .1 : this.pass.x1 + .1) - q.x;
          v = doorZ - q.z;
          if (Math.hypot(u, v) < .5) { u = dx; v = dz; }
        }
        // Build speed over the first stride, including the push out of a crawl.
        speed = Math.min(r.footSpeed, mind.speed + 34*dt, Math.max(0, (range - 1.05) * 6));
        if ((!lift || riding) && !turnCorner && !r.swing && !r.recoil && r.rest <= 0 && this.nextClaw <= 0 && range < 2.05 && Math.abs(p.y - q.y) < 2.6) {
          r.swing = dt;
          this.nextClaw = .85;
        }
        if (r.swing) speed *= .39;
      } else {
        // Shuffle around the spot they were left in.
        if ((mind.pause -= dt) < 0) {
          mind.pause = 2 + this.random() * 4;
          mind.x = q.x + (this.random() - .5) * 5;
          mind.z = q.z + (this.random() - .5) * 5;
        }
        u = mind.x - q.x; v = mind.z - q.z;
        speed = Math.hypot(u, v) > .3 ? .7 : 0;
        // A neighbour that has seen the pilot wakes the ones beside it.
        if (open) for (const other of this.pack) {
          if (other !== r && other.alive && this.mind.get(other)?.alert && other.position.distanceToSquared(q) < 30
            && this.random() < dt * 1.6) mind.alert = true;
        }
      }
      mind.speed = speed;
      const length = Math.hypot(u, v);
      const f = length > .001 ? speed / length * (r.recoil ? .3 : 1) * dt : 0;
      if (r.shoveTime) q.addScaledVector(r.shoveDirection,r.pushDistance(dt));
      else { q.x += u * f; q.z += v * f; }
      for (let j = 0; j < i; j++) {
        const other = this.pack[j];
        if (!other.alive || other.crouch || !this.mind.has(other) || (lift && other.ground !== r.ground)) continue;
        const x = q.x - other.position.x, z = q.z - other.position.z, d2 = x*x + z*z;
        if (d2 >= .86 * .86) continue;
        const push = (.86 / Math.sqrt(d2 + .0001) - 1) * .49;
        q.x += x * push; q.z += z * push;
        other.position.x -= x * push; other.position.z -= z * push;
      }
      this.confine(r);
      q.y = r.ground!;
      const facing = mind.alert && (r.swing || range < 2.4) ? Math.atan2(dx, dz) : length > .05 && speed ? Math.atan2(u, v) : r.yaw;
      const turn = Math.atan2(Math.sin(facing - r.yaw), Math.cos(facing - r.yaw));
      r.yaw += Math.max(-dt * 9, Math.min(dt * 9, turn));
      if (r.swing) {
        if ((!lift || riding) && r.swing <= CLAW_IMPACT && r.swing + dt > CLAW_IMPACT && Math.hypot(p.x - q.x, p.z - q.z) < 1.95
          && Math.abs(p.y - q.y) < 2.6) hit(r, 12);
        r.swing += dt;
        if (r.swing >= SWIPE) { r.swing = 0; r.rest = .5; }
      }
    }
    // Count only net travel. Pushing into a crowd and being pushed back in
    // the same step should not keep the feet sprinting on the spot.
    for (const [r,mind] of this.mind) {
      if (!r.alive || mind.vent) continue;
      // Reserve aiming room after all neighbours have had a chance to push.
      const q = r.position;
      const gx = q.x - p.x, gz = q.z - p.z, gap = Math.hypot(gx, gz);
      if ((!lift || q.y>this.floor) && gap < 1.14 && Math.abs(p.y - q.y) < 2.6) {
        q.x = p.x + 1.14 * (gap ? gx / gap : r.flank);
        q.z = p.z + 1.14 * (gap ? gz / gap : 0);
      }
      this.confine(r);
      let moved = Math.hypot(q.x-mind.lastX,q.z-mind.lastZ);
      // Bound the combined shove of several neighbours, especially when
      // there is no empty space between the pilot and the passage.
      const maxStep = Math.max(7,mind.speed)*dt;
      if (moved > maxStep + 1e-8) {
        q.x = mind.lastX + (q.x-mind.lastX)*maxStep/moved;
        q.z = mind.lastZ + (q.z-mind.lastZ)*maxStep/moved;
        this.confine(r,mind);
        moved = Math.hypot(q.x-mind.lastX,q.z-mind.lastZ);
      }
      // Lock each side of the doorway when the moving gate shuts.
      if (lift) q.x = q.y>this.floor ? Math.max(q.x,this.cabin.x0) : Math.min(q.x,this.sill.x0);
      mind.lastX = q.x;
      mind.lastZ = q.z;
      const gait = moved < dt*.18 ? 0 : moved < dt*1.8 ? 1 : 2;
      r.gait += Math.max(-dt*8, Math.min(dt*8, gait-r.gait));
      r.phase = (r.phase + moved / ((gait === 2 ? SPRINT_STRIDE : WALK_STRIDE)*r.size)) % 1;
    }
  }

  /** Release every slot before the pursuit on the line needs them. */
  clear() {
    for (const r of this.pack) if (r.ground !== undefined) { r.active = false; r.ground = undefined; }
    this.mind.clear();
  }
}
