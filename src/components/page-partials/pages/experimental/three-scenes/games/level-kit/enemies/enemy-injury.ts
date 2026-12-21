import type { RapierContext, RapierRigidBody } from "@react-three/rapier";
import { MathUtils, Quaternion, Vector3, type Group, type Object3D, type Vector3Like } from "three";
import type { BodySurface } from "../../../character-controller/rifle/body-surface";
import type { EnemyAgent } from "./enemy-actor";
import { EnemyLimbs } from "./enemy-limbs";
import type { Terrain } from "./enemy-navigation";
import { CRAWL_STRIDE, injuredMotion, staggerMotion } from "./injured-motion";
import { ENEMY_SHOT } from "../physics-layers";

const up = new Vector3(0, 1, 0);
const LIMB_DAMAGE = 18;

export class EnemyInjury extends EnemyLimbs {
  private pose?: ReturnType<typeof injuredMotion>;
  private elapsed = 0;
  private down = -1;
  private stride = 0;
  private walking = 0;
  private attack = Infinity;
  private readonly next = new Vector3();
  private readonly direction = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly ray;
  private readonly shoveDir = new Vector3();
  private stagger?: ReturnType<typeof staggerMotion>;
  private shoveTime = Infinity;
  private readonly head: Object3D;
  private readonly torso: { center: Object3D; ends: Object3D[] };
  readonly velocity = new Vector3();

  constructor(private readonly context: Pick<RapierContext, "world" | "rapier">, private readonly root: Object3D,
    surface: BodySurface, private readonly sources: Group[]) {
    super(context, root, surface);
    const bone = (name: string) => root.getObjectByName("mixamorig" + name)!;
    this.head = bone("Head");
    this.torso = { center: bone("Spine1"), ends: [bone("Hips"), bone("Spine2")] };
    this.ray = new context.rapier.Ray(this.next, this.direction);
  }

  readonly proneTorso = () => this.down >= 0.45 ? this.torso : undefined;

  canKick(brain: EnemyAgent) {
    return !this.crawling && this.shoveTime === Infinity &&
      !("motion" in brain && (brain.motion === "Bound" || brain.motion === "Pounce"));
  }

  kick(brain: EnemyAgent, dir: Vector3) {
    if (!this.canKick(brain)) return;
    this.shoveDir.copy(dir);
    this.shoveTime = 0;
    this.stagger = staggerMotion(this.root, dir);
    this.attack = Infinity;
    if ("motion" in brain) {
      brain.interruptClaw();
    } else {
      brain.velocity.setScalar(0);
      brain.aiming = false;
      brain.blocked();
    }
  }

  /** Kinematic enemies must sweep the push against the same scenery,
   * edges and neighbours as pursuit. A wall stops travel, not stagger. */
  stepKick(dt: number, brain: EnemyAgent, terrain: Terrain, body: RapierRigidBody) {
    if (!Number.isFinite(this.shoveTime)) return false;
    const p = brain.position, dir = this.shoveDir;
    const before = this.shoveTime;
    const t = this.shoveTime += dt;
    const travel = (age: number) => 1.85 * (1 - Math.max(0, 1 - age / 0.46) ** 2);
    const distance = travel(t) - travel(before);
    if (distance > 0 && terrain.advance(brain, distance * dir.x, distance * dir.z, this.next)) p.copy(this.next);
    body.setNextKinematicTranslation(p);
    this.root.position.copy(p);
    this.root.parent?.worldToLocal(this.root.position);
    this.stagger?.(t);
    this.root.updateMatrixWorld(true);
    if (t >= 0.94) {
      this.shoveTime = Infinity;
      this.stagger = undefined;
    }
    return true;
  }

  cut(bone: Object3D | undefined, dir: Vector3, damage: number) {
    if (!this.sever(bone, dir)) return damage;
    if (Number.isFinite(this.shoveTime)) {
      this.shoveTime = Infinity;
      this.stagger?.(0);
      this.stagger = undefined;
    }
    this.pose ??= injuredMotion(this.root, this.sources);
    if (this.crawling && this.down < 0) this.down = 0;
    this.attack = Infinity;
    return Math.min(damage, LIMB_DAMAGE);
  }

  /** Injured actors cannot use two-handed weapons, leap or sprint. They
   * still have to see the player and pass a physics ray to land a bite. */
  pursue(dt: number, brain: EnemyAgent, terrain: Terrain, player: Vector3Like, body: RapierRigidBody) {
    const p = brain.position;
    if ("motion" in brain) {
      brain.motion = "Idle";
      brain.lift = 0;
      brain.pivot = null;
    } else {
      brain.aiming = false;
      brain.reload = -1;
    }
    this.elapsed += dt;
    if (this.down >= 0) this.down += dt;
    const prone = MathUtils.smoothstep(this.down, 0.08, 0.73);
    const floor = terrain.ground(p.x, p.z, p.y + 0.35, 12);
    if (floor && floor.y < p.y) p.y = Math.max(floor.y, p.y - dt * 6);
    brain.eye.copy(p).y += 1.55 - prone * 1.08;
    const target = this.next.copy(player);
    brain.visible = brain.eye.distanceToSquared(target) < 24 ** 2 && terrain.clear(brain.eye, target);
    if (brain.visible) brain.lastKnown.copy(target);
    const dx = brain.lastKnown.x - p.x, dz = brain.lastKnown.z - p.z;
    const distance = Math.hypot(dx, dz);
    const angle = Math.atan2(dx, dz) - brain.yaw;
    const speed = this.crawling ? 2.2 : 3.6;
    brain.yaw += MathUtils.clamp(Math.atan2(Math.sin(angle), Math.cos(angle)), -dt * speed, dt * speed);
    const ready = this.elapsed > 0.53 && (!this.crawling || prone === 1);
    const reach = this.crawling ? 1.28 : 1.06;
    const close = brain.visible && distance < reach && Math.cos(angle) > 0.78;
    if (ready && close && this.attack > 1.75) this.attack = 0;
    const strike = this.attack < 0.57 && this.attack + dt >= 0.57;
    this.attack += dt;
    this.velocity.copy(p);
    if (ready && distance > reach - 0.12 && this.attack > 1 && Math.cos(angle) > 0.45) {
      const arms = 2 - Number(this.missing.has("LeftArm")) - Number(this.missing.has("RightArm"));
      // The planted forearm pulls the body, then travel eases as the
      // elbow recovers. A single arm gives one pull per cycle.
      const phase = this.stride * Math.PI * 2;
      const pull = arms === 2 ? 1 - 0.34 * Math.cos(2 * phase)
        : 1 + (this.missing.has("LeftArm") ? -0.53 : 0.53) * Math.sin(phase);
      const pace = !this.crawling ? 1.05 : arms === 2 ? 0.61 * pull : arms ? 0.38 * pull
        : this.missing.size === 4 ? 0 : 0.12;
      const step = Math.min(distance - reach + 0.12, pace * dt);
      if (terrain.advance(brain, step * Math.sin(brain.yaw), step * Math.cos(brain.yaw), this.next)) p.copy(this.next);
    }
    this.velocity.subVectors(p, this.velocity).divideScalar(Math.max(dt, 0.001));
    const travel = Math.hypot(this.velocity.x, this.velocity.z);
    this.walking = MathUtils.damp(this.walking, Number(travel > 0.04), 10, dt);
    this.stride = (this.stride + dt * travel / (this.crawling ? CRAWL_STRIDE : 1.15)) % 1;
    body.setNextKinematicTranslation(p);
    this.root.position.copy(p);
    this.root.parent?.worldToLocal(this.root.position);
    this.root.rotation.y = brain.yaw;
    this.pose!(this.elapsed, this.stride, this.walking, this.down, this.attack, this.missing, terrain.ground);
    this.root.updateMatrixWorld(true);
    const collider = body.collider(0);
    if (this.crawling) {
      // The long axis follows the prone torso instead of blocking shots overhead.
      this.direction.set(Math.sin(brain.yaw), 0, Math.cos(brain.yaw));
      collider.setRotationWrtParent(this.rotation.setFromUnitVectors(up, this.direction).slerp(identity, 1 - prone));
      collider.setHalfHeight(0.72 - 0.19 * prone);
      collider.setTranslationWrtParent(this.next.set(0, 1.08 - 0.72 * prone, 0));
    }
    if (!strike || !close) return;
    const from = this.head.getWorldPosition(this.next);
    this.direction.copy(player).sub(from);
    const length = this.direction.length();
    if (length > 1.65) return;
    this.ray.origin = from;
    this.ray.dir = this.direction.normalize();
    const hit = this.context.world.castRay(this.ray, length + 0.1, true, undefined, ENEMY_SHOT, undefined, body);
    const other = hit?.collider.parent();
    if ((other?.userData as { type?: string })?.type === "player") return other;
  }
}
const identity = new Quaternion();
