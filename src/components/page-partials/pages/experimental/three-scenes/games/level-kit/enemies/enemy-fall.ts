import type { ColliderDesc, JointData, RevoluteImpulseJoint, RigidBodyDesc, Shape } from "@dimforge/rapier3d-compat";
import type { RapierContext, RapierRigidBody } from "@react-three/rapier";
import { Box3, Quaternion, Vector3, type Object3D, type QuaternionLike, type Vector3Like } from "three";
import { RIFLE_POINTS } from "../../../character-controller/rifle/rifle-config";
import { DROPPED_PROP_GROUPS, RAGDOLL_GROUPS } from "../physics-layers";
import type { Limb } from "./enemy-limbs";
import type { EnemyKind } from "./enemy-kinds";

/** Speed and spin of a joint in the pose that was on screen. */
export type JointMotion = (bone: Object3D) => { move: Vector3; spin: Vector3 } | undefined;
export type Physics = Pick<RapierContext, "world" | "rapier">;
type Impact = {
  model: Object3D;
  rifle?: Object3D;
  missing?: ReadonlySet<Limb>;
  point: Vector3;
  dir: Vector3;
  velocity: Vector3;
  kind: EnemyKind;
  bias: number;
  /** Hips and back turn every way, for a living body. Its owner keeps them in range. */
  loose?: boolean;
};

export type Link = {
  bone: Object3D;
  index: number;
  desc: RigidBodyDesc;
  colliders: ColliderDesc[];
  constraints: { joint: JointData; limits?: [number, number] }[];
  /** The hinge a loose joint would have had. */
  range?: { axis: Vector3; low: number; high: number };
  parent?: Link;
  pivot: Vector3;
  initial: Quaternion;
  parentInverse: Quaternion;
  rotation: Quaternion;
};

const Y = new Vector3(0, 1, 0);
// Only the dedicated player shape can push limbs. Keep both out of
// navigation, ground queries, living hit capsules and shot rays.
const localPlayer = new Vector3();
const ZERO = new Vector3();
const speedSq = (v: Vector3Like) => v.x * v.x + v.y * v.y + v.z * v.z;
const difference = (a: Vector3, b: Vector3) => a.clone().sub(b);
const at = (bone: Object3D) => new Vector3().setFromMatrixPosition(bone.matrixWorld);
const between = (a: Vector3, b: Vector3, t: number) => a.clone().lerp(b, t);

/** A short-lived articulated body built from the exact pose at impact.
 * Each body starts with world-aligned axes at its joint. Its rotation is
 * therefore a delta that also works on rigs with different bind axes. */
export class EnemyFall {
  protected readonly links: Link[] = [];
  protected readonly bodies: RapierRigidBody[] = [];
  private readonly bounds = new Box3();
  private readonly riflePosition = new Vector3();
  private rifleSupported = false;
  protected readonly offset: Vector3;
  readonly model: Object3D;
  readonly kind: Impact["kind"];
  protected readonly world: Physics["world"];
  private readonly rifle?: Object3D;
  /** Seconds the body still hangs in the air on the blade that threw it. */
  private held = 0;
  private readonly halted: { move: Vector3; spin: Vector3 }[] = [];
  private elapsed = 0;
  private still = 0;
  readonly settled = () => this.bodies.length === 0;

  constructor({ world, rapier }: Physics, { model, rifle, point, dir, velocity, kind, bias, missing, loose }: Impact) {
    this.world = world;
    this.model = model;
    this.kind = kind;
    this.rifle = rifle;
    model.updateWorldMatrix(true, true);
    const joint = (name: string) => model.getObjectByName("mixamorig" + name)!;
    const pos = (name: string) => at(joint(name));
    const stalker = kind === "stalker", robot = kind === "robot";
    const drift = velocity.clone().clampLength(0, 7).multiplyScalar(0.58);
    const shot = dir.clone().normalize();
    const side = new Vector3().crossVectors(Y, shot).normalize();
    const kick = shot.clone().multiplyScalar(robot ? 1.9 : 2.25).addScaledVector(side, bias * 0.88);

    function shape(link: Link, a: Vector3, b: Vector3, radius: number, mass: number) {
      const axis = difference(b, a);
      const centre = between(a, b, 0.5).sub(link.pivot);
      const collider = axis.lengthSq() < 1e-6 ? rapier.ColliderDesc.ball(radius)
        : rapier.ColliderDesc.capsule(axis.length() / 2, radius)
          .setRotation(new Quaternion().setFromUnitVectors(Y, axis.normalize()));
      link.colliders.push(collider.setTranslation(centre.x, centre.y, centre.z)
        .setMass(mass).setFriction(0.9).setCollisionGroups(RAGDOLL_GROUPS));
    }

    const link = (name: string | Object3D, impulse: number, parent?: Link, hinge?: [Vector3, number, number]): Link => {
      const bone = typeof name === "string" ? joint(name) : name;
      const pivot = at(bone);
      const v = drift.clone().addScaledVector(kick, impulse);
      const desc = rapier.RigidBodyDesc.dynamic()
        .setTranslation(pivot.x, pivot.y, pivot.z).setLinvel(v.x, v.y, v.z)
        .setGravityScale(1.85).setLinearDamping(0.32).setAngularDamping(3.0).setSoftCcdPrediction(0.09);
      const constraints: Link["constraints"] = [];
      const free = loose && !!hinge && /Spine1|UpLeg/.test(String(name));
      if (parent) {
        const anchor = difference(pivot, parent.pivot);
        const origin = new Vector3();
        const { JointData, JointAxesMask: axes } = rapier;
        // Hold axial twist at the neck while retaining both swing axes.
        const spec = hinge && !free ? JointData.revolute(anchor, origin, hinge[0])
          : name === "Neck" ? JointData.generic(anchor, origin, difference(crown, pivot).normalize(),
            axes.LinX | axes.LinY | axes.LinZ | axes.AngX)
          : JointData.spherical(anchor, origin);
        constraints.push({ joint: spec, limits: hinge && !free ? [hinge[1], hinge[2]] : undefined });
      }
      const result: Link = {
        index: this.links.length, desc, colliders: [], constraints,
        range: free ? { axis: hinge[0].clone(), low: hinge[1], high: hinge[2] } : undefined,
        bone, parent, pivot, rotation: new Quaternion(),
        initial: bone.getWorldQuaternion(new Quaternion()),
        parentInverse: bone.parent!.getWorldQuaternion(new Quaternion()).invert(),
      };
      this.links.push(result);
      return result;
    };

    const hips = pos("Hips"), spine = pos("Spine1"), head = pos("Head");
    const crown = between(head, pos("HeadTop_End"), stalker ? 0.27 : robot ? 0.2 : 0.37);
    this.offset = hips.clone().sub(at(model));
    const across = difference(pos("LeftUpLeg"), pos("RightUpLeg")).normalize();
    const shoulders = difference(pos("LeftArm"), pos("RightArm")).normalize();
    const pelvis = link("Hips", 0.43);
    pelvis.desc.setAngvel(shoulders.clone().cross(Y).multiplyScalar(2.8 * bias));
    shape(pelvis, hips, between(hips, spine, 0.52), robot ? 0.182 : stalker ? 0.16 : 0.145, 15);
    // Measure bend in the current pose. A sprint may start with the torso
    // already folded forward and the knees bent almost to their limits.
    const down = difference(hips, spine).projectOnPlane(across).normalize();
    const pitch = (v: Vector3) => Math.atan2(down.clone().cross(v).dot(across), down.dot(v));
    const lean = pitch(difference(spine, pos("Neck")));
    const chest = link("Spine1", 1.24, pelvis, [across, Math.min(-0.08, -0.48 - lean), Math.max(0.08, 0.72 - lean)]);
    shape(chest, spine, pos("Spine2"), stalker ? 0.235 : robot ? 0.18 : 0.145, 17);
    const left = pos("LeftArm"), right = pos("RightArm");
    shape(chest, between(left, right, 0.16), between(left, right, 0.84), stalker ? 0.141 : 0.11, 4);
    const skull = link("Neck", 1.35, chest);
    shape(skull, crown, crown, stalker ? 0.18 : robot ? 0.13 : 0.14, 5);
    // Let the head rest sideways. Limit its swing to a cone
    // around the spine by tethering its centre to the extended chest axis.
    const reach = difference(crown, skull.pivot);
    const anchor = difference(skull.pivot, spine);
    anchor.setLength(anchor.length() + reach.length());
    const limit = rapier.JointData.rope(reach.length() * 1.17, anchor, reach);
    skull.constraints.push({ joint: limit });
    skull.desc.setAngularDamping(9);

    for (const sign of [-1, 1]) {
      const prefix = sign === 1 ? "Left" : "Right";
      if (missing?.has(`${prefix}UpLeg`)) continue;
      const hip = pos(prefix + "UpLeg"), knee = pos(prefix + "Leg"), ankle = pos(prefix + "Foot");
      const toe = pos(prefix + "ToeBase");
      const upper = difference(knee, hip).normalize(), lower = difference(ankle, knee).normalize();
      const kneeAxis = new Vector3().crossVectors(upper, lower);
      const bend = Math.atan2(kneeAxis.length(), upper.dot(lower));
      if (kneeAxis.lengthSq() < 0.01) kneeAxis.copy(across);
      const hipAngle = pitch(upper);
      const thigh = link(prefix + "UpLeg", 0.23, pelvis, [across, -1.57 - hipAngle, 0.52 - hipAngle]);
      shape(thigh, between(hip, knee, 0.13), between(hip, knee, 0.9), 0.098, 8);
      const shin = link(prefix + "Leg", 0.03, thigh, [kneeAxis.normalize(), -bend, 2.12 - bend]);
      shape(shin, knee, ankle, stalker ? 0.088 : 0.078, 4);
      const foot = link(prefix + "Foot", 0, shin, [kneeAxis, -0.85, 0.86]);
      const heel = between(ankle, toe, 0.32), ball = between(ankle, toe, 0.86), sole = stalker ? 0.092 : 0.064;
      if (kind === "dummy") {
        // It has to stand on this shape. Inside the floor it would tip the toes up.
        const floor = at(model).y + sole + 0.004;
        heel.y = Math.max(heel.y, floor);
        ball.y = Math.max(ball.y, floor);
      }
      shape(foot, heel, ball, sole, 1.25);

    }
    for (const sign of [-1, 1]) {
      const prefix = sign === 1 ? "Left" : "Right";
      if (missing?.has(`${prefix}Arm`)) continue;
      const shoulder = pos(prefix + "Arm"), elbow = pos(prefix + "ForeArm"), wrist = pos(prefix + "Hand");
      const arm = link(prefix + "Arm", 0.94 + sign * bias * 0.44, chest);
      shape(arm, between(shoulder, elbow, 0.18), elbow, stalker ? 0.093 : 0.069, 3.2);
      const humerus = difference(elbow, shoulder), forearm = difference(wrist, elbow);
      const flex = humerus.angleTo(forearm);
      const axis = humerus.cross(forearm);
      if (axis.lengthSq() < 0.0001) axis.copy(shoulders).negate();
      const lowerArm = link(prefix + "ForeArm", 0.53 - sign * bias * 0.62, arm, [axis.normalize(), -flex, 2.43 - flex]);
      shape(lowerArm, elbow, wrist, 0.058, 2);
      if (stalker || robot) {
        const palm = pos(prefix + "HandMiddle1"), tip = pos(prefix + "HandMiddle4");
        const claw = link(prefix + "Hand", 0.38, lowerArm, [axis, -1.18, 1.18]);
        shape(claw, wrist, palm, 0.06, 0.75);
        shape(claw, palm, between(palm, tip, 0.86), 0.043, 0.35);
      } else {
        const finger = joint(prefix + "Hand").children.find(child => /middle1/i.test(child.name));
        shape(lowerArm, wrist, finger ? at(finger) : between(elbow, wrist, 1.28), 0.053, 0.6);
      }
    }

    // A local kick on the struck part adds rotation to the general recoil.
    let nearest = chest;
    for (const part of this.links) {
      if (part.pivot.distanceToSquared(point) < nearest.pivot.distanceToSquared(point)) nearest = part;
    }
    const hit = difference(point, nearest.pivot).clampLength(0, 0.19).add(nearest.pivot);

    if (rifle) {
      const gun = link(rifle, 0.2);
      const { stock, muzzle, grip, magazine } = RIFLE_POINTS;
      // A continuous, bevelled profile lets a ledge slide past the gap
      // between the barrel and magazine instead of hooking the AK there.
      const points: number[] = [];
      for (const p of [stock, muzzle, grip, magazine]) {
        for (const sign of [-1, 1]) {
          const v = p.clone();
          v.x += sign * 0.015;
          if (p === grip || p === magazine) v.y -= 0.055;
          v.applyMatrix4(rifle.matrixWorld).sub(gun.pivot);
          points.push(v.x, v.y, v.z);
        }
      }
      const hull = rapier.ColliderDesc.roundConvexHull(new Float32Array(points), 0.017)!;
      gun.colliders.push(hull.setMass(3.8).setFriction(0.45).setCollisionGroups(DROPPED_PROP_GROUPS));
      gun.desc.setSoftCcdPrediction(0).setCcdEnabled(true);
      drift.addScaledVector(across, -1.53);
      gun.desc.setLinvel(drift.x, drift.y, drift.z);
      // Roll onto a broad side, away from balancing on the magazine.
      const barrel = rifle.getWorldDirection(new Vector3());
      gun.desc.setAngvel(shoulders.clone().cross(Y).multiplyScalar(3)
        .addScaledVector(barrel, bias < 0 ? -5 : 5).addScaledVector(Y, bias * 3));
    }
    this.activate();
    const struck = this.bodies[nearest.index];
    struck.applyImpulseAtPoint(shot.multiplyScalar(Math.min(16, 2.6 * struck.mass())), hit, true);
  }

  /** Carry on with the movement the body was animated with. */
  drive(motion: JointMotion) {
    for (const [i, body] of this.bodies.entries()) {
      const { bone, pivot } = this.links[i], own = motion(bone);
      if (!own) continue;
      const spin = own.spin.clone().clampLength(0, 9);
      const arm = new Vector3().copy(body.worldCom()).sub(pivot);
      body.setLinvel(own.move.clone().clampLength(0, 6).add(arm.crossVectors(spin, arm)).addScaledVector(new Vector3().copy(body.linvel()), 0.2), true);
      body.setAngvel(spin, true);
    }
  }

  /** Freeze the whole body for a moment, then let it go on with the same speed. */
  hold(seconds = 0) {
    if (!(seconds > 0) || !this.bodies.length) return;
    if (!this.held) for (const [i, body] of this.bodies.entries()) {
      this.halted[i] = { move: new Vector3().copy(body.linvel()), spin: new Vector3().copy(body.angvel()) };
      body.setEnabled(false);
    }
    this.held = Math.max(this.held, seconds);
  }

  protected get frozen() { return this.held > 0; }

  /** True while the body hangs frozen. */
  protected hanging(dt: number) {
    if (!this.held) return false;
    this.held = Math.max(0, this.held - dt);
    if (this.held) return true;
    for (const [i, body] of this.bodies.entries()) {
      body.setEnabled(true);
      const speed = this.halted[i];
      if (!speed) continue;
      body.setLinvel(speed.move, true);
      body.setAngvel(speed.spin, true);
    }
    return false;
  }

  protected activate() {
    this.held = 0;
    this.elapsed = this.still = 0;
    for (const part of this.links) {
      const body = this.world.createRigidBody(part.desc);
      this.bodies.push(body);
      if (part.parent) {
        for (const { joint, limits } of part.constraints) {
          const connection = this.world.createImpulseJoint(joint, this.bodies[part.parent.index], body, true);
          connection.setContactsEnabled(false);
          if (limits) (connection as RevoluteImpulseJoint).setLimits(...limits);
        }
      }
      for (const collider of part.colliders) this.world.createCollider(collider, body);
    }
  }

  private supported(body: RapierRigidBody) {
    const gun = body.collider(0);
    let supported = false;
    this.world.contactPairsWith(gun, other => {
      this.world.contactPair(gun, other, (manifold, flipped) => {
        const up = manifold.normal().y * (flipped ? 1 : -1);
        if (up > 0.45 && manifold.numSolverContacts() > 0) supported = true;
      });
    });
    return supported;
  }

  /** Save the exact rigid transforms, including joint frames, without
   * leaving a sleeping skeleton in the world's interpolation loop. */
  private suspend() {
    this.bounds.makeEmpty();
    for (const part of this.links) {
      const body = this.bodies[part.index];
      if (part.bone === this.rifle) continue;
      const p = body.translation();
      part.desc.setTranslation(p.x, p.y, p.z).setRotation(body.rotation())
        .setLinvel(0, 0, 0).setAngvel(ZERO);
      this.bounds.expandByPoint(part.pivot.copy(p));
    }
    // The detached rifle is the last link and stays where it landed.
    if (this.rifle && this.links[this.links.length - 1].bone === this.rifle) {
      if (!this.rifleSupported) this.rifle.visible = false;
      this.links.pop();
    }
    this.removeBodies();
  }

  /** Called before the physics step, only when the player moves. Test the
   * saved limb shapes so a near miss cannot restart a settled ragdoll. */
  touch(player: Vector3, shape: Shape, reach: number) {
    if (!this.settled() || !this.links.length || this.bounds.distanceToPoint(player) > reach) return;
    for (const { desc, colliders, rotation } of this.links) {
      // At the end of update, rotation holds the inverse world rotation.
      localPlayer.copy(player).sub(desc.translation).applyQuaternion(rotation);
      for (const c of colliders) {
        if (c.shape.intersectsShape(c.translation, c.rotation, shape, localPlayer, rotation)) {
          this.activate();
          return;
        }
      }
    }
  }

  /** Turn one bone to its body. Parents precede their children, and
   * `rotation` keeps the inverse for the child joints. */
  protected bend({ bone, parent, rotation, parentInverse, initial }: Link, body: QuaternionLike) {
    rotation.copy(body);
    bone.quaternion.copy(parentInverse);
    if (parent) bone.quaternion.multiply(parent.rotation);
    bone.quaternion.multiply(rotation).multiply(initial).normalize();
    rotation.invert();
  }

  update(dt: number, detailPosition?: Vector3) {
    if (this.settled()) return;
    if (this.hanging(dt)) dt = 0;
    this.elapsed += dt;
    const root = this.bodies[0];
    // The actor's LOD must follow the hips even after repeated nudges.
    this.model.position.copy(root.translation());
    detailPosition?.copy(this.model.position);
    this.model.position.sub(this.offset);
    this.model.parent?.worldToLocal(this.model.position);
    // Give small residual joint vibrations a budget, but never stop a
    // moving torso just because it is crossing the apex or a ledge.
    const quietCore = this.elapsed > 2.15 && speedSq(root.linvel()) < 0.06
      && speedSq(this.bodies[1].linvel()) < 0.06;
    let moving = false;
    for (const part of this.links) {
      const { bone } = part;
      const body = this.bodies[part.index];
      this.bend(part, body.rotation());
      if (bone === this.rifle) {
        // A quiet torso says nothing about a gun slipping off a platform.
        this.riflePosition.copy(body.translation());
        this.rifleSupported = this.supported(body);
        moving ||= !this.rifleSupported || speedSq(body.linvel()) > 0.0025 || speedSq(body.angvel()) > 0.01;
      } else if (!moving && !quietCore) {
        moving = speedSq(body.linvel()) > 0.025 || speedSq(body.angvel()) > 0.12;
      }
    }
    if (this.rifle) this.model.worldToLocal(this.rifle.position.copy(this.riflePosition));
    this.still = moving ? 0 : this.still + dt;
    if (this.still > 0.2) this.suspend();
    else if (this.elapsed > 7) {
      // Ledges at the edge of the level can lead into empty space.
      if (root.linvel().y < -8) {
        this.model.visible = false;
        this.dispose();
      } else this.suspend();
    }
  }

  retire() {
    this.dispose();
    // The guard's detached AK still uses this root as its reference frame.
    if (this.rifle) {
      // A weapon that fell out of the level has no landing pose to keep.
      if (!this.rifleSupported) this.rifle.visible = false;
      for (const child of this.model.children) if (child !== this.rifle) child.visible = false;
    } else this.model.visible = false;
  }

  protected removeBodies() {
    // Removing a Rapier body also releases its colliders and attached joints.
    for (const body of this.bodies) if (body.isValid()) this.world.removeRigidBody(body);
    this.bodies.length = 0;
  }

  dispose() {
    this.removeBodies();
    this.links.length = 0;
  }
}
