import type { Collider } from "@dimforge/rapier3d-compat";
import type { RapierContext } from "@react-three/rapier";
import { MathUtils, Quaternion, Vector3, type Vector3Like } from "three";
import { FIRE_JOINTS, hitTarget, rifleTarget, TARGET_GROUP, targetOf } from "../../../character-controller/rifle/rifle-targets";
import { WEAPONS } from "../../../character-controller/rifle/weapons";
import { groups, LAYER, SCENERY_QUERY } from "../physics-layers";

type Physics = Pick<RapierContext,"world"|"rapier">;
const VICTIMS = groups(LAYER.player,[TARGET_GROUP]);
const CONTACT = groups(LAYER.player,[TARGET_GROUP,LAYER.scenery]);
export const FLAME_RANGE = 9;
export const BLAST_RANGE = 5.4;
export const FUSE = 1.55;
const BURN_TIME = 2.4, TICK = .4;
type Target = NonNullable<ReturnType<typeof rifleTarget>>;
export type Burning = {
  target: Target; points: Vector3[]; dir:Vector3;
  remaining:number; tick:number; age:number; pieces:boolean;
};

export function grenade(position: Vector3, aim: Vector3) {
  const velocity = aim.clone().normalize().multiplyScalar(12.5);
  velocity.y += 4.1;
  return { position:position.clone(), velocity, age:0, resting:false };
}
export type Grenade = ReturnType<typeof grenade>;

/** Both the instanced pack and regular enemies expose shot sensors. Query
 * these once per pulse, then leave Rapier before spawning any ragdolls. */
export function areaWeapons({world,rapier}: Physics) {
  const rotation = new Quaternion(), shell = new rapier.Ball(.072);
  const ray = new rapier.Ray(new Vector3(),new Vector3());
  const flame = new rapier.Ball(FLAME_RANGE), blast = new rapier.Ball(BLAST_RANGE);
  const path = new Vector3(), normal = new Vector3();
  const victims = new Map<string,Vector3Like>();
  const burning = new Map<string,Burning>();
  function ignite(id:string,dir:Vector3) {
    const target=rifleTarget(id);
    if (!target?.firePoints) return;
    const previous=burning.get(id);
    if (previous?.target===target) {
      previous.remaining=BURN_TIME;
      previous.dir.copy(dir);
    } else burning.set(id,{target,points:FIRE_JOINTS.map(()=>new Vector3()),dir:dir.clone(),
      remaining:BURN_TIME,tick:TICK,age:0,pieces:false});
  }
  function burn(dt:number) {
    for (const [id,b] of burning) {
      const {target,points,dir}=b;
      const state=target.firePoints?.(points);
      if (!state || (state==="alive" && (target!==rifleTarget(id) || target.aim?.alive()===false))) {
        burning.delete(id);
        continue;
      }
      if (state==="pieces" && !b.pieces) {
        b.pieces=true;
        b.remaining=.86;
      }
      b.age+=dt;
      b.tick-=Math.min(dt,b.remaining);
      b.remaining-=dt;
      while (!b.pieces && b.tick<=1e-7) {
        b.tick+=TICK;
        target.onHit({point:points[0].clone(),dir,normal:dir.clone().negate(),damage:2});
        if (target.firePoints?.(points)!=="alive" || target.aim?.alive()===false) break;
      }
      if (b.remaining<=1e-7) burning.delete(id);
    }
    return burning.values();
  }
  // A drum hides nobody: neither itself, nor its neighbours when it blows up.
  const solid = (c:Collider) => !(c.parent()?.userData as {prop?:boolean}|undefined)?.prop;
  function visible(from: Vector3Like, to: Vector3Like) {
    path.subVectors(to,from);
    const range=path.length();
    if (range<.001) return true;
    ray.origin=from;
    ray.dir=path.divideScalar(range);
    return !world.castRay(ray,range,true,undefined,SCENERY_QUERY,undefined,undefined,solid);
  }
  function damage(origin: Vector3, axis?: Vector3, length=BLAST_RANGE) {
    victims.clear();
    world.intersectionsWithShape(origin,rotation,axis ? flame : blast,collider=>{
      const id=targetOf(collider.parent()?.userData);
      if (id && !victims.has(id)) victims.set(id,collider.translation());
      return true;
    },undefined,VICTIMS);
    for (const [id,center] of victims) {
      const dir=new Vector3().subVectors(center,origin);
      const distance=dir.length();
      if (axis) {
        // Use the horizontal width of a torso and the full height of
        // its capsule. A camera aimed at the head still heats that body.
        const along=dir.dot(axis);
        if (along<-.28 || along>length+.32) continue;
        path.copy(dir).addScaledVector(axis,-along);
        const radius=.41+.17*Math.max(0,along);
        if (Math.hypot(path.x,path.z)>radius || Math.abs(path.y)>radius+.55) continue;
      } else if (distance>length) continue;
      if (!visible(origin,center)) continue;
      dir.normalize();
      if (!dir.lengthSq()) dir.set(0,0,1);
      const point=new Vector3().copy(center).addScaledVector(dir,-.26);
      const amount=axis ? WEAPONS.flamethrower.damage : Math.round(115-100*MathUtils.smoothstep(distance,1,length));
      if (axis) ignite(id,dir);
      hitTarget(id,{dir,point,normal:dir.clone().negate(),damage:amount});
    }
  }
  function spray(muzzle: Vector3, target: Vector3) {
    const axis=new Vector3().subVectors(target,muzzle).normalize();
    ray.origin=muzzle;
    ray.dir=axis;
    const length=world.castRay(ray,FLAME_RANGE,true,undefined,SCENERY_QUERY)?.timeOfImpact ?? FLAME_RANGE;
    damage(muzzle,axis,length);
    return {axis,length};
  }
  function advance(g: Grenade, dt: number) {
    g.age+=dt;
    if (g.age>=FUSE) return true;
    // Sweep every substep, even on a slow frame at the airlock.
    while (dt>0 && !g.resting) {
      const step=Math.min(dt,1/90);
      dt-=step;
      g.velocity.y-=14*step;
      const hit=world.castShape(g.position,rotation,g.velocity,shell,0,step,true,undefined,CONTACT);
      if (!hit) {
        g.position.addScaledVector(g.velocity,step);
        continue;
      }
      g.position.addScaledVector(g.velocity,hit.time_of_impact);
      if (targetOf(hit.collider.parent()?.userData)) return true;
      normal.copy(hit.normal1).normalize();
      if (normal.dot(g.velocity)>0) normal.negate();
      g.position.addScaledVector(normal,.004);
      g.velocity.reflect(normal).multiplyScalar(.47);
      if (normal.y>.55 && g.velocity.lengthSq()<1.5) g.resting=true;
    }
    return false;
  }
  return {spray,burn,advance,visible,detonate:(point:Vector3)=>damage(point)};
}
