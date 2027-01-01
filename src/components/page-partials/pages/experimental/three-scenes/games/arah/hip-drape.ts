import { BufferAttribute, DynamicDrawUsage, MathUtils, Matrix4, Mesh, Vector3, type SkinnedMesh } from "three";

type Particle = {
  vertex: number;
  rest: Vector3;
  position: Vector3;
  previous: Vector3;
  target: Vector3;
  free: number;
  drop: number;
  front: number;
};
type Link = { a: Particle; b: Particle; length: number };

// Simulate the actual two folded layers from Blender. A UV split must not
// become a split in the fabric, so coincident corners share a particle.
function topology(source: SkinnedMesh, mantle: boolean) {
  const geometry = source.geometry;
  const positions = geometry.attributes.position;
  const index = geometry.index!;
  const lookup = new Map<string, number>();
  const particles: Particle[] = [];
  const corners: number[] = [];
  for (let i = 0; i < positions.count; i++) {
    const rest = new Vector3().fromBufferAttribute(positions, i);
    const key = rest.toArray().join();
    let id = lookup.get(key);
    if (id === undefined) {
      id = particles.length;
      lookup.set(key, id);
      const drop = MathUtils.clamp(mantle ? (1.16 - rest.y) / .76 : (1.055 - rest.y) / .91, 0, 1);
      particles.push({ vertex: i, rest, drop, front: mantle ? 0 : MathUtils.smoothstep(-rest.z, .008, .084), free: MathUtils.smoothstep(drop, 0, .26),
        position: new Vector3(), previous: new Vector3(), target: new Vector3() });
    }
    corners.push(id);
  }
  const used = new Set<number>();
  const links: Link[] = [];
  for (let i = 0; i < index.count; i++) {
    const j = corners[index.getX(i)], k = corners[index.getX(i % 3 === 2 ? i - 2 : i + 1)];
    const id = Math.min(j, k) * particles.length + Math.max(j, k);
    if (j === k || used.has(id)) continue;
    used.add(id);
    const a = particles[j], b = particles[k];
    if (a.free + b.free > 0) links.push({ a, b, length: a.rest.distanceTo(b.rest) });
  }
  return { particles, links, corners };
}

export class HipDrape {
  readonly mesh: Mesh;
  private readonly cloth;
  private readonly hips;
  private readonly bind: Matrix4;
  private readonly belt = new Matrix4();
  private readonly inverse = new Matrix4();
  private readonly legs;
  private readonly centre = new Vector3();
  private readonly origin = new Vector3();
  private readonly last = new Vector3();
  private readonly travel = new Vector3();
  private readonly speed = new Vector3();
  private readonly kneeGuard = new Vector3();
  private readonly side = new Vector3();
  private readonly rear = new Vector3();
  private readonly scratch = new Vector3();
  private readonly offset = new Vector3();
  private time = 0;

  constructor(private readonly source: SkinnedMesh, private readonly mantle = false) {
    this.cloth = topology(source, mantle);
    const geometry = source.geometry.clone();
    // getVertexPosition already applies the current fit before the cloth solve.
    geometry.morphAttributes = {};
    this.mesh = new Mesh(geometry, source.material);
    this.mesh.name = "HipDrape";
    this.mesh.frustumCulled = false;
    this.mesh.userData.camExcludeCollision = true;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    for (const field of ["position", "normal"]) {
      const attribute = this.mesh.geometry.getAttribute(field);
      if (attribute instanceof BufferAttribute) attribute.setUsage(DynamicDrawUsage);
    }
    const skeleton = source.skeleton;
    const bone = (name: string) => skeleton.getBoneByName("mixamorig" + name)!;
    this.hips = bone("Hips");
    this.bind = skeleton.boneInverses[skeleton.bones.indexOf(this.hips)];
    this.legs = ["Right", "Left"].map(side => ({
      bones: ["UpLeg", "Leg", "Foot"].map(part => bone(side + part)),
      top: new Vector3(), knee: new Vector3(), foot: new Vector3(),
    }));
  }

  private repel(point: Vector3, a: Vector3, b: Vector3, radius: number) {
    const axis = this.scratch.subVectors(b, a);
    const delta = this.offset.subVectors(point, a);
    const along = MathUtils.clamp(delta.dot(axis) / Math.max(axis.lengthSq(), 1e-8), 0, 1);
    delta.addScaledVector(axis, -along);
    const d2 = delta.lengthSq();
    if (d2 < radius * radius && d2 > 1e-10) point.addScaledVector(delta, radius / Math.sqrt(d2) - 1);
  }

  update(dt: number, heading: number, wind = 1) {
    const root = this.mesh.parent!;
    root.updateWorldMatrix(true, false);
    this.hips.updateWorldMatrix(true, true);
    if (this.mantle) this.source.updateMatrixWorld();
    this.belt.multiplyMatrices(this.hips.matrixWorld, this.bind);
    this.inverse.copy(root.matrixWorld).invert();
    const scale = this.belt.getMaxScaleOnAxis();
    this.centre.setFromMatrixPosition(this.hips.matrixWorld);
    this.origin.setFromMatrixPosition(root.matrixWorld);
    this.travel.subVectors(this.origin, this.last);
    const reset = !this.time || this.travel.lengthSq() > 1 || dt > .45;
    if (reset) {
      this.speed.setScalar(0);
      this.travel.setScalar(0);
    }
    this.last.copy(this.origin);
    const elapsed = MathUtils.clamp(dt, .001, .05);
    this.time += elapsed;
    this.speed.lerp(this.scratch.copy(this.travel).divideScalar(elapsed).clampLength(0, 6), 1 - Math.exp(-elapsed * 8));
    for (const leg of this.legs) {
      leg.top.setFromMatrixPosition(leg.bones[0].matrixWorld);
      leg.knee.setFromMatrixPosition(leg.bones[1].matrixWorld);
      leg.foot.setFromMatrixPosition(leg.bones[2].matrixWorld);
    }
    const [right, left] = this.legs;
    this.side.subVectors(right.top, left.top).setY(0).normalize();
    this.rear.set(-this.side.z, 0, this.side.x);
    this.kneeGuard.copy(right.knee).addScaledVector(this.rear, -.054 * scale);
    const floor = Math.min(right.foot.y, left.foot.y) - .072 * scale;
    const { particles, links, corners } = this.cloth;
    const { scratch, offset } = this;

    // The upper edge follows the exact hip bind matrix. Lower down, gravity
    // straightens the wrap and the moving thigh guides the retained folds.
    for (const p of particles) {
      const { rest, drop, free, position, previous, target } = p;
      // Carry the front fold with a rising knee before solving inertia.
      // Without this transport, a fast stride can switch sides of the cloth.
      const tx = target.x, ty = target.y, tz = target.z;
      if (this.mantle) {
        // The upper panels are sewn into the shoulders and follow the
        // spine. The hem hangs behind both legs in the +Z-facing bind pose.
        this.source.getVertexPosition(p.vertex, target).applyMatrix4(this.source.matrixWorld);
        if (free) {
          const phase = this.time * 4.1 - drop * 5.4 + rest.x * 6;
          const gust = wind * (.17 + .09 * Math.sin(phase) + .044 * Math.sin(phase * 1.71));
          scratch.copy(this.centre).addScaledVector(this.side, -rest.x * scale)
            .addScaledVector(this.rear, -rest.z * scale + .055 * drop);
          scratch.y += (rest.y - 1.074) * scale + (.05 * wind * Math.sin(phase) + .009 * this.speed.lengthSq()) * drop * drop;
          scratch.x += Math.cos(heading) * gust * drop;
          scratch.z += Math.sin(heading) * gust * drop;
          scratch.addScaledVector(this.speed, -.089 * drop * drop);
          target.lerp(scratch, free);
        }
      } else target.copy(rest).applyMatrix4(this.belt);
      if (free && !this.mantle) {
        scratch.copy(this.centre).addScaledVector(this.side, rest.x * scale).addScaledVector(this.rear, rest.z * scale);
        scratch.y -= (1.0744 - rest.y) * scale;
        const thigh = MathUtils.clamp((1.02 - rest.y) / .47, 0, 1);
        offset.copy(right.top).lerp(right.knee, thigh);
        offset.lerp(right.foot, MathUtils.clamp((.55 - rest.y) / .45, 0, 1));
        offset.sub(this.centre).addScaledVector(this.side, -(.106 + .087 * drop) * scale);
        offset.y = 0;
        scratch.addScaledVector(offset, 1 - .28 * drop);
        scratch.addScaledVector(this.rear, rest.z * .09);
        // Raise the leading panel over a flexed knee rather than letting
        // the upper and lower layers collapse onto opposite sides of it.
        if (p.front) {
          const reach = offset.subVectors(scratch, this.kneeGuard).dot(this.rear);
          const lift = MathUtils.smoothstep(drop, .12, .5) * (1 - MathUtils.smoothstep(drop, .65, .96));
          scratch.addScaledVector(this.rear, -p.front * lift * Math.max(0, reach + .16 * scale));
        }
        const flutter = this.time * 3.7 - drop * 5 + rest.z * 4.1;
        const gust = wind * (.105 + .058 * Math.sin(flutter) + .042 * Math.sin(1.87 * flutter + rest.x * 8));
        scratch.x += Math.cos(heading) * gust * drop;
        scratch.z += Math.sin(heading) * gust * drop;
        scratch.addScaledVector(this.speed, -.068 * drop * drop * (1 - .78 * p.front));
        scratch.y += (.024 * wind * Math.sin(flutter) + this.speed.lengthSq() * .004) * drop * drop;
        target.lerp(scratch, free);
      }
      if (!free || reset) {
        position.copy(target);
        previous.copy(target);
      } else {
        offset.set(target.x - tx, target.y - ty, target.z - tz);
        offset.lerp(this.travel, .08 + .69 * drop * drop);
        position.add(offset);
        previous.add(offset);
      }
    }

    const steps = Math.ceil(elapsed * 120);
    const h = elapsed / steps;
    const damping = Math.exp(-h * 12);
    for (let s = 0; s < steps; ++s) {
      for (const p of particles) {
        if (!p.free) continue;
        scratch.subVectors(p.position, p.previous);
        p.previous.copy(p.position);
        p.position.addScaledVector(scratch, damping);
        p.position.lerp(p.target, h * h * (280 - p.drop * 192));
      }
      for (let pass = 0; pass < 3; ++pass) {
        for (const { a, b, length } of links) {
          scratch.subVectors(b.position, a.position);
          const len = Math.max(scratch.length(), .00001);
          const amount = (len - length * scale) / (len * (a.free + b.free));
          a.position.addScaledVector(scratch, a.free * amount);
          b.position.addScaledVector(scratch, -b.free * amount);
        }
        for (const p of particles) {
          if (!p.free) continue;
          for (const leg of this.legs) {
            this.repel(p.position, leg.top, leg.knee, (this.mantle ? .158 : .112) * scale);
            this.repel(p.position, leg.knee, leg.foot, .112 * scale);
          }
          if (p.front > .2) {
            offset.subVectors(p.position, this.kneeGuard);
            const lateral = offset.dot(this.side);
            const clearance = (.143 * scale) ** 2 - lateral ** 2 - offset.y ** 2;
            if (clearance > 0) {
              const depth = Math.sqrt(clearance) + offset.dot(this.rear);
              if (depth > 0) p.position.addScaledVector(this.rear, -depth * p.front);
            }
          }
          if (!this.mantle) this.repel(p.position, this.kneeGuard, right.knee, .123 * scale);
          p.position.y = Math.max(floor, p.position.y);
          if (p.free < 1) p.position.lerp(p.target, 1 - p.free);
        }
      }
    }

    const pos = this.mesh.geometry.attributes.position;
    for (let i = 0; i < corners.length; ++i) {
      scratch.copy(particles[corners[i]].position).applyMatrix4(this.inverse);
      pos.setXYZ(i, scratch.x, scratch.y, scratch.z);
    }
    pos.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
  }
}
