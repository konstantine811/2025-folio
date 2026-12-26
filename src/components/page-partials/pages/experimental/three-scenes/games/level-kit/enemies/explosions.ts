import type { Vector3 } from "three";

/** Blasts that do not come from the player's hand. `FieldWeapons` owns the
 * effect and the damage of every explosion and empties this queue once a frame. */
const queue:Vector3[]=[];
export const explode=(at:Vector3)=>{ queue.push(at.clone()); };
export const nextExplosion=()=>queue.shift();
export const clearExplosions=()=>{ queue.length=0; };
