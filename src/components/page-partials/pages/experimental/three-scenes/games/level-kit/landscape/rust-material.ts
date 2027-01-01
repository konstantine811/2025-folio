import { Color } from "three";
import { MeshStandardNodeMaterial } from "three/webgpu";
import { abs, cameraPosition, cameraViewMatrix, float, floor, hash, mix, modelWorldMatrix, normalWorld, positionWorld, smoothstep, texture, vec2, vec3, vec4 } from "three/tsl";
import { valleyTile } from "./storm-nodes";

const cache = new Map<string, MeshStandardNodeMaterial>();
/** The drawn wall, metres. Comes from scripts/redwall-bake.py. */
const TILE = [96, 48];
/** The colour the map was painted for. Others tint it. */
const RED = new Color("#5f1d14");

/** Rusty plates, louvres, pipes and ice under the ledges. Lies in world space: blocks
 * of one wall share their plates, and a moved block takes what is there. */
export function rustMaterial(hex: string) {
  const known = cache.get(hex);
  if (known) return known;
  const p = positionWorld, n = normalWorld, flat = abs(n.y).greaterThan(.7);
  // Along the face and up it. A floor or a ceiling has no such way of its own: there it is that of the block.
  const ownX = modelWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz.normalize(), ownZ = modelWorldMatrix.mul(vec4(0, 0, 1, 0)).xyz.normalize();
  const along = flat.select(ownX, vec3(n.z, 0, n.x.negate()).normalize()), up = flat.select(ownZ, vec3(0, 1, 0));
  const at = vec2(p.dot(along), p.dot(up)), plain = at.div(vec2(TILE[0], TILE[1]));
  // Every storey slides sideways, so no two of them stand in line. The cornice hides the joint.
  const uv = plain.add(vec2(hash(floor(plain.y).add(300)), 0));
  const paint = texture(valleyTile("wall", true), uv).grad(plain.dFdx(), plain.dFdy());
  const relief = texture(valleyTile("wall-relief"), uv).grad(plain.dFdx(), plain.dFdy());

  // Close by, pits and flakes of a real rusty plate.
  const near = smoothstep(26, 4, p.sub(cameraPosition).length());
  const grain = texture(valleyTile("rust", true), at.div(2.9)), pits = texture(valleyTile("rust-relief"), at.div(2.9));
  const worn = grain.g.mul(3.4).add(.68).clamp(.6, 1.25);

  const tint = new Color(hex), { r, g, b } = tint;
  // Some bays are nearly black with damp, some still show their red.
  const bays = texture(valleyTile("snow"), vec2(at.x.div(330), at.y.div(900).add(.3))).level(5).b;
  const steel = paint.rgb.mul(smoothstep(.3, .62, bays).mul(.72).add(.42)).mul(relief.b.mul(.5).add(.55)).mul(vec3(r / RED.r, g / RED.g, b / RED.b)).mul(mix(float(1), worn, near.mul(.75)));

  // Rime climbs from the ground in tongues. Snow lies on every ledge.
  const tongues = texture(valleyTile("rust", true), vec2(at.x.div(11), at.y.div(90))).a.add(texture(valleyTile("rust", true), vec2(at.x.div(3.1), at.y.div(38))).a).mul(.5);
  const rime = smoothstep(.7, 1.35, smoothstep(17, -5, p.y).mul(.78).add(tongues.oneMinus().mul(.72)).add(grain.a.oneMinus().mul(.1))).mul(.5);
  const ledge = smoothstep(.35, .75, n.y);
  const ice = paint.a.max(rime);

  const m = new MeshStandardNodeMaterial({ metalness: 0 });
  m.colorNode = mix(mix(steel, vec3(.66, .73, .77).mul(relief.b.mul(.5).add(.5)), ice), vec3(.86, .89, .92), ledge);
  m.roughnessNode = mix(mix(pits.b.mul(.3).add(.58), float(.38), paint.a), float(.95), ledge.max(rime.mul(.6)));
  const slope = relief.xy.sub(.5).mul(3.4).add(pits.xy.sub(.5).mul(near).mul(.8)).mul(ledge.oneMinus());
  const bent = n.add(along.mul(slope.x)).add(up.mul(slope.y)).normalize();
  m.normalNode = cameraViewMatrix.mul(vec4(bent, 0)).xyz.normalize();
  cache.set(hex, m);
  return m;
}
