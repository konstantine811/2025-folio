import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, MathUtils, Mesh, Sphere, Vector3 } from "three";
import { MeshStandardNodeMaterial } from "three/webgpu";
import { attribute, float, mix, normalMap, smoothstep, vec3 } from "three/tsl";
import { SCENERY_QUERY } from "../physics-layers";
import type { Vehicle } from "./ride";
import { HEIGHTFIELD, TRUCK } from "./truck-drive";

/** Pairs of points a rut keeps, one every so many metres, and half the width of a tyre. */
const LENGTH = 420, EVERY = .34, HALF = .15;
let coat: MeshStandardNodeMaterial | undefined;
/** Pressed snow with the bars of the tread. `track`: across -1…1, metres along, how deep. */
function pressed() {
  if (coat) return coat;
  const track = attribute("track", "vec3"), across = track.x, bar = track.y.mul(9).add(across.abs().mul(1.1)).fract();
  const tread = smoothstep(.1, .2, bar).mul(smoothstep(.62, .52, bar));
  const flank = smoothstep(.62, .98, across.abs());
  coat = new MeshStandardNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, roughness: .8, metalness: 0 });
  coat.colorNode = mix(mix(vec3(.5, .55, .62), vec3(.7, .75, .81), tread), vec3(.44, .49, .57), flank);
  coat.opacityNode = track.z.mul(float(1).sub(smoothstep(.82, 1, across.abs()))).mul(.8);
  coat.normalNode = normalMap(vec3(across.mul(flank).mul(-.34).add(.5), .5, 1));
  return coat;
}

function rut(order: number) {
  const geometry = new BufferGeometry(), points = (LENGTH + 1) * 2;
  const at = new BufferAttribute(new Float32Array(points * 3), 3), track = new BufferAttribute(new Float32Array(points * 3), 3);
  const normal = new BufferAttribute(new Float32Array(points * 3).map((_, i) => i % 3 === 1 ? 1 : 0), 3), uv = new BufferAttribute(new Float32Array(points * 2), 2);
  for (const a of [at, track]) a.setUsage(DynamicDrawUsage);
  geometry.setAttribute("position", at).setAttribute("track", track).setAttribute("normal", normal).setAttribute("uv", uv);
  const index = new Uint16Array(LENGTH * 6);
  for (let i = 0; i < LENGTH; i++) index.set([0, 2, 1, 1, 2, 3].map(k => i * 2 + k), i * 6);
  geometry.setIndex(new BufferAttribute(index, 1));
  geometry.boundingSphere = new Sphere(new Vector3(), Infinity);
  const mesh = new Mesh(geometry, pressed());
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  mesh.raycast = () => {};
  mesh.userData.camExcludeCollision = mesh.userData.snowSurface = true;

  // The strip is a loop written over and over. Its seam is two points that lie at zero depth.
  let head = 0, along = 0, drawn = false;
  const last = new Vector3(), now = new Vector3(), side = new Vector3();
  const write = (slot: number, depth: number) => {
    for (const s of [0, 1]) {
      const i = slot * 2 + s, k = s ? 1 : -1;
      at.setXYZ(i, now.x + side.x * k * HALF, now.y, now.z + side.z * k * HALF);
      track.setXYZ(i, k, along, depth);
    }
    at.needsUpdate = track.needsUpdate = true;
  };
  const next = () => {
    head = (head + 1) % (LENGTH + 1);
    // Whatever was there is forgotten before the strip runs into it.
    for (const ahead of [1, 2]) for (const s of [0, 1]) track.setZ(((head + ahead) % (LENGTH + 1)) * 2 + s, 0);
  };
  return {
    mesh,
    /** The wheel stands or hangs over `p`, and presses it by `depth`, 0…1. */
    roll(p?: { x: number; y: number; z: number }, depth = 1) {
      if (!p) { drawn = false; return; }
      now.set(p.x, p.y + .022, p.z);
      if (!drawn) {
        drawn = true;
        side.set(0, 0, 0);
        next(); write(head, 0);
        next(); write(head, 0);
        last.copy(now);
        return;
      }
      const length = Math.hypot(now.x - last.x, now.z - last.z);
      if (length < .04) return;
      side.set(now.z - last.z, 0, last.x - now.x).divideScalar(length);
      const metres = along;
      along += length;
      write(head, depth);
      if (length < EVERY) { along = metres; return; }
      last.copy(now);
      next();
      write(head, depth);
    },
  };
}

const hub = new Vector3(), ahead = new Vector3();
/** A rut behind every wheel. It begins under the wheel as it is drawn: the physics is up to a step ahead of that. */
export function TyreTracks({ truck }: { truck: RefObject<Vehicle | null> }) {
  // The rear wheels run over what the front ones pressed.
  const ruts = useMemo(() => TRUCK.wheels.map((_, i) => rut(i < 2 ? 1 : 2)), []);
  const ray = useRef<InstanceType<Vehicle["rapier"]["Ray"]> | null>(null);
  useEffect(() => () => ruts.forEach(r => r.mesh.geometry.dispose()), [ruts]);
  useFrame(() => {
    const mine = truck.current;
    if (!mine?.drive) return;
    const { drive, group, world, rapier, body } = mine;
    ray.current ??= new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    group.updateWorldMatrix(true, false);
    TRUCK.wheels.forEach(([, x, z], i) => {
      group.localToWorld(hub.set(x, drive.wheels[i].y, z));
      Object.assign(ray.current!.origin, { x: hub.x, y: hub.y, z: hub.z });
      const hit = world.castRay(ray.current!, TRUCK.radius + .5, true, undefined, SCENERY_QUERY, undefined, body);
      if (!hit || hit.collider.shapeType() !== HEIGHTFIELD) { ruts[i].roll(); return; }
      // Over a bump the wheel hangs in the air for a moment. The rut gets shallow there, and does not break off.
      const gap = hit.timeOfImpact - TRUCK.radius;
      ruts[i].roll(ahead.set(hub.x, hub.y - hit.timeOfImpact, hub.z), 1 - MathUtils.smoothstep(gap, .1, .42));
    });
  });
  return <>{ruts.map((r, i) => <primitive key={i} object={r.mesh} />)}</>;
}
