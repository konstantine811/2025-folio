import type { useRapier } from "@react-three/rapier";
import {
  CylinderGeometry, DynamicDrawUsage, InstancedMesh, MathUtils, Matrix4,
  MeshStandardMaterial, Quaternion, Vector3, type Object3D,
} from "three";
import { RIFLE_POINTS } from "./rifle-config";

type Physics = ReturnType<typeof useRapier>;
export type CasingContact = (point: Vector3, sand: boolean) => void;
const COUNT = 32;
const up = new Vector3(0, 1, 0);
const hidden = new Matrix4().makeScale(0, 0, 0);

/** One instanced mesh. Sweep only airborne cases through the physics world.
 * The first contact starts a complete recording, including the small bounces. */
export function createCasings(world: Physics["world"], rapier: Physics["rapier"], groups: number) {
  const mesh = new InstancedMesh(
    new CylinderGeometry(0.0049, 0.0059, 0.039, 8),
    new MeshStandardMaterial({ color: "#c69649", metalness: 0.55, roughness: 0.36 }), COUNT,
  );
  mesh.name = "AK-casings";
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  const cases = Array.from({ length: COUNT }, (_, i) => {
    mesh.setMatrixAt(i, hidden);
    return { p: new Vector3(), v: new Vector3(), spin: 0, size: 1, age: -1, hits: 0 };
  });
  const ray = new rapier.Ray(new Vector3(), new Vector3());
  const matrix = new Matrix4(), rotation = new Quaternion();
  const normal = new Vector3(), scale = new Vector3(), direction = new Vector3();
  let next = 0;

  function eject(holder: Object3D) {
    const shell = cases[next++ % COUNT];
    holder.localToWorld(shell.p.copy(RIFLE_POINTS.ejection));
    holder.getWorldQuaternion(rotation);
    shell.size = holder.getWorldScale(scale).x;
    // The right side of the receiver is local -X.
    shell.v.set(MathUtils.randFloat(-2.8, -1.75), MathUtils.randFloat(1, 1.9), MathUtils.randFloat(-0.3, 0.9))
      .applyQuaternion(rotation);
    shell.spin = MathUtils.randFloat(19, 42);
    shell.hits = shell.age = 0;
  }

  function step(dt: number, contact?: CasingContact) {
    if (dt <= 0) return;
    let changed = false;
    for (let i = 0; i < COUNT; i++) {
      const c = cases[i];
      if (c.age < 0) continue;
      changed = true;
      c.age += dt;
      if (c.age > 3) {
        mesh.setMatrixAt(i, hidden);
        c.age = -1;
        continue;
      }
      c.v.y -= 9.81 * dt;
      ray.origin = c.p;
      ray.dir = c.v;
      // With velocity as direction the ray's parameter is in seconds.
      const hit = world.castRayAndGetNormal(ray, dt, true, undefined, groups);
      rotation.setFromAxisAngle(direction.set(1, 0.2, 0.6).normalize(), c.age * c.spin);
      if (hit) {
        const sand = hit.collider.shapeType() === rapier.ShapeType.HeightField;
        normal.copy(hit.normal);
        c.p.addScaledVector(c.v, hit.timeOfImpact).addScaledVector(normal, 0.006 * c.size);
        if (c.hits++ === 0) contact?.(c.p, sand);
        c.v.reflect(normal).multiplyScalar(0.34);
        if (normal.y > 0.45 && (sand || c.hits > 1)) {
          // Rest the case on its side, tangent to the surface.
          direction.set(Math.cos(c.spin), 0, Math.sin(c.spin)).projectOnPlane(normal).normalize();
          rotation.setFromUnitVectors(up, direction);
          c.age = -1;
        }
      } else c.p.addScaledVector(c.v, dt);
      mesh.setMatrixAt(i, matrix.compose(c.p, rotation, scale.setScalar(c.size)));
    }
    if (changed) mesh.instanceMatrix.needsUpdate = true;
  }

  return {
    mesh, eject, step,
    dispose() { mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose(); },
  };
}
