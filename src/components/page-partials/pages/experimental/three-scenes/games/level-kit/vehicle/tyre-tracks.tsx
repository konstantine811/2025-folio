import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, InterleavedBuffer, InterleavedBufferAttribute, MathUtils, Mesh, Sphere, Vector3, type Material } from "three";
import { MeshStandardNodeMaterial } from "three/webgpu";
import { attribute, cameraViewMatrix, float, mix, normalWorld, positionWorld, smoothstep, vec2, vec3, vec4 } from "three/tsl";
import { reliefOf, reliefShape } from "../landscape/reliefs";
import { rutReach, snowSurface } from "../landscape/snow-material";
import type { LevelObject } from "../level.types";
import { SCENERY_QUERY } from "../physics-layers";
import { useLevelSource } from "../play-session";
import type { Vehicle } from "./ride";
import { HEIGHTFIELD, TRUCK } from "./truck-drive";

/** Rows of points a rut keeps, one every so many metres: 400 m of every wheel. */
const LENGTH = 1180, EVERY = .34, TYRE = .34;
/** Half of the strip: the snow is thrown up beside the tyre. */
const HALF = rutReach(TYRE);
/** Of a point: place, [metres to the right, metres along, how deep], direction of the right on the ground, normal of the land. */
const STRIDE = 11, COLUMNS = [-1, 0, 1];

/** `track`, see STRIDE. */
const layout = () => {
  const track = attribute("track", "vec3");
  return { side: track.x, way: track.y, depth: track.z, right: attribute("right", "vec2") };
};
const strip = (color?: string) => new MeshStandardNodeMaterial({
  ...(color && { color }), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, roughness: .8, metalness: 0,
});

/** The snow of the valley itself, pressed by the wheel: the same ruts as on its roads. */
function snowy({ color, position, scale }: LevelObject, size: [number, number, number]) {
  const coat = strip(color), { side, way, depth, right } = layout();
  const on = positionWorld.xz.sub(vec2(position[0], position[2])).div(vec2(scale[0] / size[0], scale[2] / size[2]));
  const surface = snowSurface(on.x, on.y, size, { side, way, right, depth, tyre: TYRE });
  coat.colorNode = surface.color;
  coat.roughnessNode = surface.roughness;
  coat.normalNode = surface.normal;
  coat.opacityNode = smoothstep(HALF, TYRE * .9, side.abs()).mul(smoothstep(0, .25, depth));
  return coat;
}

/** Any other loose ground: pressed, with the bars of the tread. */
function plain() {
  const coat = strip(), { side, way, depth, right } = layout(), across = side.div(TYRE * .5), bar = way.mul(9).add(across.abs().mul(1.1)).fract();
  const tread = smoothstep(.1, .2, bar).mul(smoothstep(.62, .52, bar)), flank = smoothstep(.62, .98, across.abs());
  coat.colorNode = mix(mix(vec3(.5, .55, .62), vec3(.7, .75, .81), tread), vec3(.44, .49, .57), flank);
  coat.opacityNode = depth.mul(float(1).sub(smoothstep(.82, 1, across.abs()))).mul(.8);
  const lean = right.mul(across.mul(flank).mul(-.68));
  coat.normalNode = cameraViewMatrix.mul(vec4(normalWorld.add(vec3(lean.x, 0, lean.y)).normalize(), 0)).xyz.normalize();
  return coat;
}

/** Height of the ground at a place, close to `y`. */
type Ground = (x: number, y: number, z: number) => number;

function rut(order: number, coat: Material, normalAt: (x: number, z: number, out: Vector3) => void) {
  const width = COLUMNS.length, geometry = new BufferGeometry(), rows = LENGTH + 1;
  const data = new Float32Array(rows * width * STRIDE), points = new InterleavedBuffer(data, STRIDE);
  points.setUsage(DynamicDrawUsage);
  ([["position", 3, 0], ["track", 3, 3], ["right", 2, 6], ["normal", 3, 8]] as const).forEach(([name, size, at]) => geometry.setAttribute(name, new InterleavedBufferAttribute(points, size, at)));
  const index: number[] = [];
  for (let i = 0; i < LENGTH; i++) for (let k = 0; k < width - 1; k++) {
    const a = i * width + k, b = a + width;
    index.push(a, a + 1, b, a + 1, b + 1, b);
  }
  geometry.setIndex(new BufferAttribute(new Uint16Array(index), 1));
  geometry.boundingSphere = new Sphere(new Vector3(), Infinity);
  const mesh = new Mesh(geometry, coat);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = order;
  mesh.raycast = () => {};
  mesh.userData.camExcludeCollision = mesh.userData.snowSurface = true;

  // The strip is a loop written over and over. Its seam is two rows at zero depth: the first lies on the last one of the rut,
  // so that nothing is drawn from the wheel to where the strip was before.
  let head = 0, along = 0, drawn = false;
  const last = new Vector3(), now = new Vector3(), right = new Vector3(), normal = new Vector3(0, 1, 0);
  const sent = (row: number) => { points.addUpdateRange(row * width * STRIDE, width * STRIDE); points.needsUpdate = true; };
  const write = (depth: number, ground?: Ground) => {
    COLUMNS.forEach((k, i) => {
      const x = now.x + right.x * k * HALF, z = now.z + right.z * k * HALF, y = k && ground ? ground(x, now.y, z) : now.y;
      data.set([x, y + .022, z, k * HALF, along, depth, right.x, right.z, normal.x, normal.y, normal.z], (head * width + i) * STRIDE);
    });
    const at = head * width * STRIDE, end = (head + 1) % rows * width * STRIDE;
    data.copyWithin(end, at, at + width * STRIDE);
    for (let i = 0; i < width; i++) data[end + i * STRIDE + 5] = 0;
    sent(head);
    sent((head + 1) % rows);
  };
  const next = () => {
    head = (head + 1) % rows;
    // Whatever was there is forgotten before the strip runs into it.
    const row = (head + 2) % rows;
    for (let i = 0; i < width; i++) data[(row * width + i) * STRIDE + 5] = 0;
    sent(row);
  };
  return {
    mesh,
    /** The wheel stands or hangs over `p`, and presses it by `depth`, 0…1. */
    roll(ground: Ground, p?: { x: number; y: number; z: number }, depth = 1) {
      if (!p) { drawn = false; return; }
      now.copy(p);
      if (!drawn) {
        drawn = mesh.visible = true;
        right.set(0, 0, 0);
        normalAt(now.x, now.z, normal);
        next(); write(0);
        next(); write(0);
        last.copy(now);
        return;
      }
      const length = Math.hypot(now.x - last.x, now.z - last.z);
      if (length < .04) return;
      // Seen along the way, with the ground below.
      right.set(last.z - now.z, 0, now.x - last.x).divideScalar(length);
      const metres = along;
      along += length;
      // Under the tyre the rut runs out softly.
      if (length < EVERY) { write(0, ground); along = metres; return; }
      write(depth, ground);
      last.copy(now);
      normalAt(now.x, now.z, normal);
      next();
      write(0, ground);
    },
  };
}

const hub = new Vector3(), under = new Vector3();
/** A rut behind every wheel. It begins under the wheel as it is drawn: the physics is up to a step ahead of that. */
export function TyreTracks({ truck }: { truck: RefObject<Vehicle | null> }) {
  const { level } = useLevelSource(), land = level.objects.find(o => reliefOf(o) && !reliefShape(reliefOf(o)!).lake);
  const ruts = useMemo(() => {
    const shape = land && reliefShape(reliefOf(land)!), coat = land ? snowy(land, shape!.size) : plain();
    const normalAt = (x: number, z: number, out: Vector3) => {
      if (!land || !shape) return;
      // As smooth as the land is drawn, whose points are this far apart.
      const d = 1.4, kx = shape.size[0] / land.scale[0], kz = shape.size[2] / land.scale[2];
      const h = (dx: number, dz: number) => shape.height((x + dx - land.position[0]) * kx, (z + dz - land.position[2]) * kz) * land.scale[1] / shape.size[1];
      out.set(h(-d, 0) - h(d, 0), 2 * d, h(0, -d) - h(0, d)).normalize();
    };
    // The rear wheels run over what the front ones pressed.
    return TRUCK.wheels.map((_, i) => rut(i < 2 ? 1 : 2, coat, normalAt));
  }, [land]);
  const ray = useRef<InstanceType<Vehicle["rapier"]["Ray"]> | null>(null);
  useEffect(() => () => ruts.forEach(({ mesh }) => { mesh.geometry.dispose(); (mesh.material as Material).dispose(); }), [ruts]);
  useFrame(() => {
    const mine = truck.current;
    if (!mine?.drive) return;
    const { drive, group, world, rapier, body } = mine, down = ray.current ??= new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    const cast = (x: number, y: number, z: number, far: number) => {
      Object.assign(down.origin, { x, y, z });
      const hit = world.castRay(down, far, true, undefined, SCENERY_QUERY, undefined, body);
      return hit?.collider.shapeType() === HEIGHTFIELD ? hit.timeOfImpact : undefined;
    };
    const ground: Ground = (x, y, z) => y + .5 - (cast(x, y + .5, z, 1) ?? .5);
    group.updateWorldMatrix(true, false);
    TRUCK.wheels.forEach(([, x, z], i) => {
      group.localToWorld(hub.set(x, drive.wheels[i].y, z));
      const fall = cast(hub.x, hub.y, hub.z, TRUCK.radius + .5);
      if (fall === undefined) { ruts[i].roll(ground); return; }
      // Over a bump the wheel hangs in the air for a moment. The rut gets shallow there, and does not break off.
      ruts[i].roll(ground, under.set(hub.x, hub.y - fall, hub.z), 1 - MathUtils.smoothstep(fall - TRUCK.radius, .1, .42));
    });
  });
  return <>{ruts.map((r, i) => <primitive key={i} object={r.mesh} />)}</>;
}
