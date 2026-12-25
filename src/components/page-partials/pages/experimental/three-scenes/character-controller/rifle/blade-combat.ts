import { CUT_TIME, SAW_PERIOD, WEAPONS, type Blade, type SawPose } from "./weapons";

export type Technique = "light" | "heavy" | "spin" | "kick";
type Action = SawPose & { cooldown:number; sinceShot:number; trigger:boolean; kickCooldown:number };
const combo = [0, 1, 2];
const spinTime = 1.65;

/** Attack indices select the existing Mixamo slash, return, thrust, chop
 * and full turn. Their shared contact frame stays in clip time. */
export class BladeCombat {
  request?: Technique;
  chain = 0;
  chainTime = 0;
  guardAge = 0;
  counter = 0;
  special = 0;
  riposte = false;
  serial = 0;
  rate = 1;
  readonly struck = new Set<string>();
  swept = 0;
  private contact = false;
  private phase = Infinity;
  private load = 0;

  // Fast through contact, slower at the top of the backswing and on
  // recovery. Remap the shared clock so IK, trails and damage agree.
  private stroke(t:number) {
    if (!this.load || t >= SAW_PERIOD) return t;
    const offset = (t-CUT_TIME)/.24;
    const fade = Math.max(0,1-offset*offset);
    return t + this.load*.24*offset*fade*fade;
  }

  // Only a confirmed hit can arrest the edge. A spinning attack can
  // contact a whole group, but should never stall once per opponent.
  connect(weapon:Blade, attack:number, metal:boolean) {
    if (this.contact) return;
    this.contact = true;
    const force = (attack===3 ? 1.4 : this.riposte ? 1.22 : attack===4 ? .87 : attack===2 ? .9 : 1)
      * (weapon==="dual" ? .68 : 1);
    return {force, pause:(metal ? .082 : .064)*force, side:attack===1 ? -1 : attack===2 || attack===3 ? 0 : 1};
  }

  reset() {
    this.request = undefined;
    this.chain = this.chainTime = this.guardAge = this.counter = this.special = this.swept = 0;
    this.riposte = this.contact = false;
    this.phase = Infinity;
    this.load = 0;
    this.struck.clear();
  }

  queue(move: Technique, r: Action) {
    if (r.cooldown / this.rate > .24 || (move === "spin" && this.special > .24)
        || (move === "kick" && r.kickCooldown > .24)) return;
    if (move !== "light" || !this.request) this.request = move;
  }

  step(r: Action, weapon: Blade, blocking: boolean, dt: number, delta: number) {
    this.special = Math.max(0,this.special-dt);
    this.counter = Math.max(0,this.counter-dt);
    this.chainTime = Math.max(0,this.chainTime-dt);
    r.deflect = Math.max(0,r.deflect-dt/.21);
    const step = Math.min(.16,delta)*this.rate;
    const before = r.sinceShot;
    this.phase += step;
    r.sinceShot = this.stroke(this.phase);
    r.cooldown = Math.max(0,r.cooldown-step);
    // Keep a hit frame even at low FPS. Never skip a whole stroke on resume.
    if (before < CUT_TIME && r.sinceShot >= CUT_TIME) {
      this.phase = r.sinceShot = CUT_TIME;
      r.cooldown = SAW_PERIOD - CUT_TIME;
    }
    const raising = blocking && !r.cooldown;
    this.guardAge = raising ? this.guardAge+dt : 0;
    r.guard = raising ? Math.min(1,r.guard+dt/.11) : Math.max(0,r.guard-dt/.085);
    if (r.cooldown) return;
    r.groundCut = undefined;
    r.kick = undefined;
    if (blocking || r.guard > 0) return;
    const move = this.request ?? (r.trigger ? "light" : undefined);
    if (!move || (move === "spin" && this.special) || (move === "kick" && r.kickCooldown)) return;
    this.request = undefined;
    this.struck.clear();
    this.swept = 0;
    this.serial++;
    this.contact = false;
    this.riposte = this.counter > 0 && move === "light";
    this.counter = 0;
    if (!this.chainTime || this.riposte || move !== "light") this.chain = 0;
    const pair = weapon === "dual";
    r.attack = this.riposte ? 2 : move === "spin" ? 4 : move === "heavy" ? 3 : combo[this.chain];
    if (move === "kick") {
      r.kick = "push";
      r.kickCooldown = 1.05;
    }
    if (move === "spin") this.special = spinTime;
    const seconds = this.riposte ? .43 : r.kick ? .72 : move === "spin" ? (pair ? .93 : 1.12)
      : move === "heavy" ? (pair ? .76 : .94) : 1/WEAPONS[weapon].fireRate + (r.attack === 2 ? .09 : 0);
    this.chain = move === "light" && !this.riposte ? (this.chain+1)%combo.length : 0;
    this.chainTime = seconds + .43;
    this.rate = SAW_PERIOD/seconds;
    this.load = r.kick || move==="spin" ? 0 : (move==="heavy" ? .52 : pair ? .2 : .32);
    this.phase = r.sinceShot = 0;
    r.cooldown = SAW_PERIOD;
  }
}
