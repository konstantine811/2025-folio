import type { RapierContext, RapierRigidBody } from "@react-three/rapier";
import { MathUtils, Quaternion, Vector3, type Group, type Object3D, type Vector3Like } from "three";
import type { BodySurface } from "../../../character-controller/rifle/body-surface";
import type { EnemyAgent } from "./enemy-actor";
import { EnemyLimbs } from "./enemy-limbs";
import type { Terrain } from "./enemy-navigation";
import type { JointMotion } from "./enemy-fall";
import { layShell } from "./body-shell";
import { ENEMY_KINDS, type EnemyKind } from "./enemy-kinds";
import { CRAWL_STRIDE, injuredMotion } from "./injured-motion";
import { Knockdown } from "./knockdown";
import { ENEMY_SHOT } from "../physics-layers";

const up = new Vector3(0, 1, 0);
const LIMB_DAMAGE = 18;
/** A heavy body flies less far. */
const POWER = { guard: 1, stalker: 0.94, robot: 0.86 };

/** A blow stops whatever the enemy was doing. */
export function interrupt(brain: EnemyAgent) {
  if ("motion" in brain) {
    brain.interruptClaw();
  } else {
    brain.velocity.setScalar(0);
    brain.aiming = false;
    brain.blocked();
  }
}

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
  private readonly knock: Knockdown;
  private readonly head: Object3D;
  private readonly torso: { center: Object3D; ends: Object3D[] };
  readonly velocity = new Vector3();

  constructor(private readonly context: Pick<RapierContext, "world" | "rapier">, private readonly root: Object3D,
    surface: BodySurface, private readonly sources: Group[],
    private readonly kind: Exclude<EnemyKind, "dummy">, rises: Group[]) {
    super(context, root, surface);
    const bone = (name: string) => root.getObjectByName("mixamorig" + name)!;
    this.head = bone("Head");
    this.torso = { center: bone("Spine1"), ends: [bone("Hips"), bone("Spine2")] };
    this.knock = new Knockdown(context, root, kind, rises);
    this.ray = new context.rapier.Ray(this.next, this.direction);
  }

  readonly proneTorso = () => this.down >= 0.45 || this.knock.low ? this.torso : undefined;

  canKick(brain: EnemyAgent) {
    return !this.crawling && !this.knock.active && !("aloft" in brain && brain.aloft && !brain.climbing);
  }

  /** Thrown off its feet: it flies, falls and gets up where it landed. */
  kick(brain: EnemyAgent, dir: Vector3, velocity: Vector3, stop = 0) {
    if (!this.canKick(brain)) return;
    this.knock.start(dir, { velocity, missing: this.missing, power: POWER[this.kind], stop });
    this.attack = Infinity;
    interrupt(brain);
  }

  /** Rounds have taken its balance: it drops where it stands, and gets up again. */
  drop(brain: EnemyAgent, dir: Vector3, reel: { motion: JointMotion; reset(): void }) {
    if (!this.canKick(brain)) return;
    this.knock.start(dir, { missing: this.missing, reel });
    this.attack = Infinity;
    interrupt(brain);
  }

  /** True while the physics or the rise owns the pose. */
  stepKick(dt: number, brain: EnemyAgent, terrain: Terrain, body: RapierRigidBody) {
    const { knock } = this;
    if (!knock.active) {
      // The motion of a wounded body starts from the pose it has now.
      if (this.missing.size) knock.release();
      else knock.restore();
      return false;
    }
    const down = knock.step(dt, brain, terrain);
    body.setNextKinematicTranslation(brain.position);
    layShell(body, down, ENEMY_KINDS[this.kind].capsule.centre, brain.position, this.torso.ends[0], this.torso.ends[1]);
    return true;
  }

  /** Ease from the end of the rise into the enemy's own pose. */
  recover(dt: number) {
    this.knock.blend(dt);
  }

  /** A blow on a body that lies there. */
  nudge(point: Vector3Like, dir: Vector3, speed: number) {
    if (this.knock.active) this.knock.nudge(this.next.copy(point), dir, speed);
  }

  /** Let the last ragdoll take over. Returns the speed of the flight, if any. */
  release() {
    const speed = this.knock.velocity;
    this.knock.release();
    return speed;
  }

  dispose() {
    this.knock.release();
    super.dispose();
  }

  cut(brain: Pick<EnemyAgent, "position" | "yaw">, bone: Object3D | undefined, dir: Vector3, damage: number) {
    if (!this.sever(bone, dir)) return damage;
    if (this.crawling && this.down < 0) {
      this.down = 0;
      if (this.knock.active) {
        this.knock.collapse(brain);
        this.down = 0.5;
      }
    }
    this.attack = Infinity;
    return Math.min(damage, LIMB_DAMAGE);
  }

  /** Injured actors cannot use two-handed weapons, leap or sprint. They
   * still have to see the player and pass a physics ray to land a bite. */
  pursue(dt: number, brain: EnemyAgent, terrain: Terrain, player: Vector3Like, body: RapierRigidBody) {
    this.pose ??= injuredMotion(this.root, this.sources);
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
    this.pose(this.elapsed, this.stride, this.walking, this.down, this.attack, this.missing, terrain.ground);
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
