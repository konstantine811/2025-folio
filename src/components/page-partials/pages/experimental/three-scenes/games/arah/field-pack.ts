import { Bone, Group, Matrix4, Mesh, type Object3D, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3 } from "three";
import { BackMount } from "../../character-controller/rifle/back-carry";

export const packModel = "/3d-models/arah/pack.glb";

// Model space of the pilot: metres, Y up, the back towards +Z.
/** Where the bag hangs from when the file does not say: the top of the panel that lies on the back. */
const SEAT = new Vector3(0, 1.575, .203);
/** Centre of the load below that point, in the pack's own frame (m). */
const LOAD = new Vector3(0, -.3, .13);
const LEVER = .3;
// Decay rates (1/s) of an overdamped suspension. Both filters converge to the
// same velocity on a straight run, leaving only the motion of individual steps.
const SLOW = 21, FAST = 44;

/**
 * The pack pivots at the shoulder yoke. The inner section of each strap follows
 * the pilot's harness, the ends follow the load, including the stowed weapon.
 */
export class FieldPack {
  readonly object = new Group();
  /** The bag at rest in the pilot's model space. */
  readonly seat = new Matrix4();
  private straps?: SkinnedMesh;
  private readonly spine: Bone;
  private readonly bind: Matrix4;
  private readonly carry = new Matrix4();
  private readonly sway = new Matrix4();
  private readonly turn = new Matrix4();
  private readonly inverse = new Matrix4();
  private readonly target = new Vector3();
  private readonly speed = new Vector3();
  private readonly slow = new Vector3();
  private readonly fast = new Vector3();
  private readonly lag = new Vector3();
  private readonly previous = new Vector3();
  private readonly mount = new BackMount();
  private started = false;

  constructor(private readonly root: Object3D, suit: SkinnedMesh, model: Object3D) {
    const skeleton = suit.skeleton;
    this.spine = skeleton.getBoneByName("mixamorigSpine2")!;
    this.bind = skeleton.boneInverses[skeleton.bones.indexOf(this.spine)];
    this.object.name = "FieldPack";
    this.object.matrixAutoUpdate = false;
    this.object.userData.camExcludeCollision = true;
    const bag = model.getObjectByName("FieldPack");
    this.seat.setPosition(bag?.position ?? SEAT);
    bag?.position.setScalar(0);
    this.strap(suit, model.getObjectByName("PackStraps"));
    model.traverse(node => {
      if (!(node instanceof Mesh)) return;
      node.castShadow = node.receiveShadow = true;
      node.frustumCulled = false;
    });
    this.object.add(model);
    this.object.add(this.mount);
    root.add(this.object);
    // The GLB can finish loading while the game is paused.
    this.update(0);
  }

  /** Share the pilot's actual bones. Only the straps need the extra pack joint. */
  private strap(suit: SkinnedMesh, source?: Object3D) {
    if (!(source instanceof Mesh)) return;
    source.removeFromParent();
    const geometry = source.geometry, ids = geometry.getAttribute("_bones");
    if (!ids) return;
    const anchor = new Bone();
    anchor.name = "PackAnchor";
    this.object.add(anchor);
    const bones = String(source.userData.bones).split(",").map(name =>
      name === anchor.name ? anchor : suit.skeleton.getBoneByName(name)!);
    const inverses = bones.map(bone => bone === anchor ? this.seat.clone().invert()
      : suit.skeleton.boneInverses[suit.skeleton.bones.indexOf(bone)]);
    geometry.setAttribute("skinIndex", new Uint16BufferAttribute(ids.array, 4));
    geometry.setAttribute("skinWeight", geometry.getAttribute("_weights"));
    geometry.deleteAttribute("_bones");
    geometry.deleteAttribute("_weights");
    const straps = this.straps = new SkinnedMesh(geometry, source.material);
    straps.name = "PackStraps";
    straps.castShadow = straps.receiveShadow = true;
    straps.frustumCulled = false;
    straps.userData.camExcludeCollision = true;
    straps.position.copy(suit.position);
    straps.quaternion.copy(suit.quaternion);
    straps.scale.copy(suit.scale);
    suit.parent!.add(straps);
    straps.bind(new Skeleton(bones, inverses), suit.bindMatrix);
  }

  /** Call after the animation and pose layers of the frame. */
  update(dt: number) {
    this.root.updateWorldMatrix(true, false);
    this.spine.updateWorldMatrix(true, false);
    this.carry.multiplyMatrices(this.spine.matrixWorld, this.bind).multiply(this.seat);
    this.target.copy(LOAD).applyMatrix4(this.carry);
    // The difference of two low-pass velocities gives displacement due to
    // acceleration. A teleport, pause or long frame starts a new sample history.
    if (!this.started || dt <= 0 || dt > .12 || this.target.distanceToSquared(this.previous) > 1) {
      this.slow.setScalar(0);
      this.fast.setScalar(0);
      this.started = true;
    } else {
      this.speed.subVectors(this.target, this.previous).divideScalar(dt);
      this.slow.lerp(this.speed, -Math.expm1(-SLOW * dt));
      this.fast.lerp(this.speed, -Math.expm1(-FAST * dt));
    }
    this.previous.copy(this.target);
    // Convert to the pack's frame, including the scale of this pilot. The back
    // plate resists inward motion more than the side straps resist lifting away.
    this.lag.subVectors(this.slow, this.fast).divideScalar(FAST - SLOW).add(this.target);
    this.lag.applyMatrix4(this.inverse.copy(this.carry).invert()).sub(LOAD);
    const roll = .034 * Math.tanh(this.lag.x / (LEVER * .034));
    const limit = this.lag.z > 0 ? .032 : .011;
    const pitch = -limit * Math.tanh(this.lag.z / (LEVER * limit));
    const slide = .009 * Math.tanh(this.lag.y / .012);
    this.sway.makeRotationZ(roll).multiply(this.turn.makeRotationX(pitch)).setPosition(0, slide, 0);
    this.object.matrix.copy(this.root.matrixWorld).invert().multiply(this.carry).multiply(this.sway);
    this.object.matrixWorldNeedsUpdate = true;
    this.mount.updateTransfer();
  }

  dispose() {
    // A weapon slung on the pack belongs to the rifle layer: hand it back to the root.
    this.mount.clear();
    this.mount.removeFromParent();
    this.object.removeFromParent();
    this.straps?.skeleton.dispose();
    this.straps?.removeFromParent();
  }
}
