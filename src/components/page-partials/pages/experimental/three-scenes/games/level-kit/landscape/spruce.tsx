import { useGLTF } from "@react-three/drei";
import { useFrame, useLoader } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useRef, type RefObject } from "react";
import { BufferAttribute, BufferGeometry, ConeGeometry, DoubleSide, FileLoader, Mesh, MeshBasicMaterial, PlaneGeometry, Sphere, Vector3, type Group, type Intersection, type Object3D, type Raycaster } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { MeshStandardNodeMaterial, type Node } from "three/webgpu";
import {
  atan, attribute, cameraPosition, cameraViewMatrix, color, float, floor, fract, int, ivec2, log2, mix, modelWorldMatrix, modelWorldMatrixInverse,
  normalLocal, positionLocal, positionWorld, screenCoordinate, sin, smoothstep, texture, textureLoad, uniform, uv, vec2, vec3, vec4, type ShaderNodeObject,
} from "three/tsl";
import { boughData, boughOf, Boughs, BOUGHS_URL, type BoughMap } from "./boughs";
import { TERRAIN_SHADOW_MASK } from "./shadow-layers";
import { gale, gustAt, valleyTile } from "./storm-nodes";

type Flow = ShaderNodeObject<Node>;
const MODEL = "/3d-models/redwall/spruce.glb";
/** Made by scripts/redwall-spruce.py. `tall`: metres a card of the tree covers. */
const TREES = [{ name: "a", tall: 12.621 }, { name: "b", tall: 12.686 }, { name: "c", tall: 12.759 }];
const VIEWS = 8;
/** Metres for a tree of the usual size: every twig, then larger and fewer, then a card. */
const NEAR = 21, MIDDLE = 48;
const CHANGE = .45;

/** Trunk of a tree of the usual size, metres: what stops a body. */
export const TRUNK = { radius: .17, height: 6 };
const standing = new Set<{ group: Group; mesh: Mesh; name: string }>();
const inside = new Vector3(), scaled = new Vector3();
/** Lets the hero push boughs aside. They spring back. */
export function TreeBrush({ actor }: { actor: RefObject<Object3D | null> }) {
  const map = useLoader(FileLoader, BOUGHS_URL, l => l.setResponseType("json")) as unknown as BoughMap;
  const moving = useRef(new Map<Mesh, { boughs: Boughs; slot: number }>());
  useEffect(() => {
    const now = moving.current;
    return () => { now.forEach((_, mesh) => { mesh.userData.slot = -1; }); now.clear(); };
  }, []);
  useFrame((_, dt) => {
    if (!actor.current) return;
    const now = moving.current;
    for (const { group, mesh, name } of standing) {
      actor.current.getWorldPosition(inside);
      group.worldToLocal(inside);
      const near = inside.x ** 2 + inside.z ** 2 < 12 && inside.y > -3 && inside.y < 4;
      let tree = now.get(mesh);
      if (!tree) {
        if (!near) continue;
        const slot = [0, 1, 2, 3].find(i => ![...now.values()].some(t => t.slot === i));
        if (slot === undefined) continue;
        now.set(mesh, tree = { boughs: new Boughs(map[name].boughs), slot });
        tree.boughs.write(slot);
        mesh.userData.slot = slot;
      }
      const wide = group.getWorldScale(scaled).x, tall = scaled.y;
      if (tree.boughs.step(Math.min(dt, .1), near ? { x: inside.x, y: inside.y, z: inside.z, radius: .36 / wide, height: 1.75 / tall } : undefined)) tree.boughs.write(tree.slot);
      if (!near && tree.boughs.rest > .5) { now.delete(mesh); mesh.userData.slot = -1; }
    }
    now.forEach((_, mesh) => { if (![...standing].some(t => t.mesh === mesh)) now.delete(mesh); });
  });
  return null;
}
const slot = uniform(-1).onObjectUpdate(({ object }) => object!.userData.slot ?? -1);
/** A point of a bough where the body has bent it. It turns about the foot of the bough, more towards
 * the end, so the bough stays as long as it is and its twigs turn with it. */
function bentBough(p: Flow) {
  const own = attribute("bough", "float") as unknown as Flow, row = slot.max(0).toInt(), column = int(own.mul(2).add(.5));
  const foot = textureLoad(boughData, ivec2(column, row)), twist = textureLoad(boughData, ivec2(column.add(1), row)).xyz;
  const arm = p.sub(foot.xyz), share = arm.length().div(foot.w.max(.01)).min(1.2), most = twist.length();
  const axis = twist.div(most.max(.0001)), angle = most.mul(share.pow(.6)), c = angle.cos(), s = angle.sin();
  const turned = arm.mul(c).add(axis.cross(arm).mul(s)).add(axis.mul(axis.dot(arm)).mul(c.oneMinus())).add(foot.xyz);
  return slot.greaterThanEqual(0).and(own.greaterThan(.5)).and(most.greaterThan(.0005)).select(turned, p);
}

/** Set on the mesh: how far it has come in (0…1), or minus the share left on its way out. */
const shown = uniform(1).onObjectUpdate(({ object }) => object!.userData.shown ?? 1);
const picked = uniform(0).onObjectUpdate(({ object }) => object!.userData.picked ? 1 : 0);

/** Two levels share the pixels while one takes over from the other. */
function dither(alpha: Flow) {
  const p = screenCoordinate.xy, noise = fract(fract(p.x.mul(.06711056).add(p.y.mul(.00583715))).mul(52.9829189));
  const keep = shown.greaterThanEqual(0).select(noise.lessThan(shown.add(.001)), noise.greaterThanEqual(shown.add(1)));
  return keep.select(alpha, float(0));
}
/** Snow where the sky is open and the twig lies flat. `core` is the middle of the twig. */
function dusted(sky: Flow, level: Flow, core: Flow, upper: Flow, spot: Flow) {
  return smoothstep(.56, .8, sky.mul(.5).add(level.mul(.2)).add(core.mul(.34)).add(spot.mul(.36))).mul(upper);
}
function finish(m: MeshStandardNodeMaterial, green: Flow, snow: Flow, sky: Flow, alpha: Flow, normal: Flow) {
  m.colorNode = mix(green.mul(vec3(.62, .72, .7)).mul(sky.mul(.72).add(.28)), vec3(.97, 1, 1.04).mul(sky.mul(.25).add(.75)), snow);
  m.emissiveNode = color("#9c581a").mul(picked);
  m.roughness = .92;
  // A pixel of soft edge for the multisampling to resolve.
  m.opacityNode = dither(alpha.sub(.42).div(alpha.fwidth().max(.02)).add(.5).clamp());
  m.alphaTest = .02;
  m.alphaToCoverage = true;
  // Snow lies flat and takes the light of the whole sky.
  m.normalNode = cameraViewMatrix.mul(vec4(mix(normal, vec3(0, 1, 0), snow.mul(.7)), 0)).xyz.normalize();
  return m;
}
/** How far the top of a tree of nine metres stands from its place, downwind, metres. It is pushed
 * over by the gust and springs back, and no two trees keep time. */
function bow(root: Flow) {
  const t = gale.time, phase = root.x.mul(.37).add(root.z.mul(.53)), gust = gustAt(root.xz);
  const spring = sin(t.mul(2.5).add(phase)).mul(.3).add(sin(t.mul(4.1).add(phase.mul(1.7))).mul(.13));
  return gale.power.mul(gust.mul(1.25).add(.16).add(spring.mul(gust.mul(1.1).add(.3)))).add(sin(t.add(phase)).mul(.03));
}
const grain = (at: Flow) => texture(valleyTile("snow"), at).b;

let leaves: MeshStandardNodeMaterial | undefined;
function treeMaterial() {
  if (leaves) return leaves;
  const m = leaves = new MeshStandardNodeMaterial({ side: DoubleSide });
  const at = vec2(uv().x, uv().y.oneMinus()), data = attribute("color", "vec4") as unknown as Flow, bark = data.a.greaterThan(.5);
  const twig = texture(valleyTile("twig", true), at), core = texture(valleyTile("twig-relief"), at).b;
  // Needles thin out in the smaller mips. Give their weight back.
  const mip = log2(at.fwidth().length().mul(1024).max(1));
  const needles = twig.a.mul(mip.mul(.28).add(1));
  const flat = positionWorld.dFdx().cross(positionWorld.dFdy()).normalize();
  const facing = flat.mul(flat.dot(cameraPosition.sub(positionWorld)).sign());
  const upper = smoothstep(-.02, .32, facing.y);
  const spot = grain(positionWorld.xz.add(positionWorld.y).div(2.7));
  const leaf = dusted(data.r, data.b, core, upper, spot);
  const drift = smoothstep(.5, .8, normalLocal.y.mul(.5).add(data.r.mul(.4)).add(spot.mul(.35)));
  const snow = bark.select(drift, leaf);
  const green = bark.select(texture(valleyTile("bark", true), at).rgb, twig.rgb);
  // Snow fills the gaps between the needles.
  const alpha = bark.select(float(1), needles.max(smoothstep(.62, .84, core).mul(leaf)));
  finish(m, green, snow, data.r, alpha, modelWorldMatrix.mul(vec4(normalLocal, 0)).xyz.normalize());

  // The trunk bows, every bough swings on it in its own time, and the twigs tremble.
  const root = modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz, t = gale.time, p = positionLocal, gust = gustAt(root.xz).mul(gale.power);
  const way = modelWorldMatrixInverse.mul(vec4(gale.wind.x, 0, gale.wind.y, 0)).xyz;
  const high = p.y.max(0).div(9), lean = bow(root).mul(high.pow(1.7));
  const out = p.xz.length(), bough = atan(p.x, p.z).mul(3).add(p.y.mul(2.6)).add(root.x);
  const swing = sin(t.mul(5.2).add(bough)).mul(.6).add(sin(t.mul(8.3).add(bough.mul(1.9))).mul(.4)).mul(out).mul(gust.mul(.17).add(.008));
  const shake = sin(t.mul(17).add(p.x.mul(7)).add(p.z.mul(6)).add(p.y.mul(5))).mul(out.min(1.2)).mul(gust.mul(.03));
  // Boughs are also blown back: up on the lee side, down against the trunk on the other.
  const swept = out.mul(gust).mul(.2);
  m.positionNode = bentBough(p).add(way.mul(lean.add(swing.mul(.5)).add(shake).add(swept)))
    .add(vec3(0, swing.add(shake).sub(lean.mul(lean).div(16)).add(way.xz.dot(p.xz).mul(gust).mul(.1)), 0));
  return m;
}

const cards: MeshStandardNodeMaterial[] = [];
/** A flat picture that turns to the eye, blended from the two nearest of eight views. */
function cardMaterial(row: number) {
  if (cards[row]) return cards[row];
  const m = cards[row] = new MeshStandardNodeMaterial({ side: DoubleSide });
  const { tall } = TREES[row];
  const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xz, dir = eye.div(eye.length().max(.001)).toVarying();
  const x = positionLocal.x.mul(tall / 2), y = positionLocal.y.mul(tall);
  const root = modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz;
  const lean = bow(root).mul(y.div(9).pow(1.7)), gust = gustAt(root.xz).mul(gale.power);
  const way = modelWorldMatrixInverse.mul(vec4(gale.wind.x, 0, gale.wind.y, 0)).xyz;
  m.positionNode = vec3(dir.y.mul(x), y, dir.x.mul(x).negate()).add(way.mul(lean)).sub(vec3(0, lean.mul(lean).div(16), 0));
  // The boughs in the picture swing as well.
  const beat = gale.time.mul(5.2).add(uv().y.mul(33)).add(root.x), off = uv().x.sub(.5);
  const shaken = vec2(uv().x, uv().y.add(sin(beat.add(off.sign().mul(1.3))).mul(off.abs()).mul(gust).mul(.05)));
  const turn = atan(dir.x, dir.y).div(Math.PI * 2).add(1).mul(VIEWS), first = floor(turn), part = smoothstep(.25, .75, turn.sub(first));
  const view = (i: Flow) => vec2(i.mod(VIEWS).add(shaken.x.clamp(.004, .996)).div(VIEWS), shaken.y.clamp(.002, .998).add(row).div(4));
  const both = (name: string, srgb = false) => mix(texture(valleyTile(name, srgb), view(first)), texture(valleyTile(name, srgb), view(first.add(1))), part);
  const picture = both("card", true), cover = both("card-cover"), n = both("card-normal").xyz.sub(.5);
  const spot = grain(vec2(positionWorld.x.add(positionWorld.z), positionWorld.y).div(2.7));
  const snow = dusted(cover.r, cover.g, cover.b, float(.5), spot);
  const normal = modelWorldMatrix.mul(vec4(n.x, n.z, n.y.negate(), 0)).xyz.normalize();
  const mip = log2(uv().y.mul(512).fwidth().max(1));
  return finish(m, picture.rgb.mul(.8), snow.mul(.55), cover.r, picture.a.mul(mip.mul(.3).add(1.1)), normal);
}

let plate: BufferGeometry | undefined, cones: BufferGeometry | undefined;
const nothing = new MeshBasicMaterial();
/** A plain shape of the tree: its far shadow, and what the cursor hits in the editor. */
const simple = () => cones ??= mergeGeometries([[2.3, 3.6, 2.5], [1.7, 3.2, 4.8], [1, 2.9, 7.1]]
  .map(([r, h, y]) => new ConeGeometry(r, h, 7, 1, true).translate(0, y, 0)))!;
const probe = new Mesh<BufferGeometry, MeshBasicMaterial>();
probe.material.side = DoubleSide;
function pick(this: Object3D, ray: Raycaster, hits: Intersection[]) {
  probe.geometry = simple();
  probe.matrixWorld.copy(this.matrixWorld);
  const from = hits.length;
  probe.raycast(ray, hits);
  for (let i = from; i < hits.length; i++) hits[i].object = this;
}
const none = () => {};
const at = new Vector3(), size = new Vector3();

function Tree({ selected, variant }: { selected: boolean; variant: number }) {
  const { nodes } = useGLTF(MODEL) as unknown as { nodes: Record<string, Mesh> };
  const map = useLoader(FileLoader, BOUGHS_URL, l => l.setResponseType("json")) as unknown as BoughMap;
  const group = useRef<Group>(null), caster = useRef<Mesh>(null);
  const { name } = TREES[variant];
  const levels = useMemo(() => {
    plate ??= Object.assign(new PlaneGeometry(1, 1, 1, 6).translate(0, .5, 0), { boundingSphere: new Sphere(new Vector3(0, 4.5, 0), 7) });
    for (const kind of ["-near", "-middle"]) {
      const { geometry } = nodes[name + kind];
      // Only the nearest level knows its boughs: the hero is never in any other.
      if (!geometry.hasAttribute("bough")) geometry.setAttribute("bough", new BufferAttribute(
        kind === "-near" ? boughOf(map[name].of) : new Float32Array(geometry.getAttribute("position").count), 1));
    }
    const made = [nodes[name + "-near"].geometry, nodes[name + "-middle"].geometry, plate].map((geometry, i) => {
      const mesh = new Mesh(geometry, i < 2 ? treeMaterial() : cardMaterial(variant));
      mesh.receiveShadow = mesh.castShadow = i < 2;
      mesh.visible = false;
      mesh.raycast = i === 2 ? pick : none;
      return mesh;
    });
    return { made, now: -1, before: -1, time: CHANGE };
  }, [nodes, name, variant, map]);
  useEffect(() => {
    const tree = { group: group.current!, mesh: levels.made[0], name };
    standing.add(tree);
    return () => { standing.delete(tree); };
  }, [levels, name]);

  useFrame(({ camera }, dt) => {
    if (!group.current) return;
    const { made } = levels;
    group.current.getWorldPosition(at);
    const far = at.distanceTo(camera.position) / Math.max(.3, group.current.getWorldScale(size).y);
    // A band around each border keeps the level from flickering.
    const edge = (metres: number, level: number) => metres * (levels.now >= 0 && levels.now <= level ? 1.06 : .95);
    const level = far < edge(NEAR, 0) ? 0 : far < edge(MIDDLE, 1) ? 1 : 2;
    if (level !== levels.now) {
      levels.before = levels.now;
      levels.now = level;
      levels.time = levels.before < 0 ? CHANGE : 0;
    }
    levels.time = Math.min(CHANGE, levels.time + dt);
    const t = levels.time / CHANGE;
    made.forEach((mesh, i) => {
      mesh.visible = i === level || (t < 1 && i === levels.before);
      mesh.userData.shown = i === level ? t : t - 1;
      mesh.userData.picked = selected;
      mesh.castShadow = i < 2 && i === level;
    });
    if (caster.current) caster.current.visible = level === 2;
  });
  return <group ref={group}>
    {levels.made.map(mesh => <primitive key={mesh.uuid} object={mesh} />)}
    <mesh ref={caster} geometry={simple()} material={nothing} layers-mask={TERRAIN_SHADOW_MASK} castShadow raycast={none} />
  </group>;
}

/** A snowy fir about 9 m tall. Up close every twig moves in the wind, far off one card stands for it. */
export function Spruce({ selected = false, variant = 0 }: { selected?: boolean; variant?: number }) {
  return <Suspense fallback={null}><Tree selected={selected} variant={Math.max(0, Math.min(2, Math.round(variant)))} /></Suspense>;
}
useGLTF.preload(MODEL);
