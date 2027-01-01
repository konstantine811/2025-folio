import { Bone, Matrix4, Quaternion, Skeleton, Vector3, type SkinnedMesh } from "three";
import { fieldGust } from "../../arah/field-wind";

// Guides and pinned roots are baked into the textured surface.
function endsOfLocks(hair: SkinnedMesh, headBind: Matrix4) {
  const { _lock: lock, position } = hair.geometry.attributes;
  const ends: { root: Vector3; tip: Vector3; roots: number; tips: number }[] = [];
  const p = new Vector3();
  for (let i = 0; i < lock.count; i++) {
    const id = lock.getX(i), along = lock.getY(i);
    if (!id || (along !== 0 && along !== 65535)) continue;
    const end = ends[id - 1] ??= { root: new Vector3(), tip: new Vector3(), roots: 0, tips: 0 };
    p.fromBufferAttribute(position, i).applyMatrix4(headBind);
    if (along === 0) { end.root.add(p); end.roots++; }
    else { end.tip.add(p); end.tips++; }
  }
  return ends.map(({ root, tip, roots, tips }) => new Lock(root.divideScalar(roots), tip.divideScalar(tips)));
}

// A bending joint per lock. The head carries the scalp and the roots. The tip
// follows the joint completely.
function bindLocks(mesh: SkinnedMesh, joints: Skeleton) {
  const { geometry, skeleton } = mesh;
  const copy = geometry.clone();
  const { _lock: lock, skinIndex, skinWeight } = copy.attributes;
  for (let i = 0; i < lock.count; i++) {
    const t = lock.getY(i) / 65535;
    const bend = t * t * (2 - t);
    skinIndex.setXYZW(i, 0, lock.getX(i), 0, 0);
    skinWeight.setXYZW(i, 1 - bend, bend, 0, 0);
  }
  copy.deleteAttribute("_lock");
  mesh.geometry = copy;
  mesh.skeleton = joints;
  return () => {
    mesh.geometry = geometry;
    mesh.skeleton = skeleton;
    copy.dispose();
  };
}

class Lock {
  readonly joint = new Bone();
  private readonly direction = new Vector3();
  private readonly length: number;
  private readonly phase: number;
  private readonly stiffness: number;
  private readonly previous = new Vector3();
  private readonly speed = new Vector3();
  private readonly velocity = new Vector3();
  private readonly offset = new Vector3();
  private readonly target = new Vector3();

  constructor(root: Vector3, private readonly tip: Vector3) {
    this.joint.position.copy(root);
    this.length = this.direction.subVectors(tip, root).length();
    this.direction.normalize();
    this.phase = tip.x * 13 + tip.z * 9 + tip.y * 17;
    this.stiffness = 420 - Math.min(1, this.length / .21) * 215;
  }

  step(head: Matrix4, inverse: Quaternion, wind: Vector3, gust: number, t: number, dt: number, reset: boolean) {
    const { previous, speed, velocity, offset, direction, target, tip } = this;
    // Sample the *unbent* tip so a turn moves the fringe even if the head's
    // centre stays put. Keep the derivative independent of the spring.
    target.copy(tip).applyMatrix4(head);
    if (reset || target.distanceToSquared(previous) > 1) {
      previous.copy(target);
      speed.setScalar(0);
      velocity.setScalar(0);
      offset.setScalar(0);
      this.joint.quaternion.identity();
      return;
    }
    velocity.addScaledVector(speed, .075);
    speed.subVectors(target, previous).divideScalar(dt).applyQuaternion(inverse).clampLength(0, 7);
    previous.copy(target);
    velocity.addScaledVector(speed, -.075);

    // No free-running oscillation indoors. Air drag and acceleration still
    // respond to running, turning, jumping and coming to a stop.
    const wave = Math.sin(t * 6.4 - this.phase) + .38 * Math.sin(t * 10.8 + this.phase);
    target.copy(wind).multiplyScalar(1 + .2 * wave);
    target.y += .24 + .47 * wave;
    target.multiplyScalar(.008 * gust).addScaledVector(speed, -.0028);
    // Keep the short temple locks close to the earcups and out of the face.
    target.multiplyScalar(Math.min(1, this.length / .135));
    const steps = Math.ceil(dt * 120), h = dt / steps, k = this.stiffness;
    const damping = Math.exp(-1.18 * Math.sqrt(k) * h);
    for (let i = 0; i < steps; i++) {
      velocity.addScaledVector(target, k * h).addScaledVector(offset, -k * h).multiplyScalar(damping);
      offset.addScaledVector(velocity, h).clampLength(0, this.length * .17);
    }
    // Rotation preserves the length of the pointed silhouette.
    target.copy(direction).addScaledVector(offset, 1 / this.length).normalize();
    this.joint.quaternion.setFromUnitVectors(direction, target);
  }
}

/** Only the local hair mesh uses this skeleton. The cached GLB and
 * the pilot rig used by locomotion, IK and the other clothes stay untouched. */
export class ViterHair {
  readonly head;
  private readonly locks;
  private readonly joints;
  private readonly restore;
  private readonly inverse = new Quaternion();
  private readonly wind = new Vector3();
  private time = 0;

  constructor(hair: SkinnedMesh) {
    const rig = hair.skeleton;
    this.head = rig.getBoneByName("mixamorigHead")!;
    const bind = rig.boneInverses[rig.bones.indexOf(this.head)];
    this.locks = endsOfLocks(hair, bind);
    const bones = this.locks.map(lock => lock.joint);
    const inverses = bones.map(({ position: p }) => new Matrix4().makeTranslation(-p.x, -p.y, -p.z).multiply(bind));
    this.head.add(...bones);
    this.joints = new Skeleton([this.head, ...bones], [bind, ...inverses]);
    this.restore = bindLocks(hair, this.joints);
  }

  update(dt: number, heading: number, strength: number) {
    if (dt <= 0) return;
    const reset = this.time === 0 || dt > .25;
    this.time += Math.min(dt, .1);
    this.head.getWorldQuaternion(this.inverse).invert();
    this.wind.set(Math.cos(heading), 0, Math.sin(heading)).applyQuaternion(this.inverse);
    const gust = strength * fieldGust(this.time);
    for (const lock of this.locks) lock.step(this.head.matrixWorld, this.inverse, this.wind, gust, this.time, dt, reset);
  }

  dispose() {
    this.restore();
    for (const lock of this.locks) lock.joint.removeFromParent();
    this.joints.dispose();
  }
}
