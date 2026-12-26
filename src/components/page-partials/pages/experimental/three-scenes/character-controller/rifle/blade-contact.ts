import type { Ray, World } from "@dimforge/rapier3d-compat";
import { MathUtils, Vector3, type Vector3Like } from "three";
import { rifleTarget, targetOf, type TargetHit } from "./rifle-targets";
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
  point.y = MathUtils.clamp(edge.base.y+across.y*MathUtils.clamp(t,0,1), Math.max(feet.y+.55,point.y-.55), Math.min(feet.y+2.1,point.y+.6));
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
