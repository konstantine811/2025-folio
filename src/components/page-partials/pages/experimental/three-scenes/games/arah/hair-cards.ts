import { BufferAttribute, DynamicDrawUsage, MathUtils, Quaternion, Vector3, type Camera, type Mesh, type MeshStandardMaterial, type BufferGeometry } from "three";
import { fieldGust } from "./field-wind";

type Cards = Mesh<BufferGeometry, MeshStandardMaterial>;
const { smoothstep } = MathUtils;

// Each tuft follows a point on the head. A small phase difference lets a
// gust ripple along the jaw without simulating individual hairs.
class Tuft {
  private readonly last = new Vector3();
  private readonly speed = new Vector3();
  private readonly velocity = new Vector3();
  private readonly target = new Vector3();
  readonly offset = new Vector3();

  constructor(private readonly point: Vector3, private readonly phase: number) {}

  step(mesh: Mesh, inverse: Quaternion, wind: Vector3, gust: number, time: number, dt: number, reset: boolean) {
    const { last, speed, velocity, target, offset } = this;
    const anchor = target.copy(this.point).applyMatrix4(mesh.matrixWorld);
    if (reset || last.distanceToSquared(anchor) > 1) {
      last.copy(anchor);
      speed.set(0, 0, 0);
      velocity.set(0, 0, 0);
      offset.set(0, 0, 0);
      return;
    }
    velocity.addScaledVector(speed, .04);
    speed.subVectors(anchor, last).divideScalar(dt).applyQuaternion(inverse).clampLength(0, 6);
    last.copy(anchor);
    velocity.addScaledVector(speed, -.04);
    // Air hitting the face is deflected out along the jaw. Limit the
    // inward component so that the cards stay outside the portrait.
    const wave = Math.sin(time * 9 - wind.x * this.phase) + .4 * Math.sin(time * 15.7 + this.phase);
    const force = gust * (.0012 + .00032 * wave);
    const spread = Math.max(0, -wind.z) * Math.sign(this.point.x) * .5;
    target.set(
      (wind.x + spread) * force,
      (wind.y + .17 + .38 * wave) * force,
      wind.z * (wind.z < 0 ? .22 : .65) * force,
    ).addScaledVector(speed, -.00042);
    // Damped spring, with bounded steps for low frame rates.
    const steps = Math.ceil(dt * 90), h = dt / steps;
    for (let i = 0; i < steps; i++) {
      velocity.addScaledVector(target, 850 * h).addScaledVector(offset, -850 * h)
        .multiplyScalar(Math.exp(-33 * h));
      offset.addScaledVector(velocity, h).clampLength(0, .003);
    }
  }
}

/** One transparent mesh parented to Portrait. The GLTF loader cache is shared
 * with the pose editor, so only touch instance-local attributes and material. */
export class HairCards {
  private readonly original;
  private readonly material;
  private readonly scratch = new Vector3();
  private readonly inverse = new Quaternion();
  private readonly wind = new Vector3();
  private readonly tufts = [
    new Tuft(new Vector3(.08, .04, .14), 1.1),
    new Tuft(new Vector3(-.08, .04, .14), -1.1),
    new Tuft(new Vector3(.06, -.02, .13), .85),
    new Tuft(new Vector3(-.06, -.02, .13), -.85),
    new Tuft(new Vector3(0, -.05, .15), 0),
  ];
  private readonly strands;
  private readonly coarse: number;
  private readonly boundary: number;
  private detail = 1;
  private time = 0;

  constructor(private readonly mesh: Cards) {
    this.original = mesh.geometry;
    this.material = mesh.material;
    mesh.geometry = mesh.geometry.clone();
    const position = mesh.geometry.getAttribute("position");
    if (position instanceof BufferAttribute) position.setUsage(DynamicDrawUsage);
    mesh.material = mesh.material.clone();
    mesh.material.forceSinglePass = true;
    mesh.material.depthWrite = false;
    mesh.material.alphaTest = .015;
    const { uv } = this.original.attributes;
    this.coarse = mesh.userData.silhouette;
    this.boundary = Math.max(...this.original.index!.array.subarray(0, this.coarse)) + 1;
    const [left, right, leftJaw, rightJaw, chin] = this.tufts;
    this.strands = Array.from({ length: position.count }, (_, i) => {
      const x = position.getX(i);
      // The two atlas columns hold moustache and beard. V runs root to tip.
      const whisker = uv.getX(i) < .5;
      const tuft = whisker ? (x > 0 ? left : right) : chin;
      const side = x > 0 ? leftJaw : rightJaw;
      const blend = whisker ? 0 : smoothstep(Math.abs(x), .012, .055);
      const loose = whisker ? .78 * smoothstep(Math.abs(x), .025, .09)
        : (.5 + .5 * smoothstep(-position.getY(i), .005, .05)) * (1 - .25 * blend);
      return { offset: tuft.offset, side: side.offset, blend, weight: uv.getY(i) ** 2 * loose };
    });
  }

  update(camera: Camera, dt: number, heading: number, strength = 1) {
    const { mesh, original } = this;
    const reset = !mesh.visible || this.time === 0 || dt > .15;
    // Keep the gust in phase with the hood even when the cards are culled.
    if (dt > 0) this.time += Math.min(dt, .05);
    const eye = mesh.worldToLocal(camera.getWorldPosition(this.scratch));
    eye.y -= .02;
    eye.z -= .14;
    const distance = Math.max(.001, eye.length());
    const size = .11 * camera.projectionMatrix.elements[5] / distance;
    const opacity = smoothstep(size, .065, .103) * smoothstep(eye.z / distance, -.52, -.18);
    mesh.visible = opacity > 0;
    if (!mesh.visible) return;
    mesh.material.opacity = opacity;
    const detail = smoothstep(size, .13, .19);
    const { position, color } = mesh.geometry.attributes;
    if (detail !== this.detail) {
      // Fade the inner strands before dropping them from the draw range.
      for (let i = this.boundary; i < color.count; i++) color.setW(i, original.attributes.color.getW(i) * detail);
      color.needsUpdate = true;
      mesh.geometry.setDrawRange(0, detail ? original.index!.count : this.coarse);
      this.detail = detail;
    }
    if (dt <= 0) return;
    mesh.getWorldQuaternion(this.inverse).invert();
    this.wind.set(Math.cos(heading), 0, Math.sin(heading)).applyQuaternion(this.inverse);
    const gust = strength * fieldGust(this.time);
    for (const tuft of this.tufts) tuft.step(mesh, this.inverse, this.wind, gust, this.time, dt, reset);
    const rest = original.attributes.position;
    const count = detail ? position.count : this.boundary;
    for (let i = 0; i < count; i++) {
      const { offset, side, blend, weight } = this.strands[i];
      const delta = this.scratch.lerpVectors(offset, side, blend).multiplyScalar(weight);
      position.setXYZ(i, rest.getX(i) + delta.x, rest.getY(i) + delta.y, rest.getZ(i) + delta.z);
    }
    position.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.geometry = this.original;
    this.mesh.material = this.material;
    this.mesh.visible = true;
  }
}
