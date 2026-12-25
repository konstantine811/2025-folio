import type { Ray, World } from "@dimforge/rapier3d-compat";
import { Vector3, type Vector3Like } from "three";
import { rifleTarget, targetOf, type TargetHit } from "./rifle-targets";
import { groundSawTarget } from "./saw-contact";
import type { rifleRuntime } from "./rifle-store";
import { CUT_TIME, WEAPONS, type Blade } from "./weapons";

type Contact = TargetHit & { target:string; damage:number };
const up = new Vector3(0,1,0);

/** Sweep each sector exactly once, including sectors crossed between two
 * frames. A single ray stops at the nearest body or scenery. */
export function bladeContacts(world:World, ray:Ray, filter:number, player:Vector3Like, facing:Vector3,
  weapon:Blade, r:typeof rifleRuntime, apply:(hit:Contact)=>void) {
  const b = r.blades, pair = weapon === "dual", kick = !!r.kick;
  const spin = r.attack === 4 && !kick, narrow = r.attack === 2 || r.attack === 3;
  const t = r.sinceShot;
  const first = spin ? .19 : CUT_TIME;
  if (t < first || b.swept >= 1) return;
  const prev = b.swept;
  b.swept = spin ? Math.min(1,(t-first)/.54) : 1;
  const damage = WEAPONS[weapon].damage * (b.riposte ? 2.5 : r.attack === 3 ? 2 : spin ? 1.25 : r.attack === 2 ? 1.4 : 1);
  if (r.groundCut) {
    const hit = groundSawTarget(world,ray,filter,player,facing,r.groundCut.target);
    if (hit) apply({...hit,damage});
    return;
  }
  const origin = new Vector3().copy(player);
  origin.y += kick ? .06 : .21;
  const forward = facing.clone().setY(0).normalize();
  const range = kick ? 1.56 : (pair ? 1.52 : 1.89) + (r.attack === 2 ? .19 : spin ? .14 : 0);
  const arc = kick ? .46 : narrow ? .35 : pair ? 1.03 : .88;
  const steps = spin ? 64 : 16;
  const dir = new Vector3();
  ray.origin = origin;
  // In the paired turn the opposite hand passes a half turn earlier.
  // Share struck across both edges so overlapping arcs never double damage.
  const edges = spin && pair ? 2 : 1;
  for (let sample=Math.floor(prev*steps)*edges; sample<Math.floor(b.swept*steps)*edges; sample++) {
    const i = Math.floor(sample/edges);
    // Test centre first for a focused strike. Spin passes through front at CUT_TIME.
    const angle = spin ? (i/steps-.5)*2*Math.PI + sample%edges*Math.PI : Math.ceil(i/2)*(i%2 ? 1 : -1)*arc*2/steps;
    dir.copy(forward).applyAxisAngle(up,angle);
    ray.dir = dir;
    const hit = world.castRayAndGetNormal(ray,range,true,undefined,filter);
    const target = hit && targetOf(hit.collider.parent()?.userData);
    if (!hit || !target || b.struck.has(target)) continue;
    const victim = rifleTarget(target);
    if (!victim) continue;
    b.struck.add(target);
    if (kick) {
      if (victim.shove?.(dir.clone())) return;
      if (victim.aim?.kick && victim.aim.canKick?.()) {
        victim.aim.kick(dir.clone());
        return;
      }
      continue;
    }
    apply({saw:spin || r.attack===3 || b.riposte, target, damage, dir:dir.clone(), point:origin.clone().addScaledVector(dir,hit.timeOfImpact),
      normal:new Vector3().copy(hit.normal)});
    if (narrow) return;
  }
}
