import { Quaternion, Vector3, type Object3D } from "three";
import type { DummyRig } from "./dummy-rig";

/** The joint each bone points at. The rest keep the direction of their parent. */
const AIM: Record<string, string> = {
  Hips: "Spine1", Spine: "Spine1", Spine1: "Neck", Spine2: "Neck", Neck: "Head", Head: "HeadTop_End",
  ...Object.fromEntries(["Left", "Right"].flatMap(side => [
    ["Shoulder", "Arm"], ["Arm", "ForeArm"], ["ForeArm", "Hand"], ["UpLeg", "Leg"], ["Leg", "Foot"],
  ].map(([from, to]) => [side + from, side + to]))),
};
const PREFIX = "mixamorig";
const q = new Quaternion(), p = new Vector3(), s = new Vector3(), a = new Vector3(), b = new Vector3();

const bone = (root: Object3D, name: string) => root.getObjectByName(PREFIX + name);
const at = (node: Object3D, out: Vector3) => out.setFromMatrixPosition(node.matrixWorld);
const turnOf = (node: Object3D, out: Quaternion) => { node.matrixWorld.decompose(p, out, s); return out; };

/** Hip joint to ankle along the bones, and the ankle above the ground. */
function legs(root: Object3D) {
  root.updateMatrixWorld(true);
  const [hip, knee, ankle] = ["LeftUpLeg", "LeftLeg", "LeftFoot"].map(name => at(bone(root, name)!, new Vector3()));
  return { length: hip.distanceTo(knee) + knee.distanceTo(ankle), ankle: ankle.y - root.getWorldPosition(p).y };
}

/** Legs of the dummy next to the enemy's. Its strides are this much shorter. */
export const strideRatio = (rest: Object3D, scale: number, rig: DummyRig) =>
  legs(rig.root).length / (legs(rest).length * scale / rest.scale.x);

/**
 * Copies the pose of one Mixamo skeleton to another with different bone axes
 * and proportions. `rest` is the untouched model of the enemy, `actor` the
 * posed one. Both rest poses face +Z with the arms down. A dummy of another
 * height moves its hips in proportion.
 */
export function bodyDouble(rest: Object3D, actor: Object3D, rig: DummyRig) {
  const { root, hips } = rig;
  rest.updateMatrixWorld(true);
  const before = { position: root.position.clone(), turn: root.quaternion.clone() };
  root.position.setScalar(0);
  root.quaternion.identity();
  rig.toRest();
  root.updateMatrixWorld(true);
  const restTurn = turnOf(rest, new Quaternion()).invert();

  const joints: { target: Object3D; source?: Object3D; parent: number; fixed: Quaternion; turn: Quaternion }[] = [];
  const aims = new Map<Object3D, Quaternion>();
  hips.traverse(target => {
    if (!target.name.startsWith(PREFIX)) return;
    const name = target.name.slice(PREFIX.length);
    const parent = joints.findIndex(j => j.target === target.parent);
    const from = bone(rest, name), source = bone(actor, name);
    const mine = turnOf(target, new Quaternion());
    if (!from || !source || /Toe|HeadTop/.test(name)) {
      joints.push({ target, parent, fixed: target.quaternion.clone(), turn: new Quaternion() });
      return;
    }
    // Turn the limb of the dummy to where the enemy's points at rest.
    let aim = aims.get(target.parent!)?.clone() ?? new Quaternion();
    const end = AIM[name];
    if (end) {
      at(bone(root, end)!, a).sub(at(target, b)).normalize();
      const goal = at(bone(rest, end)!, p).sub(at(from, b)).applyQuaternion(restTurn).normalize();
      aim = new Quaternion().setFromUnitVectors(a, goal);
    } else if (/Foot/.test(name)) aim.identity();
    aims.set(target, aim);
    const theirs = turnOf(from, new Quaternion()).premultiply(restTurn).invert();
    joints.push({ target, source, parent, fixed: theirs.multiply(aim).multiply(mine), turn: new Quaternion() });
  });

  // Pin the hip joints together. The pelvis bones start at different heights.
  const seat = (model: Object3D, out: Vector3) =>
    at(bone(model, "LeftUpLeg")!, out).add(at(bone(model, "RightUpLeg")!, b)).multiplyScalar(0.5);
  const offset = seat(root, new Vector3()).sub(at(hips, b)).applyQuaternion(turnOf(hips, q).invert());
  const base = turnOf(hips.parent!, new Quaternion()).invert();
  const ratio = strideRatio(rest, actor.scale.x, rig);
  const sink = legs(rest).ankle * actor.scale.x / rest.scale.x * ratio - legs(root).ankle;
  root.position.copy(before.position);
  root.quaternion.copy(before.turn);

  const inverse = new Quaternion(), place = new Vector3();
  /** Pose the dummy at its own root. `origin` is where the enemy stands, `yaw` where it faces. */
  return (origin: Vector3, yaw: number) => {
    actor.updateMatrixWorld(true);
    inverse.setFromAxisAngle(s.set(0, 1, 0), -yaw);
    for (const joint of joints) {
      const { target, source, parent, fixed, turn } = joint;
      const above = parent < 0 ? undefined : joints[parent].turn;
      if (source) {
        turnOf(source, turn).premultiply(inverse).multiply(fixed);
        target.quaternion.copy(above ? q.copy(above).invert() : base).multiply(turn);
      } else {
        target.quaternion.copy(fixed);
        turn.copy(above!).multiply(fixed);
      }
    }
    seat(actor, place).sub(origin).applyQuaternion(inverse).multiplyScalar(ratio);
    place.sub(a.copy(offset).applyQuaternion(joints[0].turn));
    rig.place(place.x, place.y - sink, place.z);
  };
}
