import type { RapierContext, RapierRigidBody } from "@react-three/rapier";
import { MathUtils, Vector3, type Object3D } from "three";
import type { BloodFx } from "../../../character-controller/rifle/rifle-blood";
import { RIFLE_POINTS } from "../../../character-controller/rifle/rifle-config";
import { ENEMY_SHOT } from "../physics-layers";
import { isPlayerBody } from "./enemy-actor";
import type { Terrain } from "./enemy-navigation";
import { ENEMY_WEAPONS } from "./enemy-kinds";
import type { Encounter } from "./level-combat";
import type { StalkerBrain } from "./stalker-brain";

const { damage, range: RANGE = Infinity } = ENEMY_WEAPONS.machineGun;
const BURST = 4;

/**
 * A hand-held firearm on a hunter that stops to shoot: four-round bursts
 * while it stands still, facing a visible player within range.
 */
export class BurstGun {
  readonly muzzle = new Vector3();
  /** Seconds left on the muzzle flash. */
  flash = 0;
  private burst = 0;
  private cooldown = 0.65;
  private readonly direction = new Vector3();
  private readonly ray: InstanceType<RapierContext["rapier"]["Ray"]>;

  constructor(private readonly world: RapierContext["world"], rapier: RapierContext["rapier"], private readonly holder: Object3D) {
    this.ray = new rapier.Ray(new Vector3(), this.direction);
  }

  /** True when a round left the muzzle this frame. */
  step(dt: number, brain: StalkerBrain, target: Vector3, terrain: Terrain, body: RapierRigidBody, encounter: Encounter, blood?: BloodFx | null) {
    const { ray, direction, muzzle } = this;
    this.flash -= dt;
    const dx = target.x - brain.position.x, dz = target.z - brain.position.z;
    const range = Math.hypot(dx, dz);
    const aligned = dx * Math.sin(brain.yaw) + dz * Math.cos(brain.yaw) > 0.98 * range;
    if (!brain.visible || brain.pivot || brain.motion !== "Idle" || !aligned || range > RANGE) {
      this.cooldown = Math.max(this.cooldown, 0.45);
      this.burst = 0;
      return false;
    }
    if ((this.cooldown -= dt) > 0) return false;
    this.holder.localToWorld(muzzle.copy(RIFLE_POINTS.muzzle));
    if (!terrain.clear(brain.eye, muzzle)) return false;
    // At point blank the barrel may already extend past the player.
    ray.origin = range < 1.6 ? brain.eye : muzzle;
    direction.copy(target).sub(ray.origin).normalize();
    direction.x += MathUtils.randFloatSpread(0.105);
    direction.y += MathUtils.randFloatSpread(0.075);
    direction.z += MathUtils.randFloatSpread(0.105);
    ray.dir = direction.normalize();
    const hit = this.world.castRay(ray, 22, true, undefined, ENEMY_SHOT, undefined, body);
    const other = hit?.collider.parent();
    if (hit && other && isPlayerBody(other) && encounter.hit(other, damage, undefined, direction)) {
      blood?.playerHit(new Vector3().copy(ray.origin).addScaledVector(direction, hit.timeOfImpact), direction);
    }
    this.burst = (this.burst + 1) % BURST;
    this.cooldown = this.burst ? 0.11 : 1.65;
    this.flash = 0.055;
    return true;
  }
}
