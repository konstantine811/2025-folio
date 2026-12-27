import { MathUtils, type Vector3Like } from "three";
import { WALK_STRIDE } from "../enemies/stalker-motion";
import type { LevelObject } from "../level.types";
import { insideCabin, liftThreshold } from "./cabin";
import { CLEAR, crawlway, CRAWL_STRIDE, GALLOP_STRIDE, HIND_PLANT, JAMB, TUNNEL, type Crawlway } from "./crawlway";
import { CrowdClimb } from "./crowd-climb";
import { CLIMB_CYCLE, CLIMB_STRIDE } from "../enemies/climb-pose";
import { fallPath } from "./fall-take";
import { randomSequence } from "./geometry";
import { ATTACKS, closeAttack, LEAP, packHealth, type Contact, type Runner } from "./pursuit";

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

/** Everyone there is, the feeder included. With the last one dead the hall
 * is quiet and the lift unlocks. */
export const SLEEPERS = 1, HALL_KILLS = 80, EXIT_INTERVAL = 1.2, CRY_LEAD = 1.5;
export const RUSH_COUNT = 6, RUSH_INTERVAL = .6;
const VOICE = .19, RESPONSE = .88, SECOND = 1.25, ROAR = 1.5;
type Alarm = { kind:"caller"; owner:Runner; at:Vector3Like } | { kind:"answer"; second:boolean; at:Vector3Like };
const BODY = .55;
/** Seconds between two attackers. Several swing at once, and the rest climb. */
const STRIKE_GAP = .34;
const APPROACH = 1.65, EXIT_SPEED = 2.85;
type Mind = {
  alert: boolean; hp: number;
  /** Remaining metres of the low charge, consumed by actual travel. */
  bound: number;
  lastX: number; lastZ: number; speed: number; vent?: Crawlway;
  /** Metres per second and the direction of the leap under way. */
  leap?: { speed: number; x: number; z: number };
};

/** The hall's tenants borrow the pursuit's slots, targets and poses.
 * They read the room, hall, door and pillars from the level, so an edited
 * plan keeps working. */
export class Horde {
  kills = 0;
  get hasTunnels() { return this.vents.length > 0; }
  get remaining() { return Math.max(0,(this.hasTunnels ? HALL_KILLS : SLEEPERS)-this.kills); }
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
  /** Seconds since the last blow landed. */
  private unhurt = 9;
  private handoff = 0;
  private nextLeap = 2;
  private readonly climbers = new CrowdClimb();
  private entered = false;
  private alarmTime = 0;
  get answering() { return this.calling && this.alarmTime>=RESPONSE; }
  get alerted() { return this.entered; }
  get calling() { return this.entered && this.hasTunnels && this.nextVent === 0; }
  readonly victim: { x:number; y:number; z:number };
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
    const feeder = pack[0];
    this.wake(feeder, hallEdge-3.25, z-1.95);
    this.confine(feeder);
    feeder.size = .89;
    feeder.yaw = 0;
    feeder.feeding = 1;
    this.victim = { x:feeder.position.x, y:this.floor, z:feeder.position.z+.66 };
  }

  private wake(r: Runner, x: number, z: number, vent?: Crawlway) {
    const rand = this.random;
    r.id = 100000 + ++this.born;
    r.active = true;
    r.swing = r.rest = r.recoil = r.shoveTime = r.side = r.air = 0;
    r.impact.reset();
    r.calm();
    r.age = 0;
    r.overhead = r.id%2 === 0;
    r.feeding = r.call = r.climb = r.pitch = r.gallop = r.gallopPhase = 0;
    r.gait = vent ? 2 : 0;
    r.passage = vent ? -APPROACH : Infinity;
    r.hp = packHealth(rand());
    r.size = .72 + rand() * .21;
    r.phase = rand();
    r.paceVariation = rand();
    r.flank = rand() < .5 ? 1 : -1;
    r.yaw = vent ? Math.atan2(vent.dx, vent.dz) : rand() * Math.PI * 2;
    r.ground = this.floor;
    r.position.set(x, this.floor, z);
    const feral = r.id%5===2 || r.id%5===0;
    const bound = !vent ? 6 : feral ? 12+16*r.paceVariation : 0;
    this.mind.set(r, { bound, alert: !!vent, hp: r.hp, lastX:x, lastZ:z, speed: vent ? EXIT_SPEED : 0, vent });
  }

  private reinforce(dt: number) {
    if (!this.hasTunnels || this.remaining <= this.mind.size) return;
    if (this.delay > 0) this.delay -= dt;
    if (this.delay > 1e-8) return;
    const r = this.pack.find(q => !q.active);
    // A full hall waits for room. Don't bank a burst or teleport a live runner.
    if (!r) { this.delay = 0; return; }
    const vent = this.vents[this.nextVent++ % this.vents.length];
    this.wake(r, vent.x-vent.dx*APPROACH, vent.z-vent.dz*APPROACH, vent);
    // Carry the fractional step so the cadence is independent of the frame rate.
    // Alternate the two mouths for the rush. Never crowd one crawlway.
    this.delay += this.vents.length>1 && this.nextVent<RUSH_COUNT ? RUSH_INTERVAL : EXIT_INTERVAL;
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
    const stride = mind.bound ? CRAWL_STRIDE : r.stride+(CRAWL_STRIDE-r.stride)*r.tunnelCrouch;
    if (mind.bound) {
      r.gallop = 1-r.tunnelCrouch;
      r.gallopPhase = (r.gallopPhase+step/(r.size*GALLOP_STRIDE))%1;
    }
    r.phase = (r.phase + step/(r.size*stride)) % 1;
    mind.lastX = r.position.x;
    mind.lastZ = r.position.z;
    if (!r.tunnelCrouch) {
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

  /** Open floor all the way: no wall, door jamb or pillar under the flight. */
  private open(q: Vector3Like, p: Vector3Like) {
    for (let i = 1; i <= 8; i++) {
      const x = q.x + (p.x-q.x)*i/8, z = q.z + (p.z-q.z)*i/8;
      if (!this.floors.some(a => inside(a,x,z)) || this.blocks.some(b => inside(b,x,z))) return false;
    }
    return true;
  }

  // Rotate first refusal around the pack without changing the order of
  // collision resolution. Never award every strike to the first two slots.
  private striker(p:Vector3Like, lift:number) {
    for (let i=0; i<this.pack.length; i++) {
      const r = this.pack[(i+this.handoff)%this.pack.length], q = r.position;
      if (!r.alive || r.call || this.climbers.has(r) || r.crouch || r.swing || r.rest>0 || r.recoil || r.shoveTime || r.reeling || r.air || !this.mind.get(r)?.alert) continue;
      if (lift && !insideCabin(this.site.cage,q.x,q.z,0)) continue;
      if (Math.hypot(q.x-p.x,q.z-p.z)<2.05 && Math.abs(q.y-p.y)<2.6 && this.open(q,p)) return r;
    }
  }

  private leapLane(r:Runner, dx:number, dz:number, range:number) {
    for (const other of this.pack) {
      if (other===r || !other.alive) continue;
      const x = other.position.x-r.position.x, z = other.position.z-r.position.z;
      const along = (x*dx+z*dz)/range;
      if (along>0 && along<range && Math.abs(x*dz-z*dx)<.84*range) return false;
    }
    return true;
  }

  private climbRoute = (a:Vector3Like,b:Vector3Like) => inside(this.hall,b.x,b.z)
    && b.x<this.sill.x0-.4 && !this.vents.some(v=>Math.hypot(b.x-v.x,b.z-v.z)<CLEAR+BODY)
    && (a===b || this.open(a,b));

  get alive() { return this.pack.reduce((n, r) => n + (r.alive && this.mind.has(r) ? 1 : 0), 0); }

  /** Someone who has noticed the pilot is close enough to matter. */
  hunted(p: Vector3Like, reach: number) {
    for (const [r, mind] of this.mind)
      if (r.alive && mind.alert && Math.hypot(p.x - r.position.x, p.z - r.position.z) < reach) return true;
    return false;
  }

  // Latch on entry or damage before freeing a dead caller's slot. The
  // response belongs to the hall, so even a lethal first shot is heard.
  private alarm(p:Vector3Like,dt:number):Alarm|undefined {
    const caller = this.pack[0], mind = this.mind.get(caller);
    if (!this.entered) {
      if (p.x<this.hall.x0+.65 && mind && caller.hp===mind.hp) return;
      this.entered = true;
      if (mind) mind.alert = true;
      this.delay = CRY_LEAD;
      return;
    }
    if (this.nextVent || this.alarmTime>CRY_LEAD) return;
    const before = this.alarmTime;
    this.alarmTime += dt;
    const crossed = (at:number) => before<at && this.alarmTime>=at;
    if (crossed(VOICE) && caller.alive && caller.call) {
      const {x,z} = caller.position;
      return {kind:"caller",owner:caller,at:{x,y:this.floor+1.6,z}};
    }
    const second = crossed(SECOND);
    const vent = this.vents[second ? 1 : 0];
    if (vent && (second || crossed(RESPONSE)))
      return {kind:"answer",second,at:{x:vent.x,y:this.floor+.93,z:vent.z}};
  }

  step(p: Vector3Like, dt: number, open: boolean, hit: Contact, lift = 0) {
    this.nextClaw -= dt;
    this.unhurt += dt;
    this.nextLeap -= dt;
    const alreadyAlert = this.entered;
    const cry = open && !lift ? this.alarm(p,dt) : undefined;
    // Fragments have their own lifetime. Free the target immediately and
    // assign the next occupant a fresh id, even in a completely full hall.
    for (const r of this.mind.keys()) {
      if (r.hp) continue;
      this.kills++;
      r.active = false;
      this.mind.delete(r);
    }
    if (this.entered) this.climbers.step(this.pack,p,dt,lift,this.climbRoute);
    if (open && alreadyAlert && !lift) this.reinforce(dt);
    const attacker = this.nextClaw<=0 ? this.striker(p,lift) : undefined;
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
      if (this.climbers.has(r)) {
        mind.speed = 0;
        continue;
      }
      r.climb = Math.max(0,r.climb-dt*5);
      r.pitch = Math.max(0,r.pitch-dt*4.5);
      // No pursuit, separation or wall projection until the shoulders clear the rim.
      if (mind.vent) {
        this.emerge(r,mind,mind.vent,p,dt);
        continue;
      }
      const q = r.position;
      const dx = p.x - q.x, dz = p.z - q.z, range = Math.hypot(dx, dz);
      if (!mind.alert) continue;
      if (r.feeding || r.call) {
        // Stay on the knees through the scream. The neck handles the
        // initial turn and the hips follow only as the hands take weight.
        r.call = Math.min(1,r.call+dt/ROAR);
        r.yaw = Math.atan2(dx,dz)*MathUtils.smoothstep(r.call,.78,1);
        r.gallopPhase = .17;
        if (r.call<1) continue;
        r.feeding = r.call = 0;
        r.gallop = 1;
        r.gait = 2;
      }
      if (r.gallop && (range<7 || lift || r.recoil)) mind.bound = 0;
      if (r.gallop && !mind.bound) {
        // The left hind foot plants at .42 in the bound and at zero
        // in the sprint. Match stance once, then advance both by travel.
        if (r.gallop===1) r.phase = (r.gallopPhase+1-HIND_PLANT)%1;
        r.gallop = Math.max(0,r.gallop-dt/.46);
      }
      let u = 0, v = 0, speed = 0;
      {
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
        speed = Math.min(r.footSpeed, mind.speed + (21+23*r.paceVariation)*dt, Math.max(0, (range - 1.05) * 6));
        if (r===attacker && !turnCorner) {
          r.begin(closeAttack(range,this.random()),dt);
          this.handoff = i+1;
          this.nextClaw = STRIKE_GAP*(.85+.3*r.paceVariation);
        } else if (!lift && !turnCorner && !r.gallop && !r.swing && !r.recoil && !r.shoveTime && !r.reeling && r.rest <= 0 && this.nextLeap <= 0
          && range > ATTACKS.leap.from && range < ATTACKS.leap.to && mind.speed > 3 && Math.abs(p.y - q.y) < 2.6
          && Math.cos(Math.atan2(dx,dz)-r.yaw) > .92 && this.open(q,p) && this.leapLane(r,dx,dz,range)) {
          // Committed to where the pilot stands now. A step aside leaves it short.
          r.begin("leap",dt);
          mind.leap = { speed: (range-1.15)/(LEAP.land-LEAP.take), x: dx, z: dz };
          this.nextLeap = 1.5 + this.random()*2;
        }
        if (r.swing && r.attack === "leap" && mind.leap) {
          u = mind.leap.x; v = mind.leap.z;
          speed = r.swing < LEAP.take ? speed*.3 : r.swing < LEAP.land ? mind.leap.speed : 0;
        } else if (r.swing && r.attack === "bite" && r.bite === 1) speed = MathUtils.clamp((range-r.room)*7,0,2.4);
        else if (r.swing) speed *= .39;
        // Only the recorded steps carry it while rounds keep landing.
        if (r.reeling) speed = 0;
      }
      mind.speed = speed;
      const length = Math.hypot(u, v);
      const f = length > .001 ? speed / length * (r.recoil ? .3 : 1) * dt : 0;
      if (r.shoveTime) q.addScaledVector(r.shoveDirection,r.pushDistance(dt));
      else if (r.reeling) {
        const from = r.stagger(dt), step = (fallPath(r.fallSide,r.reel)-fallPath(r.fallSide,from))*r.size*r.reelWeight;
        q.x += Math.sin(r.yaw)*step; q.z += Math.cos(r.yaw)*step;
      } else { q.x += u * f; q.z += v * f; }
      for (let j = 0; j < i; j++) {
        const other = this.pack[j];
        if (r.air || other.air || r.thrownFor || other.thrownFor || !other.alive || (other.crouch && !other.gallop) || Number.isFinite(other.passage) || this.climbers.has(other) || !this.mind.has(other) || (lift && other.ground !== r.ground)) continue;
        const x = q.x - other.position.x, z = q.z - other.position.z, d2 = x*x + z*z;
        if (d2 >= .86 * .86) continue;
        const push = (.86 / Math.sqrt(d2 + .0001) - 1) * .49;
        q.x += x * push; q.z += z * push;
        other.position.x -= x * push; other.position.z -= z * push;
      }
      this.confine(r);
      r.fly(dt);
      q.y = r.ground! + r.air;
      const facing = mind.alert && (r.swing || range < 2.4) ? Math.atan2(dx, dz) : length > .05 && speed ? Math.atan2(u, v) : r.yaw;
      const turn = Math.atan2(Math.sin(facing - r.yaw), Math.cos(facing - r.yaw));
      const turnStep = dt*(7+4*r.paceVariation);
      if (!r.thrownFor && !r.reeling) r.yaw += Math.max(-turnStep, Math.min(turnStep, turn));
      r.release(Math.hypot(p.x-q.x,p.z-q.z),dt);
      if (r.swing) {
        const attack = ATTACKS[r.attack], advance = dt*r.attackRate;
        if ((!lift || riding) && r.bite === 1 && r.swing <= attack.hit && r.swing + advance > attack.hit && Math.hypot(p.x - q.x, p.z - q.z) < attack.reach
          && Math.abs(p.y - q.y) < 2.6) {
          // Blows that rain down together are weaker, so a crowd hurts no faster than one after another.
          hit(r, Math.round(attack.damage*Math.min(1,Math.max(.3,this.unhurt/.9))));
          this.unhurt = 0;
        }
        r.swing += advance;
        if (r.swing >= attack.end) { r.swing = 0; r.rest = r.attack === "leap" ? .8 : .7-.4*r.paceVariation; }
      }
    }
    // Count only net travel. Pushing into a crowd and being pushed back in
    // the same step should not keep the feet sprinting on the spot.
    for (const [r,mind] of this.mind) {
      if (!r.alive || mind.vent) continue;
      // Reserve aiming room after all neighbours have had a chance to push.
      const q = r.position;
      const gx = q.x - p.x, gz = q.z - p.z, gap = Math.hypot(gx, gz);
      if ((!lift || r.ground!>this.floor) && gap < r.room && Math.abs(p.y - q.y) < 2.6) {
        const x = p.x + r.room * (gap ? gx / gap : r.flank);
        const z = p.z + r.room * (gap ? gz / gap : 0);
        // The pilot can duck under the crest on retreat. Aiming clearance
        // must never push an airborne body through a lintel or a pillar.
        if (!this.climbers.has(r) || this.climbRoute(q,{x,y:q.y,z})) {
          q.x = x;
          q.z = z;
        }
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
      if (lift) q.x = r.ground!>this.floor ? Math.max(q.x,this.cabin.x0) : Math.min(q.x,this.sill.x0);
      mind.lastX = q.x;
      mind.lastZ = q.z;
      if (this.climbers.has(r)) {
        r.phase = (r.phase+MathUtils.clamp(moved/(CLIMB_STRIDE*r.size),.55*dt/CLIMB_CYCLE,dt/CLIMB_CYCLE))%1;
        continue;
      }
      if (r.gallop) {
        mind.bound = Math.max(0,mind.bound-moved);
        r.gallopPhase = (r.gallopPhase+moved/(r.size*GALLOP_STRIDE))%1;
      }
      const gait = moved < dt*.18 ? 0 : moved < dt*1.8 ? 1 : 2;
      r.gait += Math.max(-dt*8, Math.min(dt*8, gait-r.gait));
      r.phase = (r.phase + moved / ((gait === 2 ? r.stride : WALK_STRIDE)*r.size)) % 1;
    }
    return cry;
  }

  /** Release every slot before the pursuit on the line needs them. */
  clear() {
    for (const r of this.pack) if (r.ground !== undefined) { r.active = false; r.ground = undefined; }
    this.climbers.clear();
    this.mind.clear();
  }
}
