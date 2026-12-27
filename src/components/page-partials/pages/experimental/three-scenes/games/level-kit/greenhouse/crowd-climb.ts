import { MathUtils, type Vector3Like } from "three";
import { hold, Slope } from "../enemies/climb-pose";
import type { Runner } from "./pursuit";

type Route = (from:Vector3Like,to:Vector3Like)=>boolean;
/** `landed` keeps the lean with which the feet met the floor. */
type Scramble = { age:number; side:number; falling:boolean; landed:number; tier:number; slope:Slope };
/** Shoulders of a full-grown body, and the most bodies on top of one another above those on the floor. */
const BACK = 1.84, TIERS = 3;
const heights = [0,0,0];
const sq = (a:Vector3Like,b:Vector3Like)=>(a.x-b.x)**2+(a.z-b.z)**2;
const {clamp,smoothstep} = MathUtils;

/** Only the runners on top change locomotion. Feet on the ground keep
 * pursuing, fighting and separating normally. Re-sample the moving backs
 * each step rather than assigning a partner or a fixed jump trajectory. */
export class CrowdClimb {
  private readonly moving = new Map<Runner,Scramble>();
  private delay = 0;

  has(r:Runner) { return this.moving.has(r); }
  clear() { this.moving.clear(); }

  private recruit(pack:Runner[],p:Vector3Like,clear:Route) {
    const near = pack.filter(r=>r.alive && !r.feeding && !Number.isFinite(r.passage) && sq(r.position,p)<36);
    // Three are enough: nobody waits for a turn while there is a back to climb.
    if (near.length<3 || this.moving.size>=Math.min(24,Math.floor(near.length*.65))) return;
    let pick:Runner|undefined, best = 0;
    for (const r of near) {
      if (r.air || r.crouch || r.rest>0 || r.swing || r.shoveTime || r.recoil || this.has(r)) continue;
      const a = r.position, range = Math.sqrt(sq(a,p));
      if (range<1 || !clear(a,a)) continue;
      // Shoulder to shoulder with the pilot the way leads over a neighbour, not over the one ahead.
      const ring = range<1.56;
      const dx = (p.x-a.x)/range, dz = (p.z-a.z)/range;
      let jam = 0, front = 0;
      for (const other of near) {
        if (other===r || other.air>.9) continue;
        const b = other.position, d = sq(a,b);
        if (d>2.35**2) continue;
        jam++;
        const along = (b.x-a.x)*dx+(b.z-a.z)*dz;
        if (ring ? d<1.45**2 && along>-.6 && !other.climb && clear(a,b)
          : d<1.45**2 && along>.38 && d-along*along<.7**2 && other.gait<1.85 && clear(a,b)) front++;
      }
      if (jam<(ring ? 1 : 2) || !front) continue;
      // Prefer pressure arriving from behind over an attacker in reach.
      const score = Math.min(8,jam)*.28+range+r.paceVariation;
      if (score>best) { pick=r; best=score; }
    }
    if (!pick) return;
    const side = this.moving.size%2 ? -1 : 1;
    this.moving.set(pick,{age:0,side:side*(.66+.34*pick.paceVariation),falling:false,landed:0,tier:1,slope:new Slope(pick.size)});
    this.delay = .05+.07*pick.paceVariation;
  }

  step(pack:Runner[],p:Vector3Like,dt:number,lift:number,clear:Route) {
    for (const [r,state] of this.moving) {
      if (!r.alive || lift || r.shoveTime) {
        this.moving.delete(r);
        r.rest = .55;
        continue;
      }
      if (r.recoil) state.falling=true;
      const a = r.position, {slope} = state;
      if (state.landed) {
        // Feet on the floor: straighten up and go straight for the pilot.
        slope.stand(dt);
        r.pitch = slope.pitch;
        r.climb = slope.pitch/state.landed;
        r.air = slope.air;
        a.y = r.ground!+r.air;
        if (r.climb) continue;
        this.moving.delete(r);
        r.air = 0;
        a.y = r.ground!;
        r.rest = .12+.3*r.paceVariation;
        continue;
      }
      const dx = p.x-a.x, dz = p.z-a.z, range = Math.hypot(dx,dz);
      const t = state.age += dt;
      // Spill around the edge of the front rank as forward space runs out.
      const turn = (1-smoothstep(range,1.12,2.1))*state.side*.8;
      const yaw = Math.atan2(dx,dz)+turn;
      const angle = yaw-r.yaw;
      r.yaw += clamp(Math.atan2(Math.sin(angle),Math.cos(angle)),-4.5*dt,4.5*dt);
      const speed = state.falling ? 0 : (1.15+.5*r.paceVariation)*(.4+.6*smoothstep(t,.05,.4))*(.45+.55*Math.cos(slope.pitch));
      let vx = speed*Math.sin(yaw), vz = speed*Math.cos(yaw), below = 0;
      heights.fill(0);
      for (const other of pack) {
        if (r===other || !other.alive || sq(a,other.position)>5.8 || other.feeding || Number.isFinite(other.passage)) continue;
        const x = other.position.x-a.x, z = other.position.z-a.z, dist = Math.max(.01,Math.hypot(x,z));
        const layer = this.moving.get(other);
        // Side by side on one level they shoulder each other away. On the way down it makes for a gap.
        const push = layer ? Math.abs(other.air-r.air)<.32 ? Math.max(0,.72-dist)*9/dist : 0
          : state.falling && !other.air ? Math.max(0,.86-dist)*7/dist : 0;
        vx-=x*push; vz-=z*push;
        // A higher layer can only ride an older, supported climber.
        // No cycles and no climbing an enemy in mid-leap or free fall.
        if (layer ? layer.age<=t || layer.falling || layer.tier>=TIERS || other.air<.9 : other.air || other.climb || other.gallop) continue;
        const bearer = {position:other.position,yaw:other.yaw,size:other.size,back:BACK*other.size,layer:layer && other};
        slope.probes(a,r.yaw,(x,z,part) => {
          const height = hold(bearer,x,z);
          if (height<=heights[part]) return;
          heights[part] = height;
          if (!part) below = layer?.tier ?? 0;
        });
      }
      state.tier = below+1;
      if (t>3.4+2.4*r.paceVariation || (t>.9 && Math.max(...heights)<.25) || range>6.5) state.falling=true;
      const stride = dt*Math.min(1,3.4/Math.max(.01,Math.hypot(vx,vz)));
      const next = {x:a.x+vx*stride,y:a.y,z:a.z+vz*stride};
      if (clear(a,next)) {
        a.x=next.x;
        a.z=next.z;
      } else state.falling=true;
      if (slope.settle(heights,state.falling,dt)) state.landed = slope.pitch;
      r.air = slope.air;
      r.pitch = slope.pitch;
      a.y = r.ground!+r.air;
      r.climb = Math.max(.01,smoothstep(t,0,.2));
    }
    if (!lift && (this.delay-=dt)<=0) {
      this.delay=.07;
      this.recruit(pack,p,clear);
    }
  }
}
