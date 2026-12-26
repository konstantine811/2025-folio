import { MathUtils, type Vector3Like } from "three";
import type { Runner } from "./pursuit";

type Route = (from:Vector3Like,to:Vector3Like)=>boolean;
type Scramble = { age:number; side:number; falling:boolean; speed:number; tier:number };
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
    if (near.length<5 || this.moving.size>=Math.min(16,Math.floor(near.length*.4))) return;
    let pick:Runner|undefined, best = 0;
    for (const r of near) {
      if (r.air || r.crouch || r.rest>0 || r.swing || r.shoveTime || r.recoil || this.has(r)) continue;
      const a = r.position, range = Math.sqrt(sq(a,p));
      if (range<1.56 || !clear(a,a)) continue;
      const dx = (p.x-a.x)/range, dz = (p.z-a.z)/range;
      let jam = 0, front = 0;
      for (const other of near) {
        if (other===r || other.air>.9) continue;
        const b = other.position, d = sq(a,b);
        if (d>2.35**2) continue;
        jam++;
        const along = (b.x-a.x)*dx+(b.z-a.z)*dz;
        if (d<1.32**2 && along>.38 && d-along*along<.65**2 && other.gait<1.85 && clear(a,b)) front++;
      }
      if (jam<3 || !front) continue;
      // Prefer pressure arriving from behind over an attacker in reach.
      const score = Math.min(8,jam)*.28+range+r.paceVariation;
      if (score>best) { pick=r; best=score; }
    }
    if (!pick) return;
    const side = this.moving.size%2 ? -1 : 1;
    this.moving.set(pick,{age:0,side:side*(.66+.34*pick.paceVariation),falling:false,speed:0,tier:1});
    this.delay = .14+.13*pick.paceVariation;
  }

  step(pack:Runner[],p:Vector3Like,dt:number,lift:number,clear:Route) {
    for (const [r,state] of this.moving) {
      if (!r.alive || lift || r.shoveTime) {
        this.moving.delete(r);
        r.rest = .55;
        continue;
      }
      if (r.recoil) state.falling=true;
      const a = r.position;
      const dx = p.x-a.x, dz = p.z-a.z, range = Math.hypot(dx,dz);
      const t = state.age += dt;
      // Spill around the edge of the front rank as forward space runs out.
      const turn = (1-smoothstep(range,1.12,2.3))*state.side*1.6;
      const yaw = Math.atan2(dx,dz)+turn;
      const angle = yaw-r.yaw;
      r.yaw += clamp(Math.atan2(Math.sin(angle),Math.cos(angle)),-8*dt,8*dt);
      const speed = (1.55+.86*r.paceVariation)*(.46+.54*smoothstep(t,.11,.44));
      let vx = speed*Math.sin(yaw), vz = speed*Math.cos(yaw);
      let height = 0, upper = 0;
      for (const other of pack) {
        if (r===other || !other.alive || sq(a,other.position)>2.5 || other.feeding || Number.isFinite(other.passage)) continue;
        const x = other.position.x-a.x, z = other.position.z-a.z;
        const layer = this.moving.get(other);
        if (layer && Math.abs(other.air-r.air)<.61) {
          const dist = Math.max(.01,Math.hypot(x,z));
          const push = Math.max(0,.89-dist)*10/dist;
          vx-=x*push; vz-=z*push;
        }
        // Make for gaps between bodies on the way down.
        if (state.falling && !other.air && r.air<1.25) {
          const dist = Math.max(.01,Math.hypot(x,z));
          const drift = Math.max(0,.76-dist)*6/dist;
          vx-=x*drift; vz-=z*drift;
        }
        // A higher layer can only ride an older, supported climber.
        // No cycles and no climbing an enemy in mid-leap or free fall.
        if (layer ? layer.age<=t || layer.falling || layer.tier!==1 || other.air<1.05 : other.air || other.climb || other.gallop) continue;
        const offset = layer ? .12 : .24;
        const sx = x+offset*Math.sin(other.yaw), sz = z+offset*Math.cos(other.yaw);
        const d = Math.hypot(sx,sz);
        if (d>1.35) continue;
        const weight = 1-smoothstep(d,.57,1.36);
        if (layer) upper = Math.max(upper,(other.air+1.03*other.size)*weight);
        else height = Math.max(height,1.94*other.size*weight);
      }
      if (upper>height && r.air>1.03 && !state.falling) {
        state.tier = 2;
        height = upper;
      }
      if (t>1.4+.6*r.paceVariation || (t>.32 && height<.22) || range>6.5) state.falling=true;
      const stride = dt*Math.min(1,3.8/Math.max(.01,Math.hypot(vx,vz)));
      const next = {x:a.x+vx*stride,y:a.y,z:a.z+vz*stride};
      if (clear(a,next)) {
        a.x=next.x;
        a.z=next.z;
      } else state.falling=true;
      if (state.falling) height=0;
      // Grip and pull on the way up, then accelerate down when support goes.
      state.speed = height>r.air ? Math.min(4.9,state.speed+34*dt) : Math.max(-6,Math.min(0,state.speed)-21*dt);
      r.air = Math.max(0,r.air+clamp(height-r.air,Math.min(0,state.speed*dt),Math.max(0,state.speed*dt)));
      a.y = r.ground!+r.air;
      const grip = Math.max(.01,smoothstep(t,0,.32));
      r.climb = grip*(state.falling ? smoothstep(r.air,0,.85) : 1);
      if (state.falling && !r.air) {
        this.moving.delete(r);
        r.rest = .85+.5*r.paceVariation;
      }
    }
    if (!lift && (this.delay-=dt)<=0) {
      this.delay=.11;
      this.recruit(pack,p,clear);
    }
  }
}
