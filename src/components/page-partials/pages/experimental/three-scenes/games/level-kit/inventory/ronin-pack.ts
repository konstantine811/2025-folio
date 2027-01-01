import {
  Color, ExtrudeGeometry, Float32BufferAttribute, Matrix4, Mesh, MeshStandardMaterial,
  Shape, Vector3, type BufferGeometry, type SkinnedMesh,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { BackMount, backPanel } from "../../../character-controller/rifle/back-carry";

// Relative to the same side rail as the rifle. Both cleavers sit flat on
// the pocket. Only the distance across the blades separates them.
const pocket = new Vector3(-.19, 0, .073);
const tilt = .37;
const panel = backPanel(0, new Vector3(-.246, .032, .086), tilt,
  new Matrix4().makeTranslation(0, .094, 0), new Vector3(-.052, .122, .121));

/** Two webbing loops, including the tabs, in one draw. The returns go
 * through the pocket fabric so the ends stay sewn in as it flexes. */
function keepers() {
  const parts: BufferGeometry[] = [];
  function add(g: BufferGeometry, hex: string, x: number, y: number, z: number) {
    const color = new Color(hex);
    const rgb = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < rgb.length; i += 3) color.toArray(rgb, i);
    g.setAttribute("color", new Float32BufferAttribute(rgb, 3));
    parts.push(g.translate(x, y, z));
  }
  const loop = new Shape();
  loop.moveTo(-.113, -.028);
  loop.lineTo(-.102, .014);
  loop.quadraticCurveTo(-.099, .025, -.087, .025);
  loop.lineTo(.087, .025);
  loop.quadraticCurveTo(.099, .025, .102, .014);
  loop.lineTo(.113, -.028);
  loop.lineTo(.107, -.028);
  loop.lineTo(.096, .012);
  loop.quadraticCurveTo(.094, .019, .087, .019);
  loop.lineTo(-.087, .019);
  loop.quadraticCurveTo(-.094, .019, -.096, .012);
  loop.lineTo(-.107, -.028);
  loop.closePath();
  for (const y of [-.066, .066]) {
    add(new ExtrudeGeometry(loop, { depth: .026, bevelEnabled: false, curveSegments: 4 })
      .rotateX(Math.PI / 2), "#202633", 0, y + .013, 0);
    add(new RoundedBoxGeometry(.031, .034, .009, 1, .003), "#424852", -.063, y, .026);
    add(new RoundedBoxGeometry(.016, .005, .003, 1, .001), "#e6813c", -.063, y, .031);
  }
  const mesh = new Mesh(mergeGeometries(parts), new MeshStandardMaterial({ vertexColors: true, roughness: .76 }));
  mesh.name = "CleaverLoops";
  mesh.position.copy(pocket);
  mesh.rotation.z = tilt;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

// Find the seams once in bind space. Re-exporting the GLB can reorder vertices.
function seam(bag: SkinnedMesh, x: number, y: number) {
  const target = new Vector3(x, y, -.316), p = new Vector3();
  const { position } = bag.geometry.attributes;
  let best = Infinity, index = 0;
  for (let i = 0; i < position.count; ++i) {
    const d = p.fromBufferAttribute(position, i).distanceToSquared(target);
    if (d < best) { best = d; index = i; }
  }
  return index;
}

/** The outer pocket bends with several spine joints and moves inward
 * without the coat. Track four points on it instead of one chest bone. */
export class RoninPack extends BackMount {
  private readonly spine;
  private readonly left;
  private readonly right;
  private readonly top;
  private readonly bottom;
  private readonly loops = keepers();
  private readonly x = new Vector3();
  private readonly y = new Vector3();
  private readonly z = new Vector3();
  private readonly tmp = new Vector3();
  private readonly axes = new Matrix4();

  constructor(private readonly bag: SkinnedMesh) {
    super(panel);
    this.beltAt.set(.196, -.025, -.132);
    this.spine = bag.skeleton.getBoneByName("mixamorigSpine2")!;
    this.left = seam(bag, .1, 1.24);
    this.right = seam(bag, -.1, 1.24);
    this.top = seam(bag, 0, 1.328);
    this.bottom = seam(bag, 0, 1.157);
    this.add(this.loops);
  }

  /** Called after the final pose, before blending either weapon into a hand. */
  updateTransfer() {
    const { bag, x, y, z, tmp } = this;
    this.spine.updateWorldMatrix(true, false);
    bag.updateMatrixWorld();
    bag.getVertexPosition(this.right, x).sub(bag.getVertexPosition(this.left, tmp)).normalize();
    bag.getVertexPosition(this.top, y);
    bag.getVertexPosition(this.bottom, tmp);
    this.position.lerpVectors(y, tmp, .5);
    y.sub(tmp);
    z.crossVectors(x, y).normalize();
    y.crossVectors(z, x);
    this.quaternion.setFromRotationMatrix(this.axes.makeBasis(x, y, z));
    this.position.sub(tmp.copy(pocket).applyQuaternion(this.quaternion));
    super.updateTransfer();
  }

  dispose() {
    this.removeFromParent();
    this.loops.geometry.dispose();
    this.loops.material.dispose();
  }
}
