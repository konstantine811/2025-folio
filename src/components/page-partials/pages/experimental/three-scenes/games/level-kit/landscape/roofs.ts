import { useEffect } from "react";
import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import { float, uniform, vec4, type ShaderNodeObject } from "three/tsl";
import type { Node } from "three/webgpu";
import type { LevelObject } from "../level.types";
import { POST_ROOMS, POST_SHELL } from "../redwall-post";

/** From the world into the post, and 1 while there is one. One building a level is enough so far. */
const inward = uniform(new Matrix4()), there = uniform(0);
/** The model stands on the middle of its box, the rooms are counted from the floor of the garage. */
const FLOOR = new Vector3(-6.825, -.9, .77);

function outward(post: LevelObject) {
  return new Matrix4().compose(new Vector3(...post.position), new Quaternion().setFromEuler(new Euler(...post.rotation)), new Vector3(...post.scale))
    .multiply(new Matrix4().makeTranslation(-FLOOR.x, -FLOOR.y, -FLOOR.z));
}
/** A place of the world, seen from the floor of the post. Changes `p`. */
export const intoPost = (p: Vector3) => p.applyMatrix4(inward.value);

/** Objects that stand still in a room of the post. */
export function inRooms(objects: LevelObject[]) {
  const post = objects.find(o => o.asset === POST_SHELL), found = new Set<LevelObject>();
  if (!post) return found;
  const into = outward(post).invert(), p = new Vector3();
  for (const o of objects) {
    if (o.type === "pointLight" || o.physics === "dynamic" || o.pickup) continue;
    p.set(...o.position).applyMatrix4(into);
    if (POST_ROOMS.some(([m, h]) => Math.abs(p.x - m[0]) < h[0] && Math.abs(p.y - m[1]) < h[1] && Math.abs(p.z - m[2]) < h[2])) found.add(o);
  }
  return found;
}

/** Tells falling snow where the rooms are. */
export function useRoofs(objects: LevelObject[]) {
  const post = objects.find(o => o.asset === POST_SHELL);
  useEffect(() => {
    there.value = post ? 1 : 0;
    if (post) inward.value.copy(outward(post)).invert();
    return () => { there.value = 0; };
  }, [post]);
}
/** 1 under the open sky, 0 in a room. `soft`: metres over which it fades. */
export function openSky(world: ShaderNodeObject<Node>, soft = .05) {
  const p = inward.mul(vec4(world, 1)).xyz;
  let inside: ShaderNodeObject<Node> = float(0);
  for (const [middle, half] of POST_ROOMS) {
    const q = p.sub(uniform(new Vector3(...middle))).abs().sub(uniform(new Vector3(...half)));
    inside = inside.max(q.x.max(q.y).max(q.z).div(-soft).clamp());
  }
  return inside.mul(there).oneMinus();
}
