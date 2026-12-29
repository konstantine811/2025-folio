import type { RigidBody } from "@dimforge/rapier3d-compat";
import { Vector3, type Vector3Like } from "three";

/**
 * The player's body while a recording leads it: no weight, and through the
 * scenery. Enemy shots still meet it, those are members of the player's group.
 */
export class CarriedBody {
  private body?: RigidBody;
  private saved = { groups: 0, gravity: 1, damping: 0 };
  private readonly last = new Vector3();

  take(body: RigidBody) {
    this.release();
    const collider = body.collider(0), groups = collider.collisionGroups();
    this.body = body;
    this.last.copy(body.translation());
    this.saved = { groups, gravity: body.gravityScale(), damping: body.linearDamping() };
    collider.setCollisionGroups(((groups & 0xffff0000) | (groups >>> 16)) >>> 0);
    body.setGravityScale(0, true);
    body.setLinearDamping(0);
  }
  /** False once something else has moved the body, such as a checkpoint. */
  get followed() { return !!this.body?.isValid() && this.last.distanceToSquared(this.body.translation()) <= 1; }
  /** Be there by the end of this physics step. */
  move({ x, y, z }: Vector3Like, dt: number) {
    if (!this.body) return;
    const at = this.body.translation();
    this.last.set(x, y, z);
    this.body.setLinvel({ x: (x - at.x) / dt, y: (y - at.y) / dt, z: (z - at.z) / dt }, true);
  }
  release(velocity?: Vector3Like) {
    const { body, saved } = this;
    this.body = undefined;
    if (!body?.isValid()) return;
    body.collider(0).setCollisionGroups(saved.groups);
    body.setGravityScale(saved.gravity, true);
    body.setLinearDamping(saved.damping);
    if (velocity) body.setLinvel(velocity, true);
  }
}
