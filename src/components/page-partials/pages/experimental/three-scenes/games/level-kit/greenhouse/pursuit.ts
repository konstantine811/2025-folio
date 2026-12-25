import { MathUtils, Vector3, type Vector3Like } from "three";
import { CLAW_IMPACT, SPRINT_CYCLE, SPRINT_STRIDE, CLAW_END } from "../enemies/stalker-motion";
import { spring } from "../enemies/hit-reaction";
import { randomSequence } from "./geometry";
import { SHORE } from "./landmarks";
import { railFloor } from "./terrain";
import { relative, TAIL } from "./deck";
import { CLEAR, TUNNEL } from "./crawlway";
import type { GreenhouseRun } from "./run";

export const PACK_LIMIT = 72;
export const FIRST_WAVE = 95;
export const SWIPE = CLAW_END;
const limit = (x: number, n: number) => Math.min(n, Math.max(-n,x));

/** Two damped responses per slot. The chest takes the shot first, then
 * the knees give and the head follows. The pack shares one posed mesh. */
class PackImpact {
  readonly chest = new Vector3();
  readonly catch = new Vector3();
  private readonly push = new Vector3();
  private readonly follow = new Vector3();
  time = Infinity;
  swing = 0;

  start(r: Runner, dir?: Vector3Like, point?: Vector3Like) {
    const c = Math.cos(r.yaw), s = Math.sin(r.yaw);
    const length = dir && Math.hypot(dir.x,dir.z);
    const x = dir && length ? (dir.x*c-dir.z*s)/length : 0;
    const z = dir && length ? (dir.x*s+dir.z*c)/length : -1;
    const side = point ? limit(((point.x-r.position.x)*c-(point.z-r.position.z)*s)/(.4*r.size),1) : 0;
    const height = point ? (point.y-r.position.y)/r.size : 1.5;
    const head = height > 1.91-.85*r.crouch;
    const leg = height < .94-.44*r.crouch;
    const force = (leg ? 6 : head ? 15 : 13)*(1-.65*r.crouch);
    const shoulder = Math.abs(side) > .15 ? side : r.id%2 ? .38 : -.38;
    this.push.x += z*force;
    this.push.y -= z*shoulder*12;
    this.push.z -= x*force+shoulder*7;
    this.push.clampLength(0,21);
    this.follow.x += z*(head ? 13 : -5);
    this.follow.z -= x*(head ? 13 : -5);
    this.follow.y += (leg ? 5.4 : 2.35)*(1-.74*r.crouch);
    this.time = 0;
    this.swing = r.swing;
  }

  step(dt: number) {
    if (this.time === Infinity) return;
    this.time += dt;
    if (this.time >= .74) return this.reset();
    spring(this.chest,this.push,13,dt);
    spring(this.catch,this.follow,9,dt);
    this.chest.clampLength(0,.56);
    this.catch.y = Math.min(.24,this.catch.y);
  }

  reset() {
    this.time = Infinity;
    this.swing = 0;
    this.chest.setScalar(0);
    this.catch.setScalar(0);
    this.push.setScalar(0);
    this.follow.setScalar(0);
  }
}

/** A single slot in the pack. Longitudinal and lateral metres follow the
 * railway, so a pack rounding the bend cannot cut through the hillside. */
export class Runner {
  id = 0;
  active = false;
  s = 0;
  side = 0;
  lane = 0;
  flank = 1;
  offset = 0;
  age = 0;
  paceVariation = 0;
  size = 1;
  phase = 0;
  /** Blend through idle (0), shuffling (1) and pursuit (2). */
  gait = 2;
  /** Signed metres from the dark back plate while leaving a crawlway. */
  passage = Infinity;
  yaw = 0;
  hp = 0;
  recoil = 0;
  readonly shoveDirection = new Vector3();
  shoveTime = 0;
  private pushScale = 0;

  private push(dir:Vector3Like, distance:number, duration:number) {
    this.shoveDirection.copy(dir).setY(0).normalize();
    this.pushScale = distance/(duration*duration);
    this.shoveTime = duration;
  }

  shove(dir:Vector3) {
    if (!this.targetable || this.crouch || this.shoveTime) return false;
    this.push(dir,1.85,.44);
    this.impact.start(this,dir);
    this.recoil = .56;
    this.rest = .85;
    this.swing = 0;
    return true;
  }

  pushDistance(dt:number) {
    const before = this.shoveTime;
    this.shoveTime = Math.max(0,before-dt);
    return this.pushScale*(before**2-this.shoveTime**2);
  }
  swing = 0;
  rest = 0;
  /** Floor height away from the line. Unset, the rail bed decides. */
  ground?: number;
  readonly position = new Vector3();
  readonly impact = new PackImpact();

  // The sprint plants each foot for a quarter cycle. Longer legs cover
  // more ground at the same cadence. Only the railcar chase needs a burst.
  get footSpeed() { return this.size * SPRINT_STRIDE / SPRINT_CYCLE * (.84 + .12*this.paceVariation); }
  get railSpeed() { return 8.6 + this.paceVariation*4.5; }
  get alive() { return this.active && this.hp > 0; }
  get crouch() { return 1 - MathUtils.smoothstep(this.passage, TUNNEL, CLEAR); }
  get targetable() { return this.alive && this.passage > -.65*this.size; }

  wound(damage: number, dir?: Vector3Like, point?: Vector3Like, blade = false) {
    if (!this.targetable) return;
    this.impact.start(this,dir,point);
    this.hp = Math.max(0, this.hp - damage);
    this.recoil = .16;
    if (blade && dir && this.hp && !this.crouch && !this.shoveTime) {
      const force = Math.min(1,damage/64);
      this.push(dir,.10+.32*force,.10+.11*force);
      this.recoil += .16*force;
    }
    this.swing = 0;
    return !this.hp;
  }
}

export type Contact = (enemy: Runner, damage: number) => void;

/** The pursuing pack uses the normal weapon targets and player health, but a
 * shared rail corridor instead of dozens of separate path searches. */
export class Pursuit {
  readonly pack = Array.from({length:PACK_LIMIT}, () => new Runner());
  private readonly random = randomSequence(9047);
  private nextWave = 0;
  private nextClaw = 0;
  private wave = 0;
  spawned = 0;

  private spawn(r: Runner, at: number, entrance: number, flank: number, foot: boolean) {
    const rand = this.random;
    r.id = ++this.spawned;
    r.ground = undefined;
    r.gait = 2;
    r.passage = Infinity;
    r.active = true;
    r.age = r.swing = r.rest = r.recoil = r.shoveTime = 0;
    r.impact.reset();
    r.hp = rand() < .32 ? 20 : 10;
    r.size = .72 + rand()*.21;
    r.phase = rand();
    r.flank = flank;
    // Cut in across the road ahead, charge along a flank, or close from behind.
    const rear = foot ? rand() < .48 : at > SHORE+28 && rand() < .19;
    const gap = foot ? 8+rand()*13 : rear ? 10+rand()*13 : 32+rand()*25;
    r.s = Math.max(SHORE+2,Math.min(entrance-4,at+(rear ? -gap : gap)));
    r.side = flank*(rear && !foot ? 2+rand()*7 : 12+rand()*7);
    r.paceVariation = rand();
    const tail = rand() < .61;
    r.offset = tail ? -11 - rand()*14 : -8 + rand()*15;
    r.lane = flank*(tail ? rand()*4.5 : 2.44+rand()*4.6);
  }

  step(run: GreenhouseRun, p: Vector3Like, dt: number, hit: Contact) {
    if (run.stage !== "ride") {
      if (this.spawned) for (const r of this.pack) r.active = false;
      return;
    }
    if (run.distance < FIRST_WAVE) return;
    const foot = run.onFoot;
    const here = foot ? run.groundPosition(p) : relative(p,run.pose);
    const pilot = "s" in here ? here.s : run.distance + here.along;
    const safe = pilot >= run.entrance;
    this.nextWave -= dt;
    this.nextClaw -= dt;

    if (!safe && this.nextWave <= 0 && (foot || pilot < run.entrance - 31)) {
      const bias = ++this.wave%2 ? 1 : -1;
      let count = 12 + Math.floor(this.random()*9);
      for (const r of this.pack) {
        if (r.active) continue;
        this.spawn(r,pilot,run.entrance,count%3 ? bias : -bias,foot);
        if (!--count) break;
      }
      this.nextWave = foot ? 1.45 : 1.45 + this.random()*.92;
    }

    for (let i=0; i<this.pack.length; ++i) {
      const r = this.pack[i];
      if (!r.active) continue;
      const lead = r.s - pilot, across = r.side - here.side;
      if (lead < -48 || lead > 72) {
        r.active = false;
        continue;
      }
      r.impact.step(dt);
      if (!r.hp) { r.active = false; continue; }
      r.age += dt;
      r.rest -= dt;
      r.recoil = Math.max(0,r.recoil-dt);
      const range = Math.hypot(lead,across);
      const striking = r.swing > 0;
      const close = foot ? 2.08 : 3.45;
      if (!striking && !safe && !r.recoil && r.rest <= 0 && this.nextClaw <= 0 && range < close) {
        r.swing = dt;
        this.nextClaw = foot ? .72 : 3.55;
      }
      // Close the gap, then run alongside or trail behind. Slower runners
      // drop back out of view, leaving room for the next wave in the trees.
      const chase = !foot && r.age < 6.5;
      const target = foot ? pilot : run.distance + r.offset;
      const lane = foot ? here.side : r.lane + .52*Math.sin(r.phase*.8+r.age);
      let u = foot ? -lead : (chase ? run.speed : 5) + (target-r.s)*.91;
      let v = (lane - r.side)*(foot ? 1 : 1.18);
      let speed = foot ? r.footSpeed : chase ? r.railSpeed : 5.6;
      if (foot) {
        // A sprint can evade a committed swipe. Standing still is lethal.
        speed = Math.min(speed,Math.max(0,(range-1.05)*6));
        const scale = speed/Math.max(.001,range);
        u *= scale;
        v *= scale;
      }
      if (r.swing) {
        if (foot) {
          u *= .39; v *= .39;
        } else {
          u = run.speed - lead*3;
          v = (r.flank*2.18 - r.side)*5;
          speed = 14;
        }
      } else if (!foot && r.age > 6.5) u = Math.min(u,5.6);

      const f = Math.min(1,speed/Math.max(.001,Math.hypot(u,v))) * (r.recoil ? .3 : 1);
      const ds = u*f*dt, dv = v*f*dt;
      if (r.shoveTime) {
        const {dx,dz} = run.route.at(r.s);
        const {x,z} = r.shoveDirection;
        const distance = r.pushDistance(dt);
        r.s += distance*(dx*x+dz*z);
        r.side += distance*(dz*x-dx*z);
      } else {
        r.s += ds;
        r.side += dv;
      }
      r.phase = (r.phase + Math.hypot(ds,dv)/(SPRINT_STRIDE*r.size)) % 1;
      // A local separation pass keeps a dense group readable at the tail.
      for (let j=0; j<i; ++j) {
        const other = this.pack[j];
        if (!other.alive) continue;
        const x = r.s-other.s, y = r.side-other.side;
        const d2 = x*x + y*y;
        if (d2 >= .86*.86) continue;
        const push = (.86/Math.sqrt(d2+.0001)-1)*.49;
        // Once a foot attacker plants for a swipe, the pack behind it
        // mustn't carry it forward at the pilot's sprint speed.
        const weight = foot && r.swing ? 0 : foot && other.swing ? 2 : 1;
        r.s += x*push*weight; r.side += y*push*weight;
        other.s -= x*push*(2-weight); other.side -= y*push*(2-weight);
      }
      const pose = run.route.at(r.s);
      const heading = r.swing || (foot && range < 1.5) ? Math.atan2(-across,-lead) : Math.atan2(v,u);
      const yaw = Math.atan2(pose.dx,pose.dz) + heading;
      r.yaw = r.age === dt ? yaw : r.yaw + limit(Math.atan2(Math.sin(yaw-r.yaw),Math.cos(yaw-r.yaw)),dt*9);
    }
    for (const r of this.pack) {
      if (!r.alive) continue;
      // Separation at the back of a crowd must not push its front rank
      // through the pilot. Keep room to see and aim even when surrounded.
      if (foot) {
        const u = r.s-pilot, v = r.side-here.side;
        const gap = Math.hypot(u,v);
        if (gap < 1.14) {
          r.s = pilot + 1.14*u/(gap || 1);
          r.side = here.side + 1.14*(gap ? v/gap : r.flank);
        }
      }
      r.s = Math.max(SHORE+.4,Math.min(run.entrance-.85, r.s));
      if (r.s > run.distance + TAIL-.5 && r.s < run.distance+3.5) {
        r.side = Math.sign(r.side || r.flank)*Math.max(2.17,Math.abs(r.side));
      }
      const pose = run.route.at(r.s);
      const leap = !foot && r.swing ? Math.sin(Math.PI*r.swing/SWIPE) * .65 : 0;
      r.position.set(pose.x + pose.dz*r.side,railFloor(r.side)+leap,pose.z-pose.dx*r.side);
      if (r.swing) {
        if (!safe && r.swing <= CLAW_IMPACT && r.swing+dt > CLAW_IMPACT &&
          Math.hypot(r.s-pilot,r.side-here.side) < (foot ? 1.86 : 2.55) && p.y-r.position.y < 2.28) {
          hit(r,foot ? 16 : 5);
        }
        r.swing += dt;
        if (r.swing >= SWIPE) { r.swing = 0; r.rest = .46; }
      }
    }
  }
}
