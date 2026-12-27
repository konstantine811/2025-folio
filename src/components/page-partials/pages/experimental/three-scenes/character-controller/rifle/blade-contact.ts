import { Ball, type Ray, type World } from "@dimforge/rapier3d-compat";
import { MathUtils, Vector3, type Vector3Like } from "three";
import { rifleTarget, TARGET_GROUP, targetOf, type TargetHit } from "./rifle-targets";
import { kickContact } from "./boot-kick";
import { groundBladeTargets, groundSawTarget } from "./saw-contact";
import type { rifleRuntime } from "./rifle-store";
import { CUT_TIME, WEAPONS, type Blade } from "./weapons";

type Contact = TargetHit & { target:string; damage:number };
const up = new Vector3(0,1,0);
const across = new Vector3();

/** The sweep is level. Put the contact at the height where the edge on screen
 * meets the body, so that the wound opens under the steel. */
function meetEdge({edge,serial}:typeof rifleRuntime.blades, point:Vector3, feet?:Vector3) {
  if (edge.serial !== serial || !feet) return;
  across.subVectors(edge.tip,edge.base);
  const flat = across.x**2+across.z**2;
  const t = flat < 1e-4 ? .5 : ((point.x-edge.base.x)*across.x+(point.z-edge.base.z)*across.z)/flat;
  point.y = MathUtils.clamp(edge.base.y+across.y*MathUtils.clamp(t,0,1), Math.max(feet.y+.85,point.y-.4), Math.min(feet.y+2.1,point.y+.6));
}

// The turn accelerates through the first half of the Mixamo pivot.
// These keys are fractions of a revolution measured at the blade tip.
function turnProgress(t:number) {
  const start = .18, half = .31, threeQuarters = .405;
  if(t<half) return .5*(t-start)/(half-start);
  if(t<threeQuarters) return .5+.25*(t-half)/(threeQuarters-half);
  return Math.min(1,.75+.25*(t-threeQuarters)/(.63-threeQuarters));
}

// The same for the leaping turn of the long sword, from the right shoulder.
function leapProgress(t:number) {
  const [a,b,c,d] = [.30,CUT_TIME,.54,.595];
  if(t<b) return .3*(t-a)/(b-a);
  if(t<c) return .3+.49*(t-b)/(c-b);
  return Math.min(1,.79+.21*(t-c)/(d-c));
}

// Rapier packs the own groups into the high half and the mask into the low one.
const VICTIMS = 1<<16 | 1<<TARGET_GROUP;
const BLAST = 2.5;
/** A strike from a height: whoever stands under the edge takes all of it,
 * everybody around is thrown outwards by the landing. */
function plungeContacts(world:World, ray:Ray, filter:number, player:Vector3Like, forward:Vector3, drop:number,
  r:typeof rifleRuntime, stop:number, damage:number, apply:(hit:Contact)=>void) {
  const found:{target:string;at:Vector3;away:number;edge:boolean}[] = [];
  world.intersectionsWithShape(player,{x:0,y:0,z:0,w:1},new Ball(BLAST),collider=>{
    const body = collider.parent(), target = targetOf(body?.userData);
    if (!body || !target || r.blades.struck.has(target) || (body.userData as {prop?:boolean}).prop) return true;
    const at = new Vector3().copy(body.worldCom?.() ?? body.translation());
    at.y = MathUtils.clamp(collider.translation().y,player.y-.6,player.y+.5);
    const x = at.x-player.x, z = at.z-player.z, away = Math.hypot(x,z);
    r.blades.struck.add(target);
    ray.origin = player;
    ray.dir = at.clone().sub(player).normalize();
    if (away > .3 && world.castRay(ray,away,true,undefined,filter,undefined,undefined,
      c=>!targetOf(c.parent()?.userData))) return true;
    found.push({target,at,away,edge:away < .55 || (away < 1.95 && (x*forward.x+z*forward.z)/away > .8)});
    return true;
  },undefined,VICTIMS);
  const power = 1+Math.min(1,drop/6);
  for (const {target,at,edge} of found.sort((a,b)=>Number(b.edge)-Number(a.edge) || a.away-b.away)) {
    const out = at.clone().sub(player).setY(0);
    if (out.lengthSq() < .01) out.copy(forward);
    out.normalize();
    const dir = edge ? out.clone().setY(-.75).normalize() : out.clone();
    const aim = rifleTarget(target)?.aim;
    const point = at.clone().addScaledVector(out,-.36);
    if (edge) point.y += .35;
    apply({target,saw:edge,damage:damage*(edge ? power : .4*power),dir,point,normal:out.clone().negate()});
    if (aim?.alive() && aim.canKick?.()) aim.kick?.(out,stop);
  }
}

/** Sweep each sector exactly once, including sectors crossed between two
 * frames. A single ray stops at the nearest body or scenery. */
export function bladeContacts(world:World, ray:Ray, filter:number, player:Vector3Like, facing:Vector3,
  weapon:Blade, r:typeof rifleRuntime, apply:(hit:Contact)=>void) {
  const b = r.blades, pair = weapon === "dual", kick = !!r.kick;
  const spin = r.attack === 4 && !kick, finisher = r.attack === 2 && !pair && !b.riposte;
  const narrow = (r.attack === 2 && !finisher) || r.attack === 3 || b.low;
  const t = r.sinceShot;
  const slash = !narrow && !spin && !kick && !r.groundCut;
  const reverse = !b.low && (r.attack===1 || finisher);
  const first = spin ? (pair ? .18 : .30) : slash ? (reverse ? .37 : .35) : CUT_TIME;
  if (t < first || b.swept >= 1) return;
  const prev = b.swept;
  b.swept = spin ? (pair ? turnProgress(t) : leapProgress(t)) : slash ? Math.min(1,(t-first)/(pair ? .25 : .21)) : 1;
  if (kick) {
    kickContact(world,ray,filter,player,facing);
    return;
  }
  const damage = WEAPONS[weapon].damage * (b.slam ? 3.2 : b.low ? 1.5 : b.riposte ? 2.5 : r.attack === 3 ? 2 : spin ? 1.25 : r.attack === 2 ? 1.4 : 1);
  if (r.groundCut) {
    const hit = groundSawTarget(world,ray,filter,player,facing,r.groundCut.target);
    if (hit) apply({...hit,damage});
    return;
  }
  if (b.plunge) {
    plungeContacts(world,ray,filter,player,facing.clone().setY(0).normalize(),b.drop,r,b.blow(weapon,r.attack).stop,damage,apply);
    return;
  }
  if (b.low) {
    const found = groundBladeTargets(world,ray,filter,player,facing,b.slam);
    for (const hit of found) apply({...hit,damage});
    // It may have got up in the meantime. Then the edge meets it standing.
    if (found.length) return;
  }
  const origin = new Vector3().copy(player);
  origin.y += .21;
  const forward = facing.clone().setY(0).normalize();
  const range = (pair ? 1.52 : 1.89) + (r.attack === 2 ? .19 : spin ? .14 : 0);
  const arc = narrow ? .35 : pair ? 1.03 : .88;
  const steps = spin ? 64 : slash ? 17 : 16;
  const dir = new Vector3();
  ray.origin = origin;
  // In the paired turn the opposite hand passes a half turn earlier.
  // Share struck across both edges so overlapping arcs never double damage.
  const edges = spin && pair ? 2 : 1;
  for (let sample=Math.floor(prev*steps)*edges; sample<Math.floor(b.swept*steps)*edges; sample++) {
    const i = Math.floor(sample/edges);
    // Sweep in blade order. Thrusts and chops seek the centre first.
    const angle = spin ? (i/steps-(pair ? 0 : .3))*2*Math.PI + sample%edges*Math.PI
      : slash ? (2*i/(steps-1)-1)*arc*(reverse ? -1 : 1)
      : Math.ceil(i/2)*(i%2 ? 1 : -1)*arc*2/steps;
    dir.copy(forward).applyAxisAngle(up,angle);
    ray.dir = dir;
    const hit = world.castRayAndGetNormal(ray,range,true,undefined,filter);
    const target = hit && targetOf(hit.collider.parent()?.userData);
    if (!hit || !target || b.struck.has(target)) continue;
    const victim = rifleTarget(target);
    if (!victim) continue;
    b.struck.add(target);
    // Keep the contact on the ray, but transfer momentum along the cut.
    // A return slash pulls the shoulders in the opposite direction.
    const impulse = dir.clone();
    if (!narrow) impulse.applyAxisAngle(up,spin ? .76 : reverse ? -.62 : .62);
    if (r.attack===3) impulse.setY(-.56).normalize();
    const point = origin.clone().addScaledVector(dir,hit.timeOfImpact);
    if (slash) meetEdge(b,point,victim.aim?.feet);
    apply({saw:spin || r.attack===3 || b.riposte, target, damage, dir:impulse, point,
      normal:new Vector3().copy(hit.normal)});
    // The two heavy cuts drive a survivor back and break its attack.
    if (!pair && (r.attack===3 || finisher) && victim.aim?.alive() && victim.aim.canKick?.())
      victim.aim.kick?.(dir.clone(),b.blow(weapon,r.attack).stop);
    if (narrow) return;
  }
}
