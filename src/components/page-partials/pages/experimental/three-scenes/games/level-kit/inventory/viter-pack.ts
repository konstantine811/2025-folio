import { Matrix4, Vector3, type SkinnedMesh } from "three";
import { BackMount, backPanel } from "../../../character-controller/rifle/back-carry";

/** The radio and its weapon rail are rigidly weighted to the chest. */
export function viterMount(keepers: SkinnedMesh, belt?: SkinnedMesh) {
  const rig = keepers.skeleton, spine = rig.getBoneByName("mixamorigSpine2")!;
  // The radio moves closer to the spine when layers are removed. Each
  // shape key translates every vertex of the rack by the same amount.
  const shift = keepers.morphTargetInfluences!.reduce((dz, w, i) =>
    dz + w * keepers.geometry.morphAttributes.position![i].getZ(0), 0);
  // Parallel leather keepers sit on either side of the exposed battery.
  const panel = backPanel(0, new Vector3(-.293, .012, .126), 0,
    new Matrix4().makeTranslation(0, .19, 0), new Vector3(-.045, .117, .153));
  const mount = new BackMount(panel);
  if (belt) {
    // The hilt sits at the left edge of the fitted strap. The waist drops
    // with the trousers when the tunic is removed.
    const keys = belt.morphTargetDictionary!, w = belt.morphTargetInfluences!;
    const height = .028 + .003 * w[keys.TunicOnly] - .029 * w[keys.TrousersOnly] - .012 * w[keys.BodyOnly];
    mount.beltAt.set(.154, height, -.066);
  } else mount.beltAt.set(.235, -.02, -.105);
  mount.matrixAutoUpdate = false;
  mount.matrix.makeRotationY(Math.PI).setPosition(-.202, 1.303, -.289 + shift)
    .premultiply(rig.boneInverses[rig.bones.indexOf(spine)]);
  spine.add(mount);
  return mount;
}
