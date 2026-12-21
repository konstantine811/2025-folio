import type { RapierContext, RapierRigidBody } from "@react-three/rapier";
import {
  BufferGeometry, Float32BufferAttribute, Group, MathUtils, Mesh, Quaternion,
  SkinnedMesh, Vector3, type Object3D,
} from "three";
import type { BodySurface } from "../../../character-controller/rifle/body-surface";
import { LEVEL_SHADOW_MASK } from "../landscape/shadow-layers";
import { DROPPED_PROP_GROUPS } from "../physics-layers";

export type Limb = `${"Left" | "Right"}${"Arm" | "UpLeg"}`;
type Physics = Pick<RapierContext, "world" | "rapier">;
type Piece = { body: RapierRigidBody; group: Group; age: number };

function limbRoot(bone: Object3D | undefined) {
  for (let b = bone; b; b = b.parent ?? undefined) {
    if (/^mixamorig(Left|Right)(Arm|UpLeg)$/.test(b.name)) return b;
  }
}

// Classify by the dominant joint, just as BodySurface does. Keep all
// surviving vertices skinned, including the outline and the shadow proxy.
function partition(mesh: SkinnedMesh, root: Object3D) {
  const bones = new Set<Object3D>();
  root.traverse(node => bones.add(node));
  const inside = mesh.skeleton.bones.map(b => bones.has(b));
  const { attributes: { skinIndex, skinWeight, position }, index } = mesh.geometry;
  const mask = new Uint8Array(position.count);
  for (let i = 0; i < mask.length; ++i) {
    let best = 0;
    for (let j = 1; j < 4; j++) {
      if (skinWeight.getComponent(i, j) > skinWeight.getComponent(i, best)) best = j;
    }
    mask[i] = Number(inside[skinIndex.getComponent(i, best)]);
  }
  const keep: number[] = [], cut: number[] = [];
  for (let i = 0; i < (index?.count ?? position.count); i += 3) {
    const a = index?.getX(i) ?? i, b = index?.getX(i + 1) ?? i + 1, c = index?.getX(i + 2) ?? i + 2;
    (mask[a] + mask[b] + mask[c] >= 2 ? cut : keep).push(a, b, c);
  }
  return { keep, cut };
}

// Bake only the severed vertices in their exact pose at impact.
function freeze(mesh: SkinnedMesh, indices: number[], origin: Vector3) {
  const geometry = new BufferGeometry();
  const ids = new Map<number, number>();
  const xyz: number[] = [], uv: number[] = [];
  const point = new Vector3(), tex = mesh.geometry.attributes.uv;
  geometry.setIndex(indices.map(i => {
    const existing = ids.get(i);
    if (existing !== undefined) return existing;
    const id = ids.size;
    ids.set(i, id);
    mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld).sub(origin);
    xyz.push(point.x, point.y, point.z);
    if (tex) uv.push(tex.getX(i), tex.getY(i));
    return id;
  }));
  geometry.setAttribute("position", new Float32BufferAttribute(xyz, 3));
  if (tex) geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  const result = new Mesh(geometry, mesh.material);
  result.castShadow = result.receiveShadow = true;
  result.layers.mask = LEVEL_SHADOW_MASK;
  return result;
}

export class EnemyLimbs {
  readonly group = new Group();
  readonly missing = new Set<Limb>();
  private readonly pieces = new Set<Piece>();
  private readonly originals = new Map<SkinnedMesh, BufferGeometry>();

  constructor(private readonly physics: Physics, private readonly model: Object3D, private readonly surface: BodySurface) {
    this.group.userData.camExcludeCollision = true;
  }

  get crawling() { return this.missing.has("LeftUpLeg") || this.missing.has("RightUpLeg"); }

  sever(bone: Object3D | undefined, dir: Vector3) {
    const root = limbRoot(bone);
    if (!root) return false;
    const name = root.name.slice("mixamorig".length) as Limb;
    if (this.missing.has(name)) return false;
    const { model, physics: { world, rapier } } = this;
    model.updateWorldMatrix(true, true);
    const leg = name.endsWith("Leg"), left = name.startsWith("Left");
    const prefix = left ? "mixamorigLeft" : "mixamorigRight";
    const at = (suffix: string) => model.getObjectByName(prefix + suffix)!.getWorldPosition(new Vector3());
    const start = root.getWorldPosition(new Vector3());
    const center = at(leg ? "Leg" : "ForeArm"), end = at(leg ? "Foot" : "Hand");
    const group = new Group();
    group.position.copy(center);
    model.traverse(node => {
      if (!(node instanceof SkinnedMesh)) return;
      const { keep, cut } = partition(node, root);
      if (!cut.length) return;
      if (node.visible && node.layers.isEnabled(0) && !/outline/i.test(node.name)
        && (Array.isArray(node.material) || node.material.name !== "outline")) {
        group.add(freeze(node, cut, center));
      }
      const geometry = node.geometry.clone();
      geometry.setIndex(keep);
      if (!this.originals.has(node)) this.originals.set(node, node.geometry);
      else node.geometry.dispose();
      node.geometry = geometry;
    });
    model.userData.injured = true;
    this.surface.exclude(root);
    this.missing.add(name);
    this.group.add(group);
    const velocity = start.clone().sub(model.getWorldPosition(new Vector3())).setY(0).normalize()
      .multiplyScalar(1.25).addScaledVector(dir, 1.1);
    const body = world.createRigidBody(rapier.RigidBodyDesc.dynamic()
      .setTranslation(center.x, center.y, center.z).setLinvel(velocity.x, 1.1, velocity.z)
      .setAngvel({ x: 3, y: left ? 4 : -4, z: -2 }).setAngularDamping(1.2).setCcdEnabled(true));
    for (const endpoint of [start, end]) {
      const axis = endpoint.sub(center);
      const shape = rapier.ColliderDesc.capsule(axis.length() / 2, leg ? 0.095 : 0.074)
        .setTranslation(axis.x / 2, axis.y / 2, axis.z / 2)
        .setRotation(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), axis.normalize()))
        .setCollisionGroups(DROPPED_PROP_GROUPS).setFriction(0.92);
      world.createCollider(shape, body);
    }
    this.pieces.add({ group, body, age: 0 });
    return true;
  }

  update(dt: number) {
    for (const piece of this.pieces) {
      const { body, group } = piece;
      piece.age += dt;
      if (piece.age >= 5 || !body.isValid()) { this.remove(piece); continue; }
      group.position.copy(body.translation());
      group.quaternion.copy(body.rotation());
      group.scale.setScalar(1 - MathUtils.smoothstep(piece.age, 4, 5));
    }
  }

  private remove(piece: Piece) {
    if (piece.body.isValid()) this.physics.world.removeRigidBody(piece.body);
    piece.group.removeFromParent();
    for (const mesh of piece.group.children) (mesh as Mesh).geometry.dispose();
    this.pieces.delete(piece);
  }

  dispose() {
    for (const piece of this.pieces) this.remove(piece);
    for (const [mesh, original] of this.originals) {
      mesh.geometry.dispose();
      mesh.geometry = original;
    }
    this.originals.clear();
    delete this.model.userData.injured;
  }
}
