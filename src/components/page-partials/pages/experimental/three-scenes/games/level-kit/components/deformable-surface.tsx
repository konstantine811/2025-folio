import { useGroundLayer } from "../landscape/use-rock-ground";
import { SOAK_MARKS, soakMarks } from "../../../character-controller/rifle/blood-soak";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Box3,
  Color,
  DepthTexture,
  DoubleSide,
  FloatType,
  type Group,
  HalfFloatType,
  LinearFilter,
  type Material,
  MathUtils,
  type Mesh,
  NearestFilter,
  type SkinnedMesh,
  type Object3D,
  OrthographicCamera,
  PlaneGeometry,
  Quaternion,
  RenderTarget,
  RepeatWrapping,
  RGBAFormat,
  RGFormat,
  Sphere,
  TextureLoader,
  Vector2,
  Vector3,
  Vector4,
  type Texture,
} from "three";
import { MeshStandardNodeMaterial, NodeMaterial, RendererUtils, StorageTexture, type WebGPURenderer } from "three/webgpu";
import {
  abs,
  add,
  cameraViewMatrix,
  clamp,
  float,
  Fn,
  instanceIndex,
  Loop,
  int,
  max,
  min,
  mix,
  positionLocal,
  select,
  sign,
  smoothstep,
  texture,
  textureStore,
  uniform,
  uniformArray,
  uvec2,
  varying,
  vec2,
  vec3,
  vec4,
  type ShaderNodeObject,
} from "three/tsl";
import type { Node } from "three/webgpu";
import type { DeformableSurfaceKind, LevelObject } from "../level.types";
import { SelectionEdges } from "./level-object-view";

/**
 * Snow / sand you dig into (WebGPU compute):
 *
 * 1. an orthographic camera under the layer looks up and renders the depth of
 *    everything that reaches into it (the player, props, physics bodies);
 * 2. a compute pass keeps a height field (0 = dug to the ground, 1 = full
 *    layer) and cuts it down to whatever the depth pass saw — so footprints
 *    and trails stay behind. Then the material behaves:
 *    - snow compresses: holes just soften (blur) and slowly refill;
 *    - sand is pushed aside: what a foot removes is handed to the neighbours
 *      (a rim builds up around the print) and it slides only where a slope is
 *      steeper than its angle of repose — crisp, sloped craters;
 *    a second pass writes a filterable display texture: height + slope;
 * 3. two draw calls whatever the area: a detail mesh over the simulated window
 *    (vertices read the height with one hardware-filtered tap) and a flat mesh
 *    for the rest; normals come per pixel from the slope, so prints stay crisp
 *    on a moderate grid.
 *
 * Any area size, constant cost: the field is a sliding window (≤ WINDOW m,
 * ~TEXEL per texel) that follows the camera — its content is shifted along, so
 * prints stay put in the world; outside the window the layer is full.
 *
 * Who digs: meshes inside a `userData.snowDeformers` group (the level objects
 * and the character). The depth range starts a hair above the layer's bottom,
 * so the floor it lies on is never seen — and is drawn double-sided, so a mesh
 * cut by that plane still shows its inner surface (feet, sunken boxes).
 *
 * Inside the component everything is in area meters: origin at the bottom
 * center of the layer, +Y up (the object group's scale is undone).
 */

/** target size of one field texel (m) */
const TEXEL = 0.025;
/** the simulated window never exceeds this (m); smaller areas fit whole */
const WINDOW = 24;
const MIN_RES = 256;
const MAX_RES = 1024;
/** vertex spacing of the detail mesh (m) — shading detail comes per pixel */
const DETAIL_SPACING = 0.06;
const MAX_DETAIL_SEG = 400;
/** vertex spacing of the flat outer mesh (it only needs the border fade) */
const OUTER_SPACING = 0.5;
/** a rim may pile up to this many layer heights */
const MAX_HEIGHT = 1.6;
/** layer only the depth camera renders */
const DEFORM_LAYER = 7;
/** depth camera sits this far under the layer */
const BELOW = 1;
/** the depth range starts this far above the bottom (skips the ground it lies on) */
const BOTTOM_GAP = 0.02;
/** height fades to zero over this many meters at the borders */
const EDGE_FADE = 0.6;
/** the window centers this far ahead of the camera (where the player is) */
const FOCUS_AHEAD = 4;
/** the window recenters once the focus is this far (m) from its center */
const RECENTER = 2;
/** frames of stillness before the simulation stops (lets sand finish sliding) */
const SETTLE_FRAMES = 120;

type SurfacePreset = {
  roughness: number;
  /** layer refill per second (snowfall / wind-blown sand), in layer heights */
  accumulation: number;
  /** how fast holes soften (per second) — compressible snow */
  blur: number;
  /** share of the dug material pushed out to a rim (0 = compresses) */
  rim: number;
  /** angle of repose (deg); 0 = no sliding */
  repose: number;
  /** normal-map tiles per meter */
  normalTiles: number;
  normalScale: number;
  /** color multiplier at the bottom of a dug hole */
  dug: string;
};

const PRESETS: Record<DeformableSurfaceKind, SurfacePreset> = {
  snow: { roughness: 0.55, accumulation: 0.004, blur: 0.6, rim: 0.35, repose: 46, normalTiles: 0.15, normalScale: 0.6, dug: "#b8c8e2" },
  sand: { roughness: 0.95, accumulation: 0, blur: 0, rim: 1, repose: 33, normalTiles: 0.4, normalScale: 0.35, dug: "#d9c6a6" },
};

let normalMap: Texture | null = null;
function surfaceNormalMap() {
  if (!normalMap) {
    normalMap = new TextureLoader().load("/textures/snow/snow-normal.jpg");
    normalMap.wrapS = normalMap.wrapT = RepeatWrapping;
    normalMap.anisotropy = 8;
  }
  return normalMap;
}

/* ---------- who digs ---------- */

function isDigger(mesh: Mesh) {
  if (mesh.userData.snowSurface) return false;
  if ((mesh as unknown as { isLineSegments2?: boolean }).isLineSegments2) return false;
  const materials: Material[] = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  // invisible pick / bounds boxes, glows, beams
  return materials.every((m) => m && m.visible && !m.transparent);
}

let diggersStamp = -1;
const diggers: Mesh[] = [];
/** Once per frame (shared by every surface): the meshes that may dig. */
function collectDiggers(scene: Object3D, stamp: number) {
  if (diggersStamp === stamp) return diggers;
  diggersStamp = stamp;
  diggers.length = 0;
  for (const root of scene.children) {
    root.traverse((group) => {
      if (!group.userData.snowDeformers) return;
      group.traverse((child) => {
        const mesh = child as Mesh;
        if (mesh.isMesh && mesh.visible && isDigger(mesh)) diggers.push(mesh);
      });
    });
  }
  return diggers;
}

const sphere = new Sphere();
const bonePos = new Vector3();
/** Bone joints sit inside the flesh: a joint this close to the layer may dig. */
const BONE_PAD = 0.2;

function worldSphere(mesh: Mesh) {
  const geometry = mesh.geometry;
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  return sphere.copy(geometry.boundingSphere!).applyMatrix4(mesh.matrixWorld);
}

/**
 * Skinned meshes: their geometry bounds are the bind pose in whatever units the
 * rig was authored in (often far off from where the body is) — test the
 * animated bones instead.
 */
function skinnedReaches(mesh: SkinnedMesh, box: Box3) {
  const bones = mesh.skeleton?.bones;
  if (!bones?.length) return box.intersectsSphere(worldSphere(mesh));
  sphere.radius = BONE_PAD;
  for (const bone of bones) {
    sphere.center.copy(bonePos.setFromMatrixPosition(bone.matrixWorld));
    if (box.intersectsSphere(sphere)) return true;
  }
  return false;
}
/**
 * Put on the depth layer only the meshes whose bounds reach into the layer
 * inside the window (everything else would just cost draw calls); returns how
 * many there are.
 */
/** Last pose seen per digger: world matrix, or bone positions when skinned. */
type Poses = WeakMap<Mesh, Float32Array>;
/** Smaller moves than this (m) can't change a ~2.5 cm texel field. */
const MOVE_EPSILON = 0.002;

/** Did the mesh move since `poses` last saw it (and remember where it is now)? */
function moved(mesh: Mesh, poses: Poses) {
  const bones = (mesh as SkinnedMesh).isSkinnedMesh ? (mesh as SkinnedMesh).skeleton?.bones : undefined;
  const size = bones?.length ? bones.length * 3 : 16;
  let last = poses.get(mesh);
  const fresh = !last || last.length !== size;
  if (fresh) poses.set(mesh, (last = new Float32Array(size)));
  let changed = fresh;
  if (bones?.length) {
    // animated: the joints (a breathing idle stays under the epsilon)
    bones.forEach((bone, i) => {
      const e = bone.matrixWorld.elements;
      for (let k = 0; k < 3; k++) {
        if (Math.abs(last![i * 3 + k] - e[12 + k]) > MOVE_EPSILON) changed = true;
        last![i * 3 + k] = e[12 + k];
      }
    });
  } else {
    const e = mesh.matrixWorld.elements;
    for (let k = 0; k < 16; k++) {
      if (Math.abs(last![k] - e[k]) > 1e-4) changed = true;
      last![k] = e[k];
    }
  }
  return changed;
}

/**
 * Put on the depth layer only the meshes whose bounds reach into the layer
 * inside the window (everything else would just cost draw calls). Returns how
 * many there are and whether any of them moved (or just came in).
 */
function selectDiggers(meshes: Mesh[], box: Box3, poses: Poses) {
  let count = 0;
  let motion = false;
  for (const mesh of meshes) {
    const hit = (mesh as SkinnedMesh).isSkinnedMesh
      ? skinnedReaches(mesh as SkinnedMesh, box)
      : box.intersectsSphere(worldSphere(mesh));
    if (hit) {
      mesh.layers.enable(DEFORM_LAYER);
      count++;
      if (moved(mesh, poses)) motion = true;
    } else {
      mesh.layers.disable(DEFORM_LAYER);
      poses.delete(mesh); // coming back in counts as a move
    }
  }
  return { count, motion };
}

/* ---------- window ---------- */

/** Simulated window side (m) and field resolution for an area. */
function windowFor(sizeX: number, sizeZ: number) {
  const size = Math.min(WINDOW, Math.max(sizeX, sizeZ, 0.5));
  const res = Math.min(MAX_RES, Math.max(MIN_RES, 2 ** Math.ceil(Math.log2(size / TEXEL))));
  return { size, res };
}

/* ---------- simulation ---------- */

type Simulation = ReturnType<typeof createSimulation>;

function createSimulation(res: number, windowSize: number) {
  const makeField = () => {
    // r: height (layer heights), g: material pushed out this step (→ neighbours)
    const t = new StorageTexture(res, res);
    t.format = RGFormat;
    t.type = FloatType;
    t.minFilter = t.magFilter = NearestFilter;
    return t;
  };
  const fields = [makeField(), makeField()] as const;

  // what the surface reads: r height, g/b slope (layer heights per meter along
  // world X / Z) — half float, so the sampler filters it in hardware
  const display = new StorageTexture(res, res);
  display.format = RGBAFormat;
  display.type = HalfFloatType;
  display.minFilter = display.magFilter = LinearFilter;
  display.generateMipmaps = false;

  const depthTarget = new RenderTarget(res, res);
  depthTarget.depthTexture = new DepthTexture(res, res);

  const depthMaterial = new NodeMaterial();
  depthMaterial.fragmentNode = vec4(0, 0, 0, 1);
  depthMaterial.side = DoubleSide;

  const camera = new OrthographicCamera(-1, 1, 1, -1, BELOW + BOTTOM_GAP, BELOW + 1);
  camera.rotation.x = Math.PI / 2; // look straight up
  camera.layers.set(DEFORM_LAYER);

  const u = {
    dt: uniform(0),
    accumulation: uniform(0.03),
    blur: uniform(5),
    rim: uniform(0),
    /** max height step between neighbours before sand slides (layer heights) */
    talus: uniform(0.1),
    /** 0 = no sliding */
    slide: uniform(0),
    /** layer depth (m) */
    thickness: uniform(0.3),
    /** 1 → write a full layer (fresh start) */
    reset: uniform(1),
    /** 1 → nothing reaches into the layer this step (depth pass skipped) */
    noDepth: uniform(0),
    /** the window moved by this many texels since the last step */
    shift: uniform(new Vector2()),
  };

  const full = vec4(1, 0, 0, 0);
  const at = (x: ShaderNodeObject<Node>, y: ShaderNodeObject<Node>) =>
    vec2(float(clamp(x, 0, res - 1)), float(clamp(y, 0, res - 1)))
      .add(0.5)
      .div(res);
  /** previous field at a texel of the *new* window (outside the old one → full layer) */
  const read = (from: StorageTexture, x: ShaderNodeObject<Node>, y: ShaderNodeObject<Node>) => {
    const sx = x.add(int(u.shift.x));
    const sy = y.add(int(u.shift.y));
    const inside = sx.greaterThanEqual(0).and(sx.lessThan(res)).and(sy.greaterThanEqual(0)).and(sy.lessThan(res));
    return select(inside, texture(from, at(sx, sy)), full);
  };
  const texelId = () => ({ x: int(instanceIndex.mod(res)), y: int(instanceIndex.div(res)) });
  const store = (to: StorageTexture, value: ShaderNodeObject<Node>) =>
    textureStore(to, uvec2(instanceIndex.mod(res), instanceIndex.div(res)), value);

  const step = (from: StorageTexture, to: StorageTexture) =>
    Fn(() => {
      const { x, y } = texelId();
      const c = read(from, x, y);
      const n = [read(from, x.add(1), y), read(from, x.sub(1), y), read(from, x, y.add(1)), read(from, x, y.sub(1))];
      const height = c.r.toVar();

      // how deep something reaches into the layer here (1 = nothing), in layer heights
      const reachAt = (px: ShaderNodeObject<Node>, py: ShaderNodeObject<Node>) =>
        max(texture(depthTarget.depthTexture!, at(px, py)).r, u.noDepth)
          .mul(u.thickness.sub(BOTTOM_GAP))
          .add(BOTTOM_GAP)
          .div(u.thickness);
      // "held": an object rests in the material here. Nothing may flow, blur or
      // settle into a held texel — otherwise a resting object digs the same
      // material out every frame and the surface around it never stops moving.
      const free = (r: ShaderNodeObject<Node>, h: ShaderNodeObject<Node>) => select(r.lessThan(h.add(0.01)), float(0), float(1));
      const reach = reachAt(x, y);
      const freeC = free(reach, c.r);
      const freeN = [
        free(reachAt(x.add(1), y), n[0].r),
        free(reachAt(x.sub(1), y), n[1].r),
        free(reachAt(x, y.add(1)), n[2].r),
        free(reachAt(x, y.sub(1)), n[3].r),
      ];

      // sand the neighbours pushed out last step lands here (rim)
      height.addAssign(add(n[0].g, n[1].g, n[2].g, n[3].g).mul(0.25).mul(u.rim).mul(freeC));

      // refill toward a full layer (never above it)
      height.assign(select(height.lessThan(1).and(freeC.greaterThan(0.5)), min(height.add(u.accumulation.mul(u.dt)), 1), height));

      // snow: soften toward the neighbour average (a held neighbour counts as
      // this texel's own height, so walls next to an object stay put)
      const held = n.map((nb, i) => mix(c.r, nb.r, freeN[i]));
      const average = add(c.r, held[0], held[1], held[2], held[3]).div(5);
      height.assign(mix(height, average, min(u.blur.mul(u.dt), 1).mul(freeC)));

      // sand: slide only where the step to a neighbour beats the angle of repose
      // (symmetric pairwise flow — conserves material; never into a held texel)
      const flow = float(0).toVar();
      n.forEach((nb, i) => {
        const diff = nb.r.sub(c.r);
        flow.addAssign(max(diff.sub(u.talus), 0).mul(freeC).sub(max(diff.negate().sub(u.talus), 0).mul(freeN[i])));
      });
      height.addAssign(flow.mul(0.2).mul(u.slide));

      // dig: nothing seen → depth 1 → the full layer; what is cut away is
      // handed to the neighbours next step
      const removed = max(height.sub(reach), 0);
      height.assign(clamp(min(height, reach), 0, MAX_HEIGHT));

      store(to, vec4(mix(height, float(1), u.reset), mix(removed, float(0), u.reset), 0, 1));
    })().compute(res * res);

  // height + central-difference slope (texture y runs along world -Z)
  const texelMeters = windowSize / res;
  const present = (from: StorageTexture) =>
    Fn(() => {
      const { x, y } = texelId();
      const h = texture(from, at(x, y)).r;
      const dx = texture(from, at(x.add(1), y)).r.sub(texture(from, at(x.sub(1), y)).r);
      const dz = texture(from, at(x, y.sub(1))).r.sub(texture(from, at(x, y.add(1))).r);
      store(display, vec4(h, dx.div(2 * texelMeters), dz.div(2 * texelMeters), 1));
    })().compute(res * res);

  return {
    res,
    fields,
    display,
    depthTarget,
    depthMaterial,
    camera,
    u,
    steps: [step(fields[0], fields[1]), step(fields[1], fields[0])] as const,
    /** present the field the step just wrote */
    presents: [present(fields[1]), present(fields[0])] as const,
    dispose() {
      fields.forEach((f) => f.dispose());
      display.dispose();
      depthTarget.dispose();
      depthMaterial.dispose();
    },
  };
}

/* ---------- surface materials ---------- */

const SOAKED = vec3(0.3, 0.012, 0.016);
type SurfaceUniforms = ReturnType<typeof createSurfaceUniforms>;

function createSurfaceUniforms() {
  return {
    /** half area size (m) */
    half: uniform(new Vector2(0.5, 0.5)),
    thickness: uniform(0.3),
    edge: uniform(EDGE_FADE),
    /** simulated window: center (area meters, x/z) and side */
    window: uniform(new Vector2()),
    windowSize: uniform(1),
    /** detail mesh rectangle (area meters): min x/z, max x/z */
    detailMin: uniform(new Vector2()),
    detailMax: uniform(new Vector2()),
    /** detail mesh offset (its geometry is centered on the origin) */
    detailOffset: uniform(new Vector2()),
    color: uniform(new Color()),
    dug: uniform(new Color()),
    /** blood that landed on the layer: area x, z, radius (m) and strength */
    stains: uniformArray(Array.from({ length: SOAK_MARKS }, () => new Vector4(1e6, 1e6, 0.01, 0))),
    normalTiles: uniform(0.2),
    normalScale: uniform(0.5),
  };
}

/** Border fade (0..1) and its gradient per meter, for area point q (x, z). */
function borderFade(u: SurfaceUniforms, q: ShaderNodeObject<Node>) {
  const d = u.half.sub(abs(q)); // distance to the x / z borders
  const t = clamp(d.div(u.edge), 0, 1);
  const s = t.mul(t).mul(float(3).sub(t.mul(2))); // smoothstep(0, edge, d)
  const ds = t.mul(float(1).sub(t)).mul(6).div(u.edge).mul(sign(q).negate()); // ∂s/∂q
  const fade = s.x.mul(s.y);
  return { fade, grad: vec2(ds.x.mul(s.y), s.x.mul(ds.y)) };
}

function createSurfaceMaterial(u: SurfaceUniforms, display: Texture | null, detail: boolean) {
  const material = new MeshStandardNodeMaterial();
  /** area meters (x, z) of this fragment */
  const q = varying(vec2(0), "vAreaXZ");
  const fieldUV = (p: ShaderNodeObject<Node>) =>
    vec2(p.x.sub(u.window.x), u.window.y.sub(p.y)).div(u.windowSize).add(0.5);
  const sample = (p: ShaderNodeObject<Node>) => (display ? texture(display, fieldUV(p)) : vec4(1, 0, 0, 1));

  material.positionNode = Fn(() => {
    const p = positionLocal.toVar();
    if (detail) p.xz.addAssign(u.detailOffset);
    q.assign(p.xz);
    // Average over one grid cell: a wall narrower than the vertex spacing
    // would otherwise alias into a sawtooth edge along the trail.
    const tap = (x: number, z: number) => sample(p.xz.add(vec2(x, z).mul(DETAIL_SPACING / 2))).r;
    const h = detail ? add(tap(-1, -1), tap(1, -1), tap(-1, 1), tap(1, 1)).mul(0.25) : float(1);
    p.y.assign(h.mul(borderFade(u, p.xz).fade).mul(u.thickness));
    return p;
  })();

  // per-pixel normal: field slope × border fade, plus the grain normal map
  const field = detail ? sample(q) : vec4(1, 0, 0, 1);
  const { fade, grad } = borderFade(u, q);
  const slope = field.gb.mul(fade).add(grad.mul(field.r)).mul(u.thickness);
  const grain = texture(surfaceNormalMap(), q.mul(vec2(1, -1)).mul(u.normalTiles)).xyz.mul(2).sub(1);
  const world = vec3(
    slope.x.negate().add(grain.x.mul(u.normalScale)),
    1,
    slope.y.negate().sub(grain.y.mul(u.normalScale)),
  ).normalize();
  material.normalNode = cameraViewMatrix.mul(vec4(world, 0)).xyz.normalize();

  // disturbed material reads a little darker at the bottom of a print
  // Blood has nothing to land on here but the floor under the layer, so the layer
  // takes the stain itself: it soaks in, ragged at the rim, in prints and on fresh cover alike.
  const soaked = Fn(() => {
    const mark = float(0).toVar();
    const ragged = float(1).add(grain.x.mul(0.3));
    Loop(SOAK_MARKS, ({ i }) => {
      const stain = u.stains.element(i);
      const reach = q.sub(stain.xy).length().mul(ragged);
      mark.assign(max(mark, float(1).sub(smoothstep(stain.z.mul(0.5), stain.z, reach)).mul(stain.w)));
    });
    return mark;
  })();
  material.colorNode = mix(mix(u.dug.mul(u.color), u.color, smoothstep(0.1, 0.95, field.r)), SOAKED, soaked.mul(0.92));

  if (!detail) {
    // the detail mesh covers its rectangle — leave it to it
    const inside = q.x
      .greaterThan(u.detailMin.x)
      .and(q.x.lessThan(u.detailMax.x))
      .and(q.y.greaterThan(u.detailMin.y))
      .and(q.y.lessThan(u.detailMax.y));
    material.opacityNode = select(inside, float(0), float(1));
    material.alphaTest = 0.5;
  }
  return material;
}

/* ---------- component ---------- */

const worldPos = new Vector3();
const worldScale = new Vector3();
const worldQuat = new Quaternion();
const focus = new Vector3();
const forward = new Vector3();
const slab = new Box3();

/**
 * The layer, in its object's group: origin at the bottom center, scale X/Z =
 * area, scale Y = depth. Axis aligned (the depth camera is) — rotation ignored.
 */
export function DeformableSurface({ object }: { object: LevelObject }) {
  const gl = useThree((s) => s.gl) as unknown as WebGPURenderer;
  const frameRef = useRef<Group>(null);
  useGroundLayer(frameRef, EDGE_FADE);
  const kind: DeformableSurfaceKind = object.surface ?? "snow";
  const preset = PRESETS[kind];
  const canCompute = (gl as unknown as { backend?: { isWebGPUBackend?: boolean } }).backend?.isWebGPUBackend === true;

  const [sizeX, sizeY, sizeZ] = object.scale;
  const { size: windowSize, res } = windowFor(sizeX, sizeZ);
  // the detail mesh: the window, clipped to the area
  const detailX = Math.min(windowSize, sizeX);
  const detailZ = Math.min(windowSize, sizeZ);
  const hasOuter = sizeX > windowSize || sizeZ > windowSize;

  // created and destroyed by the same effect: a memo + cleanup pair would leave
  // a destroyed simulation in use after a remount / hot reload
  const [sim, setSim] = useState<Simulation | null>(null);
  const simRef = useRef<Simulation | null>(null);
  useEffect(() => {
    if (!canCompute) return;
    const created = createSimulation(res, windowSize);
    simRef.current = created;
    setSim(created);
    return () => {
      if (simRef.current === created) simRef.current = null;
      // let the frames already queued (and the material still showing it) finish
      setTimeout(() => created.dispose(), 500);
    };
  }, [canCompute, res, windowSize]);
  const u = useMemo(createSurfaceUniforms, []);
  const materials = useMemo(
    () => ({
      detail: createSurfaceMaterial(u, sim?.display ?? null, true),
      outer: createSurfaceMaterial(u, null, false),
    }),
    [u, sim],
  );
  const detailGeometry = useMemo(() => {
    const segX = Math.min(MAX_DETAIL_SEG, Math.max(1, Math.round(detailX / DETAIL_SPACING)));
    const segZ = Math.min(MAX_DETAIL_SEG, Math.max(1, Math.round(detailZ / DETAIL_SPACING)));
    return new PlaneGeometry(detailX, detailZ, segX, segZ).rotateX(-Math.PI / 2);
  }, [detailX, detailZ]);
  const outerGeometry = useMemo(
    () =>
      new PlaneGeometry(
        sizeX,
        sizeZ,
        Math.max(1, Math.ceil(sizeX / OUTER_SPACING)),
        Math.max(1, Math.ceil(sizeZ / OUTER_SPACING)),
      ).rotateX(-Math.PI / 2),
    [sizeX, sizeZ],
  );
  const state = useRef({
    flip: 0,
    resetFrames: 0,
    key: "",
    /** the simulation the field was last reset for (a new one starts empty) */
    sim: null as Simulation | null,
    center: new Vector2(),
    rendererState: undefined as unknown,
    /** frames since anything in the layer moved */
    quiet: 0,
    /** window center (area meters) and what it was computed for */
    windowX: NaN,
    windowZ: NaN,
    windowArea: "",
    poses: new WeakMap() as Poses,
    /** time not yet simulated (idle steps run every few frames) */
    pendingDt: 0,
  });

  useEffect(
    () => () => {
      materials.detail.dispose();
      materials.outer.dispose();
    },
    [materials],
  );
  useEffect(() => () => detailGeometry.dispose(), [detailGeometry]);
  useEffect(() => () => outerGeometry.dispose(), [outerGeometry]);

  useEffect(() => {
    for (const m of [materials.detail, materials.outer]) {
      m.roughness = preset.roughness;
      m.metalness = 0;
    }
    u.color.value.set(object.color ?? (kind === "sand" ? "#dcbb84" : "#f4f7fb"));
    u.dug.value.set(preset.dug);
    u.normalTiles.value = preset.normalTiles;
    u.normalScale.value = preset.normalScale;
    if (sim) {
      sim.u.accumulation.value = preset.accumulation;
      sim.u.blur.value = preset.blur;
      sim.u.rim.value = preset.rim;
      sim.u.slide.value = preset.repose > 0 ? 1 : 0;
    }
  }, [materials, u, sim, preset, kind, object.color]);

  // WebGPU caches bone matrices on the first render of a frame. Wait for
  // animation and IK so the depth pass and the main view use the same pose.
  useFrame(({ scene, clock, camera }, delta) => {
    const group = frameRef.current?.parent;
    if (!group) return;
    group.updateWorldMatrix(true, false);
    group.matrixWorld.decompose(worldPos, worldQuat, worldScale);
    const sx = Math.max(0.1, worldScale.x);
    const sz = Math.max(0.1, worldScale.z);
    const thickness = Math.max(0.03, worldScale.y);
    const texel = windowSize / res;
    u.half.value.set(sx / 2, sz / 2);
    u.thickness.value = thickness;
    u.edge.value = Math.min(EDGE_FADE, sx / 2, sz / 2);
    u.windowSize.value = windowSize;
    // blood marks arrive in world metres; the layer works in its own
    for (let i = 0; i < SOAK_MARKS; i++) {
      (u.stains.array as Vector4[])[i].set(soakMarks[i * 4] - worldPos.x, soakMarks[i * 4 + 1] - worldPos.z, soakMarks[i * 4 + 2], soakMarks[i * 4 + 3]);
    }

    // focus: where the player is (a little ahead of the camera), area meters
    camera.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() > 1e-6) forward.normalize();
    focus.copy(camera.position).addScaledVector(forward, FOCUS_AHEAD).sub(worldPos);

    // window center: follows the focus inside the area, snapped to texels
    const axis = (areaSize: number, f: number, size: number, step: number) => {
      if (areaSize <= size) return 0;
      const half = (areaSize - size) / 2;
      return Math.round(MathUtils.clamp(f, -half, half) / step) * step;
    };
    // only once the focus is RECENTER away: turning the camera must not keep
    // sliding (and re-simulating) the window
    const s0 = state.current;
    const tx = axis(sx, focus.x, windowSize, texel);
    const tz = axis(sz, focus.z, windowSize, texel);
    if (!(Math.hypot(tx - s0.windowX, tz - s0.windowZ) < RECENTER) || s0.windowArea !== windowSize + "," + sx + "," + sz) {
      s0.windowX = tx;
      s0.windowZ = tz;
      s0.windowArea = windowSize + "," + sx + "," + sz;
    }
    const cx = s0.windowX;
    const cz = s0.windowZ;
    u.window.value.set(cx, cz);

    // detail mesh: on the window, snapped to its own vertex spacing (no swimming)
    const ox = axis(sx, cx, detailX, DETAIL_SPACING);
    const oz = axis(sz, cz, detailZ, DETAIL_SPACING);
    u.detailOffset.value.set(ox, oz);
    u.detailMin.value.set(ox - detailX / 2, oz - detailZ / 2);
    u.detailMax.value.set(ox + detailX / 2, oz + detailZ / 2);

    const sim = simRef.current;
    if (!sim) return;
    const s = state.current;

    // moved / resized / new kind → start from a fresh, full layer (both
    // ping-pong fields: a few frames)
    const key = [worldPos.x, worldPos.y, worldPos.z, sx, thickness, sz, kind].map(String).join();
    if (key !== s.key || s.sim !== sim) {
      s.key = key;
      s.sim = sim;
      s.resetFrames = 3;
      s.center.set(cx, cz);
    }
    sim.u.reset.value = s.resetFrames > 0 ? 1 : 0;
    if (s.resetFrames > 0) s.resetFrames--;

    // scroll the field with the window (texture y runs along world -Z)
    sim.u.shift.value.set(Math.round((cx - s.center.x) / texel), -Math.round((cz - s.center.y) / texel));
    s.center.set(cx, cz);

    const cam = sim.camera;
    cam.left = -windowSize / 2;
    cam.right = windowSize / 2;
    cam.top = windowSize / 2;
    cam.bottom = -windowSize / 2;
    cam.near = BELOW + BOTTOM_GAP;
    cam.far = BELOW + thickness;
    cam.position.set(worldPos.x + cx, worldPos.y - BELOW, worldPos.z + cz);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    sim.u.thickness.value = thickness;
    // angle of repose → the steepest allowed step between texels, in layer heights
    sim.u.talus.value = (Math.tan(MathUtils.degToRad(preset.repose)) * texel) / thickness;

    // who reaches into the layer inside the window this frame
    slab.min.set(cam.position.x - windowSize / 2, worldPos.y + BOTTOM_GAP, cam.position.z - windowSize / 2);
    slab.max.set(cam.position.x + windowSize / 2, worldPos.y + thickness, cam.position.z + windowSize / 2);
    const { count: active, motion } = selectDiggers(collectDiggers(scene, clock.elapsedTime), slab, s.poses);
    const shifting = sim.u.shift.value.lengthSq() > 0;
    s.quiet = motion || shifting || s.resetFrames > 0 ? 0 : s.quiet + 1;

    // nothing in the layer has moved for a while: the prints are made and the
    // material has settled — stop simulating. Sand stays as it is; snow still
    // refills / softens, a few times a second.
    s.pendingDt += delta;
    if (s.quiet > SETTLE_FRAMES) {
      if (preset.accumulation === 0 && preset.blur === 0) {
        s.pendingDt = 0;
        return;
      }
      if (s.quiet % 8 !== 0) return;
    }
    sim.u.dt.value = Math.min(s.pendingDt, 1 / 15);
    s.pendingDt = 0;

    sim.u.noDepth.value = active > 0 ? 0 : 1;
    if (active > 0) {
      // depth of everything reaching into the layer
      s.rendererState = RendererUtils.resetRendererState(gl, s.rendererState as never);
      const override = scene.overrideMaterial;
      scene.overrideMaterial = sim.depthMaterial;
      gl.setRenderTarget(sim.depthTarget);
      gl.render(scene, cam);
      scene.overrideMaterial = override;
      RendererUtils.restoreRendererState(gl, s.rendererState as never);
    }

    // advance the field, then present it (height + slope) to the surface
    gl.compute(sim.steps[s.flip]);
    gl.compute(sim.presents[s.flip]);
    s.flip = 1 - s.flip;
  }, 1);

  return (
    // undo the object's scale: area meters inside
    <group ref={frameRef} scale={[1 / sizeX, 1 / Math.max(0.03, sizeY), 1 / sizeZ]}>
      <mesh
        geometry={detailGeometry}
        material={materials.detail}
        userData={{ snowSurface: true }}
        castShadow
        receiveShadow
        frustumCulled={false}
        raycast={() => null}
      />
      {hasOuter && (
        <mesh
          geometry={outerGeometry}
          material={materials.outer}
          userData={{ snowSurface: true }}
          receiveShadow
          raycast={() => null}
        />
      )}
    </group>
  );
}

/** Editor: the layer's volume — picked by clicks, outlined when selected. */
export function DeformableBounds({ selected }: { selected: boolean }) {
  return (
    <mesh position={[0, 0.5, 0]} userData={{ snowSurface: true }}>
      <boxGeometry />
      <meshBasicMaterial visible={false} />
      {selected && <SelectionEdges />}
    </mesh>
  );
}
