import { MathUtils, Quaternion, Vector3, type BufferGeometry, type Object3D, type SkinnedMesh } from "three";
import { setBoneWorldQuaternion } from "../../../character-controller/character-animation/ik-utils";
import { CLIMB_CYCLE, limb } from "./climb-pose";
import type { PackClimb } from "./pack-climb";
import type { StalkerBrain } from "./stalker-brain";

const { smoothstep } = MathUtils;
const indices = new WeakMap<BufferGeometry, number[]>();

/** Find vertices on the two shoulder blades, ribs, pelvis and thighs once in
 * the bind pose. Clones share the indices, never the animated positions. */
function supports(mesh: SkinnedMesh, joint: (name: string) => Object3D, scale: number) {
  const { geometry, skeleton } = mesh;
  const cached = indices.get(geometry);
  if (cached) return cached;
  const at = (name: string) => new Vector3().setFromMatrixPosition(joint(name).matrixWorld);
  const forward = Math.sign(at("LeftArm").x);
  const seeds: Vector3[] = [];
  for (const side of ["Left", "Right"]) {
    const sign = side === "Left" ? forward : -forward;
    const point = (bone: string, x: number, y: number, z: number) =>
      seeds.push(at(bone).addScaledVector(new Vector3(sign * x, y, forward * z), scale));
    point(side + "Arm", 0, .09, 0);
    point(side + "Arm", .07, .03, -.08);
    point("Spine2", .07, .03, -.13);
    point("Spine2", .08, .03, .14);
    point("Spine1", .12, 0, -.07);
    point("Spine", .05, .02, -.14);
    point("Hips", .14, 0, 0);
    point("Hips", .07, -.04, -.14);
    point(side + "UpLeg", .01, -.14, -.12);
    point(side + "Leg", 0, .12, -.1);
  }
  const best = seeds.map(() => Infinity), selected = seeds.map(() => -1);
  const body = skeleton.bones.map(b => /Hips|Spine|Shoulder|UpLeg/.test(b.name));
  const { position, skinIndex } = geometry.attributes;
  const p = new Vector3();
  // A sparse search is enough even on the detailed wooden mannequin.
  const step = Math.max(1, Math.floor(position.count / 12000));
  for (let i = 0; i < position.count; i += step) {
    if (!body[skinIndex.getX(i)]) continue;
    mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld);
    for (let j = 0; j < seeds.length; j++) {
      const d = p.distanceToSquared(seeds[j]);
      if (d < best[j]) { best[j] = d; selected[j] = i; }
    }
  }
  const result = [...new Set(selected.filter(i => i >= 0))];
  indices.set(geometry, result);
  return result;
}

const bend = limb();
const base = new Vector3(), end = new Vector3(), pad = new Vector3(), goal = new Vector3(), turn = new Quaternion();

/** Keep one vertex through the loaded part of the stride. Move the arm or
 * leg within reach, preserving the captured bend plane and wrist/sole angle. */
function plant(upper: Object3D, middle: Object3D, tip: Object3D, scale: number) {
  const foot = tip.name.endsWith("Foot");
  let contact = tip;
  tip.traverse(b => { if (/ToeBase|middle1/i.test(b.name)) contact = b; });
  const shift = new Vector3();
  let held: Vector3 | undefined;
  const radius = (foot ? .31 : .28) * scale;
  return ({ contacts: points, age }: PackClimb, weight: number, dt: number, drop = 0) => {
    if (!age) {
      held = undefined;
      shift.setScalar(0);
      return;
    }
    if (!weight && !drop && !held && !shift.lengthSq()) return;
    base.setFromMatrixPosition(upper.matrixWorld);
    end.setFromMatrixPosition(tip.matrixWorld);
    pad.copy(end).lerp(goal.setFromMatrixPosition(contact.matrixWorld), .6);
    const joint = goal.setFromMatrixPosition(middle.matrixWorld);
    const reach = joint.distanceTo(base) + joint.distanceTo(end) + .08 * scale;
    if (held && (!weight || !points.includes(held) || pad.distanceToSquared(held) > (1.35 * radius) ** 2 ||
      base.distanceToSquared(held) > (reach + .06 * scale) ** 2)) held = undefined;
    let nearest = Infinity;
    if (!held && (weight || drop)) {
      let best = radius * radius;
      for (const p of points) {
        const d = pad.distanceToSquared(p);
        if (d < nearest) nearest = d;
        if (weight && d < best && p.distanceToSquared(base) < reach * reach) { best = d; held = p; }
      }
    }
    if (held) {
      goal.subVectors(base, held).setLength((foot ? .05 : .035) * scale).add(held).sub(pad);
      goal.clampLength(0, radius).multiplyScalar(weight);
    } else {
      // A trailing leg hangs off the edge until it finds another foothold.
      goal.set(0, -drop * smoothstep(nearest, radius ** 2, (radius * 1.6) ** 2), 0);
    }
    // Limit the speed of a change of grip, but follow a moving hold without
    // a persistent lag once the hand has caught up.
    shift.add(goal.sub(shift).clampLength(0, 4 * dt * scale));
    if (shift.lengthSq() < 1e-6) { shift.setScalar(0); return; }
    tip.getWorldQuaternion(turn);
    bend(upper, middle, tip, goal.addVectors(end, shift));
    setBoneWorldQuaternion(tip, turn);
  };
}

/** Build while the dummy is still at rest. Apply to the final, interpolated
 * skeleton so contact follows the white mannequin, including recoil. */
export function dummyClimb(root: Object3D) {
  const meshes = root.getObjectsByProperty("isSkinnedMesh", true) as SkinnedMesh[];
  const mesh = meshes.find(o => o.visible && !/outline/i.test(o.name));
  if (!mesh) return;
  const joint = (name: string) => root.getObjectByName("mixamorig" + name)!;
  const scale = joint("HeadTop_End").getWorldPosition(new Vector3()).y / 1.75;
  const vertices = supports(mesh, joint, scale);
  if (!vertices.length) return;
  const points = vertices.map(() => new Vector3());
  const sides = ["Left", "Right"].map(side => ({
    hand: plant(joint(side + "Arm"), joint(side + "ForeArm"), joint(side + "Hand"), scale),
    foot: plant(joint(side + "UpLeg"), joint(side + "Leg"), joint(side + "Foot"), scale),
  }));
  return (brain: StalkerBrain, dt: number) => {
    if (brain.down) {
      brain.handholds = undefined;
      return;
    }
    const layer = brain.supports;
    if (layer) {
      const blend = layer.falling ? 0 : smoothstep(layer.age, .1, .28);
      const drop = .22 * scale * blend * smoothstep(layer.air, .45 * scale, 1.1 * scale);
      for (let i = 0; i < sides.length; i++) {
        // Running Crawl plants the right palm first, then the left half a cycle later.
        const phase = (brain.time / CLIMB_CYCLE + .75 + i * .5) % 1;
        const hand = 1 - smoothstep(Math.abs(phase - .53), .21, .37);
        const foot = 1 - smoothstep(Math.abs(phase - .47), .18, .35);
        sides[i].hand(layer, hand * blend, dt);
        sides[i].foot(layer, foot * blend, dt, drop);
      }
    }
    for (let i = 0; i < vertices.length; i++) mesh.getVertexPosition(vertices[i], points[i]).applyMatrix4(mesh.matrixWorld);
    brain.handholds = points;
  };
}
