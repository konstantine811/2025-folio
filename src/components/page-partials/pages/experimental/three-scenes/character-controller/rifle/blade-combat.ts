import { MathUtils, Vector3 } from "three";
import { lowMove, PAIR_CHAIN, pairMove, PLUNGE, swordMove, type SwordMove } from "./sword-moves";
import type { BladeBlow } from "./rifle-targets";
import { CUT_TIME, SAW_PERIOD, type Blade, type SawPose } from "./weapons";

export type Technique = "light" | "heavy" | "spin" | "kick";
type Action = SawPose & { cooldown:number; sinceShot:number; trigger:boolean; kickCooldown:number };
const combo = [0, 1, 2];
const spinTime = 1.65;
/** Farther than this from a body on the ground the sword leaps at once. */
const LEAP_FROM = 2.05;
// A click during the swing continues the series. Mashing is not required.
const BUFFER = .5;
/** Clip time at which a strike from a height waits with the blade raised. */
export const RAISED = .33;
/** A fall shorter than this, in seconds, is an ordinary cut. */
const PLUNGE_FROM = .16;
/** The raised blade comes down in the last moments of the fall. */
const SMASH = .12;

/** Attack indices select the slash, return, finisher (a thrust for a riposte
 * of the long sword), chop and full turn. The pair has four cuts in its series. Their contact stays in clip time. */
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
  /** Recorded long-sword move on screen, how much of it the body shows and
   * whether the series runs on into the next cut. */
  move: SwordMove = swordMove(0,false);
  weight = 0;
  flow = 0;
  flowing = false;
  /** How far the pair is turned over in the fists, point down: 0–1. */
  flip = 0;
  /** World yaw of the strike, locked onto an enemy by sword-lunge.ts. */
  yaw?: number;
  swept = 0;
  /** Looks for a body on the ground in front of the player (sword-lunge.ts). */
  scan?: () => { distance: number } | undefined;
  /** The strike goes down into a body on the ground, `slam` with a leap. */
  low = false;
  slam = false;
  landed = false;
  /** Seconds until the feet reach the ground. Unset while standing (sword-lunge.ts). */
  air?: number;
  /** Falling on the enemy with the blade overhead. It lands together with the feet. */
  plunge = false;
  /** Metres of the current fall, the weight of that strike. */
  drop = 0;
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

  /** World ends of the edge on screen, from the trail, for the strike `serial`. */
  readonly edge = { base:new Vector3(), tip:new Vector3(), serial:-1 };

  /** What the current strike does to a body. The freeze stays within five to
   * eight frames: a longer one reads as a dropped frame, not as weight. */
  blow(weapon:Blade, attack:number): BladeBlow {
    const force = (this.plunge ? 2.1 : this.slam ? 2.1 : this.low ? 1.25 : attack===3 ? 1.4 : this.riposte ? 1.22 : attack===4 ? .87 : attack===2 ? .9 : 1)
      * (weapon==="dual" ? .68 : 1);
    return {force, stop:.07+.03*force, side:this.low ? 0 : attack===1 ? -1 : attack===2 || attack===3 ? 0 : 1};
  }

  // Only a confirmed hit can arrest the edge. A spinning attack can
  // contact a whole group, but should never stall once per opponent.
  connect(weapon:Blade, attack:number, metal:boolean) {
    if (this.contact) return;
    this.contact = true;
    const {force, stop, side} = this.blow(weapon,attack);
    return {force, pause:stop+(metal ? .012 : 0), side};
  }

  reset() {
    this.request = undefined;
    this.chain = this.chainTime = this.guardAge = this.counter = this.special = this.swept = 0;
    this.riposte = this.contact = this.low = this.slam = this.plunge = false;
    this.air = undefined;
    this.phase = Infinity;
    this.load = 0;
    this.struck.clear();
    this.weight = this.flow = this.flip = 0;
    this.flowing = false;
    this.yaw = undefined;
  }

  private follow(r: Action, blocking: boolean, dt: number) {
    const strike = r.cooldown > 0 && !r.kick && !r.groundCut;
    this.flowing = strike && !blocking && r.attack < 2 && (r.trigger || this.request === "light");
    this.flow = MathUtils.damp(this.flow,this.flowing ? 1 : 0,18,dt);
    const target = strike ? Math.max(this.flow,1-MathUtils.smoothstep(r.sinceShot,.72,1.08)) : 0;
    this.weight = target > this.weight ? Math.min(target,this.weight+dt/.15) : Math.max(target,this.weight-dt/.16);
    const { sinceShot:t } = r;
    this.flip = strike && this.move.flip ? MathUtils.smoothstep(t,.02,.22)*(1-MathUtils.smoothstep(t,.78,1.02)) : 0;
  }

  queue(move: Technique, r: Action) {
    if ((move !== "kick" && r.cooldown / this.rate > BUFFER && this.air === undefined) || (move === "spin" && this.special > .24)
        || (move === "kick" && r.kickCooldown > .24)) return;
    if (move !== "light" || !this.request) this.request = move;
  }

  step(r: Action, weapon: Blade, blocking: boolean, dt: number, delta: number) {
    this.advance(r,weapon,blocking,dt,delta);
    this.follow(r,blocking,dt);
  }

  /** Freeze with the blade raised for as long as the fall lasts, then bring it
   * down so that the edge and the feet land in the same frame. */
  private pace(r: Action, step: number, delta: number) {
    if (!this.plunge || r.kick || this.phase >= CUT_TIME || !r.cooldown) return step;
    const { air } = this;
    if (air === undefined) return Math.max(step,CUT_TIME-this.phase);
    const left = CUT_TIME-this.phase;
    // Up at once, so that most of the fall is the frozen pose.
    if (air > SMASH) return Math.min(step*1.9,Math.max(0,RAISED-this.phase));
    // Late: hurry. Never through the target before the feet are down.
    return Math.min(left-.012,Math.max(step,left*delta/Math.max(air,delta)));
  }

  private advance(r: Action, weapon: Blade, blocking: boolean, dt: number, delta: number) {
    this.special = Math.max(0,this.special-dt);
    this.counter = Math.max(0,this.counter-dt);
    this.chainTime = Math.max(0,this.chainTime-dt);
    r.deflect = Math.max(0,r.deflect-dt/.21);
    const step = this.pace(r,Math.min(.16,delta)*this.rate,delta);
    const before = r.sinceShot;
    this.phase += step;
    r.sinceShot = this.stroke(this.phase);
    r.cooldown = Math.max(0,r.cooldown-step);
    // Keep a hit frame even at low FPS. Never skip a whole stroke on resume.
    if (before < CUT_TIME && r.sinceShot >= CUT_TIME) {
      this.phase = r.sinceShot = CUT_TIME;
      r.cooldown = SAW_PERIOD - CUT_TIME;
    }
    // The guard may interrupt the recovery, never the cut itself.
    if (blocking && !r.kick && r.sinceShot > .68) r.cooldown = 0;
    const raising = blocking && !r.cooldown;
    this.guardAge = raising ? this.guardAge+dt : 0;
    r.guard = raising ? Math.min(1,r.guard+dt/.11) : Math.max(0,r.guard-dt/.085);
    if (r.cooldown) return;
    r.groundCut = undefined;
    r.kick = undefined;
    const move = this.request ?? (r.trigger ? "light" : undefined);
    if ((blocking || r.guard > 0) && move !== "kick") return;
    if (!move || (move === "spin" && this.special) || (move === "kick" && r.kickCooldown)) return;
    this.request = undefined;
    this.struck.clear();
    this.swept = 0;
    this.serial++;
    this.contact = false;
    this.riposte = this.counter > 0 && move === "light";
    this.counter = 0;
    if (!this.chainTime || this.riposte || move !== "light") this.chain = 0;
    const pair = weapon === "dual", chain = this.chain, series = pair ? PAIR_CHAIN : combo;
    r.attack = this.riposte ? 2 : move === "spin" ? 4 : move === "heavy" ? 3 : series[chain];
    const lying = this.riposte || move === "kick" || move === "spin" ? undefined : this.scan?.();
    this.low = !!lying;
    this.plunge = this.air !== undefined && this.air > PLUNGE_FROM && (move === "light" || move === "heavy");
    this.slam = this.plunge || !pair && !!lying && (move === "heavy" || this.chain === 2 || lying.distance > LEAP_FROM);
    this.landed = false;
    if (this.slam || (pair && lying)) {
      r.attack = 3;
      this.chain = series.length-1;
    }
    if (move === "kick") {
      r.kick = "push";
      r.kickCooldown = 1.05;
    }
    if (move === "spin") this.special = spinTime;
    if (!r.kick) this.move = pair ? pairMove(chain,r.attack,{riposte:this.riposte,low:this.low,plunge:this.plunge}) : this.plunge ? PLUNGE : lying ? lowMove(r.attack) : swordMove(r.attack,this.riposte);
    const seconds = r.kick ? .72 : this.move.seconds;
    this.chain = move === "light" && !this.riposte ? (this.chain+1)%series.length : 0;
    this.chainTime = seconds + .43;
    this.rate = SAW_PERIOD/seconds;
    this.load = r.kick || move==="spin" || this.plunge ? 0 : (move==="heavy" ? .3 : pair ? .08 : .2);
    this.phase = r.sinceShot = 0;
    r.cooldown = SAW_PERIOD;
  }
}
