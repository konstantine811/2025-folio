import type { RapierContext, RapierRigidBody } from "@react-three/rapier";
import { Vector3 } from "three";
import { PUSHER_GROUPS } from "../physics-layers";
import type { EnemyFall } from "./enemy-fall";

type Physics = Pick<RapierContext, "world" | "rapier">;

/** One-way contact. The movement capsule floats above stairs, so a separate
 * low-friction body reaches the soles without ever lifting or trapping the player. */
export class RagdollContact {
  private mover?: RapierRigidBody;
  private player?: RapierRigidBody;
  private readonly position = new Vector3();
  private reach = 0;
  private readonly velocity = new Vector3();

  constructor(private readonly physics: Physics) {}

  step(player: RapierRigidBody | undefined, fallen: Set<EnemyFall>) {
    if (this.mover && (this.player !== player || !fallen.size)) this.dispose();
    if (!player || !fallen.size || !player.numColliders()) return;
    const p = player.translation();
    if (!this.mover) {
      const { world, rapier } = this.physics;
      const capsule = player.collider(0);
      const radius = capsule.radius();
      // The character controller raises the bottom of the capsule but
      // preserves its top. Derive the true sole height for both player rigs.
      const height = capsule.halfHeight() + radius + capsule.translation().y - p.y;
      const foot = rapier.ColliderDesc.roundCylinder(height - 0.08, radius * 0.83 - 0.05, 0.05)
        .setMass(22).setFriction(0.04).setFrictionCombineRule(rapier.CoefficientCombineRule.Min)
        .setCollisionGroups(PUSHER_GROUPS);
      this.player = player;
      this.position.copy(p);
      this.reach = height + 1; // includes the longest limb from its pivot
      this.mover = world.createRigidBody(rapier.RigidBodyDesc.dynamic()
        .setLinearDamping(16).setGravityScale(0).lockRotations().setTranslation(p.x, p.y, p.z));
      world.createCollider(foot, this.mover);
    }
    const v = this.velocity.subVectors(p, this.position);
    if (v.lengthSq() < 1e-8) {
      this.mover.setLinvel(v, false);
      return;
    }
    // Never sweep the map on respawn. Use finite mass and limit shove
    // speed so a sprint into a wall cannot pin or launch a limb.
    if (v.lengthSq() > 1) {
      this.position.copy(p);
      v.setScalar(0);
    }
    this.mover.setTranslation(this.position, true);
    this.mover.setLinvel(v.multiplyScalar(0.86 / this.physics.world.timestep).clampLength(0, 5.2), true);
    this.position.copy(p);
    const shape = this.mover.collider(0).shape;
    for (const fall of fallen) fall.touch(this.position, shape, this.reach);
  }

  dispose() {
    if (this.mover?.isValid()) this.physics.world.removeRigidBody(this.mover);
    this.mover = this.player = undefined;
  }
}
