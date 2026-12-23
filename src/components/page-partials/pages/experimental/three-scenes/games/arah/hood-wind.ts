import { BufferAttribute, BufferGeometry, MathUtils, Matrix4, Vector3, type SkinnedMesh } from "three";
import { fieldGust } from "./field-wind";

const { smoothstep, clamp } = MathUtils;

// Deform only the hood's slice of the fitted suit, before ordinary GPU skinning.
// The GLTF and its skin weights stay immutable, including the anchor at the scarf.
export class HoodWind {
  private readonly head;
  private readonly bind;
  private readonly inverse = new Matrix4();
  private readonly last = new Vector3();
  private readonly motion = new Vector3();
  private readonly air = new Vector3();
  private readonly flow = new Vector3();
  private readonly surface = new BufferGeometry();
  private readonly points;
  private time = 0;

  constructor(hood: SkinnedMesh, private readonly suit: BufferGeometry, private readonly start: number) {
    this.head = hood.skeleton.getBoneByName("mixamorigHead")!;
    this.bind = hood.skeleton.boneInverses[hood.skeleton.bones.indexOf(this.head)];
    const rest = hood.geometry.attributes.position;
    this.surface.setIndex(hood.geometry.index);
    for (const key of ["position", "normal"]) {
      const a = suit.attributes[key].array.subarray(start * 3, (start + rest.count) * 3);
      this.surface.setAttribute(key, new BufferAttribute(a, 3));
    }
    // Preserve the smooth Blender normals across UV islands and the sharp hem.
    this.surface.computeVertexNormals();
    this.points = Array.from({ length: rest.count }, (_, i) => {
      const x = rest.getX(i), y = rest.getY(i), z = rest.getZ(i);
      const brow = smoothstep(-z, .045, .122);
      const back = smoothstep(z, .04, .14);
      const loose = smoothstep(y, 1.61, 1.695) * (1 - smoothstep(y, 1.755, 1.878));
      const free = loose * (.28 + .72 * Math.max(brow, back));
      const whiskers = (1 - smoothstep(Math.abs(y - 1.672), .01, .03))
        * (1 - smoothstep(Math.abs(z + .066), .014, .038));
      const clearance = Math.max(0, Math.abs(x) - (.089 + .014 * whiskers));
      const normal = new Vector3().fromBufferAttribute(hood.geometry.attributes.normal, i)
        .sub(new Vector3().fromBufferAttribute(this.surface.attributes.normal, i));
      return { x, y, z, free, clearance, normal, phase: 25 * z + 34 * (y - 1.7) + 11 * x };
    });
    this.surface.attributes.normal.array.set(hood.geometry.attributes.normal.array);
  }

  update(dt: number, heading: number, wind = 1) {
    if (dt <= 0) return;
    this.head.updateWorldMatrix(true, false);
    const { air, flow, motion, last, head } = this;
    motion.setFromMatrixPosition(head.matrixWorld).sub(last);
    const reset = !this.time || dt > .4 || motion.lengthSq() > 1;
    last.setFromMatrixPosition(head.matrixWorld);
    const step = Math.min(.05, dt);
    this.time += step;
    const t = this.time;
    const gust = fieldGust(t) * wind;
    // Express the relative wind in the hood's bind space. Head motion includes
    // the stride and turns. Discard jumps when the pilot respawns.
    air.set(Math.cos(heading) * gust, 0, Math.sin(heading) * gust);
    if (!reset) air.sub(motion.divideScalar(dt).clampLength(0, 6));
    this.inverse.multiplyMatrices(head.matrixWorld, this.bind).invert();
    const strength = air.length();
    air.transformDirection(this.inverse).multiplyScalar(Math.min(4.5, strength));
    flow.lerp(air, reset ? 1 : 1 - Math.exp(-step * 9));

    const { position, normal } = this.surface.attributes;
    const pressure = .74 * wind + .13 * flow.length();
    for (let i = 0; i < this.points.length; i++) {
      const { x, y, z, free, clearance, phase } = this.points[i];
      const wave = Math.sin(t * 6.7 - phase) + .38 * Math.sin(t * 11.3 - phase * 1.7);
      const lift = Math.cos(t * 6.7 - phase + x * 8);
      const flutter = pressure * wave;
      // The inner fold must stay outside the cheeks and moustache.
      const dx = clamp(.0054 * flow.x + .0064 * flutter, -.017, .017) * free;
      const sideStep = x * dx < 0 ? dx * clearance / (clearance + Math.abs(dx)) : dx;
      position.setXYZ(i,
        x + MathUtils.lerp(dx, sideStep, smoothstep(Math.abs(x), .068, .098)),
        y + free * (.003 * flow.y + .004 * pressure * lift + .0016 * flutter),
        z + free * (.0036 * flow.z + .0045 * flutter));
    }
    this.surface.computeVertexNormals();
    for (let i = 0; i < this.points.length; i++) {
      motion.fromBufferAttribute(normal, i).add(this.points[i].normal).normalize();
      normal.setXYZ(i, motion.x, motion.y, motion.z);
    }
    for (const key of ["position", "normal"]) {
      const attribute = this.suit.attributes[key] as BufferAttribute;
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(this.start * 3, this.points.length * 3);
      attribute.needsUpdate = true;
    }
  }
}
