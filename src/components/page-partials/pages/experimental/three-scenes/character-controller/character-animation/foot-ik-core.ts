import { Bone, MathUtils, Object3D, Quaternion, Vector3 } from "three";
import { WALKABLE_NORMAL_Y } from "../physics/ray-cast";

/**
 * Foot IK core (no React / rapier): Unreal "Foot Placement" for Mixamo rigs.
 * Ground is queried through a callback, so the exact same solver runs in the
 * game (rapier rays) and in offline tests (analytic ground).
 */

export type GroundHit = { y: number; nx: number; ny: number; nz: number };
/** Vertical ray down from (x, fromY, z), `length` long → walkable hit or null. */
export type GroundQuery = (x: number, z: number, fromY: number, length: number) => GroundHit | null;

export type Leg = {
  up: Bone;
  knee: Bone;
  foot: Bone;
  toe: Bone | null;
  /** correction of the ankle height this frame (m, world) */
  need: number;
  /** 0..1 how planted the foot is. */
  plant: number;
  /** Hips drop this foot asks for (only while standing). */
  support: number;
  /** filtered ground height under this foot (null until first hit) */
  ground: number | null;
  /** smoothed sole tilt toward the ground normal */
  tilt: Quaternion;
};

const BONES = {
  hips: "Hips",
  left: ["LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase"],
  right: ["RightUpLeg", "RightLeg", "RightFoot", "RightToeBase"],
} as const;

const MAX_UP = 0.55; // max foot lift relative to the animation
const MAX_DOWN = 0.55; // max hips drop
const MAX_HIPS_UP = 0.08; // capsule hovering a bit above the floor
const MAX_TILT = MathUtils.degToRad(35);
/** Below this ankle lift (m) the foot counts as planted. */
const PLANTED_STRIDE = 0.035;
const UP = new Vector3(0, 1, 0);

const vA = new Vector3();
const vB = new Vector3();
const vC = new Vector3();
const vT = new Vector3();
const vAxis = new Vector3();
const vTmp = new Vector3();
const qTmp = new Quaternion();
const qParent = new Quaternion();
const qWorld = new Quaternion();
const qFootWorld = new Quaternion();

function findBone(root: Object3D, suffix: string): Bone | null {
  let found: Bone | null = null;
  root.traverse((o) => {
    if (!found && (o as Bone).isBone && o.name.replace(/[:_]/g, "").endsWith(suffix)) {
      // "mixamorigLeftLeg" ends with LeftLeg but "…LeftUpLeg" must not match "LeftLeg"
      if (suffix.endsWith("Leg") && !suffix.endsWith("UpLeg") && o.name.endsWith("UpLeg")) return;
      found = o as Bone;
    }
  });
  return found;
}

/** Rotate a bone by a world-space rotation, keeping its children attached. */
function rotateBoneWorld(bone: Object3D, rotation: Quaternion) {
  bone.getWorldQuaternion(qWorld);
  qWorld.premultiply(rotation);
  bone.parent!.getWorldQuaternion(qParent);
  bone.quaternion.copy(qParent.invert().multiply(qWorld));
  bone.updateWorldMatrix(false, true);
}

function setBoneWorldQuaternion(bone: Object3D, world: Quaternion) {
  bone.parent!.getWorldQuaternion(qParent);
  bone.quaternion.copy(qParent.invert().multiply(world));
  bone.updateWorldMatrix(false, true);
}

/**
 * Analytic two-bone IK: move `foot` to `target` by bending hip + knee.
 * `pole` is the direction the knee must point (forward, a bit outward). The
 * bend axis comes from it — never from the leg itself: a nearly straight leg
 * gives a random axis and the knees caved in / crossed.
 */
function solveTwoBone(leg: Leg, target: Vector3, pole: Vector3) {
  const { up, knee, foot } = leg;
  foot.getWorldQuaternion(qFootWorld);
  if (target.distanceToSquared(foot.getWorldPosition(vC)) < 1e-8) return;

  const H = up.getWorldPosition(vA);
  const K = knee.getWorldPosition(vB);
  const F = foot.getWorldPosition(vC);
  const a = H.distanceTo(K);
  const b = K.distanceTo(F);
  const d = Math.min(Math.max(H.distanceTo(target), Math.abs(a - b) + 1e-3), a + b - 1e-3);

  // 1) knee: change the interior angle to reach distance d
  const current = vTmp.copy(H).sub(K).angleTo(vT.copy(F).sub(K));
  const desired = Math.acos(Math.min(1, Math.max(-1, (a * a + b * b - d * d) / (2 * a * b))));
  // bend plane contains the hip→target line and the pole
  vAxis.copy(target).sub(H).cross(pole);
  if (vAxis.lengthSq() < 1e-8) vAxis.copy(K).sub(H).cross(vT.copy(F).sub(K));
  if (vAxis.lengthSq() < 1e-8) return;
  vAxis.normalize();
  const delta = current - desired;
  if (Math.abs(delta) < 1e-4) return;
  // Deterministic direction (no per-frame sign test → no flicker): with
  // axis = (target − hip) × pole, rotating the shin by −delta bends the knee
  // toward the pole when delta > 0 and straightens it when delta < 0.
  qTmp.setFromAxisAngle(vAxis, -delta);
  rotateBoneWorld(knee, qTmp);

  // 2) hip: swing the whole leg so the foot points at the target
  up.getWorldPosition(H);
  foot.getWorldPosition(F);
  const from = vTmp.copy(F).sub(H).normalize();
  const to = vT.copy(target).sub(H).normalize();
  qTmp.setFromUnitVectors(from, to);
  rotateBoneWorld(up, qTmp);

  // 3) keep the animated foot orientation (flat sole)
  setBoneWorldQuaternion(foot, qFootWorld);
}


export class FootIKSolver {
  rig: { hips: Bone; legs: [Leg, Leg] } | null = null;
  /** ankle height above the sole, measured from the idle pose */
  ankleRest: number | null = null;
  /** toe joint height above the sole, measured from the idle pose */
  toeRest: number | null = null;
  private restSamples: number[] = [];
  private toeSamples: number[] = [];
  pelvis = 0;
  ikWeight = 0;
  private lastLegBones: { bone: Bone; base: Quaternion; written: Quaternion }[] = [];
  private lastHips: { base: Vector3; written: Vector3 } | null = null;
  private rootPos = new Vector3();
  private prevRootY: number | null = null;
  private forward = new Vector3();
  private kneePoleL = new Vector3();
  private kneePoleR = new Vector3();
  private normal = new Vector3();
  private tiltTarget = new Quaternion();

  /**
   * Ground for the ankle (highest of the heel/toe surface planes, taken under
   * the ankle) and the raw ground height right under the toe.
   */
  private groundUnder(leg: Leg, fromY: number, length: number, query: GroundQuery) {
    let best: GroundHit | null = null;
    let toeY: number | null = null;
    const ankle = leg.foot.getWorldPosition(vB);
    const probe = (p: Vector3) => {
      const hit = query(p.x, p.z, fromY, length);
      if (!hit || hit.ny < WALKABLE_NORMAL_Y) return undefined;
      // Height of that hit's surface plane right under the ANKLE: on a slope the
      // toe hit is higher/lower only because it is further along — using it raw
      // lifted the whole foot ~10 cm off an uphill slope. On stairs (flat treads)
      // a toe on the next step still reads higher and lifts the foot.
      const y = hit.y - (hit.nx * (ankle.x - p.x) + hit.nz * (ankle.z - p.z)) / hit.ny;
      if (!best || y > best.y) best = { ...hit, y };
      return hit.y;
    };
    probe(vA.copy(ankle));
    if (leg.toe) toeY = probe(leg.toe.getWorldPosition(vA)) ?? null;
    return { ankle: best as GroundHit | null, toeY };
  }

  /** Call after the animation mixer, every frame. `root` = model group (origin at the feet). */
  update(root: Object3D, delta: number, enabled: boolean, query: GroundQuery) {

    if (!this.rig) {
      const hips = findBone(root, BONES.hips);
      const l = BONES.left.map((n) => findBone(root, n));
      const r = BONES.right.map((n) => findBone(root, n));
      if (!hips || l.slice(0, 3).some((b) => !b) || r.slice(0, 3).some((b) => !b)) return;
      const leg = (b: (Bone | null)[]): Leg => ({
        up: b[0]!,
        knee: b[1]!,
        foot: b[2]!,
        toe: b[3],
        need: 0,
        plant: 1,
        support: 0,
        ground: null,
        tilt: new Quaternion(),
      });
      this.rig = { hips, legs: [leg(l), leg(r)] };
    }
    const { hips, legs } = this.rig;

    // If the clip doesn't key hip position, undo last frame's offset first.
    if (this.lastHips && hips.position.equals(this.lastHips.written)) {
      hips.position.copy(this.lastHips.base);
    }
    // Same for the leg bones: AnimationMixer skips writing a bone whose value
    // didn't change since last frame (held keys), so last frame's IK would stay
    // on it and this frame's IK would stack on top → the foot flies off.
    for (const saved of this.lastLegBones) {
      if (saved.bone.quaternion.equals(saved.written)) saved.bone.quaternion.copy(saved.base);
    }
    this.lastLegBones.length = 0;

    root.updateWorldMatrix(true, true);
    root.getWorldPosition(this.rootPos);
    const rootDy = this.prevRootY === null ? 0 : this.rootPos.y - this.prevRootY;
    this.prevRootY = this.rootPos.y;
    const rootQuat = root.getWorldQuaternion(qTmp);
    this.forward.set(0, 0, 1).applyQuaternion(rootQuat);
    vTmp.set(0, 1, 0).cross(this.forward);
    if (vTmp.lengthSq() < 1e-6) vTmp.set(1, 0, 0);
    vTmp.normalize();
    // knees point this.forward and slightly outward (vTmp = character's left/right axis)
    this.kneePoleL.copy(this.forward).addScaledVector(vTmp, 0.18).normalize();
    this.kneePoleR.copy(this.forward).addScaledVector(vTmp, -0.18).normalize();
    const dt = Math.min(delta, 0.05);

    // Learn ankle height from idle frames (pure animation, no IK).
    if (this.ankleRest === null) {
      const lY = legs[0].foot.getWorldPosition(vA).y - this.rootPos.y;
      const rY = legs[1].foot.getWorldPosition(vB).y - this.rootPos.y;
      this.restSamples.push((lY + rY) * 0.5);
      const [lt, rt] = [legs[0].toe, legs[1].toe];
      if (lt && rt) {
        this.toeSamples.push(
          (lt.getWorldPosition(vA).y + rt.getWorldPosition(vB).y) * 0.5 - this.rootPos.y,
        );
      }
      if (this.restSamples.length >= 20) {
        const median = (xs: number[]) => [...xs].sort((x, y) => x - y)[xs.length >> 1];
        this.ankleRest = Math.max(0.02, median(this.restSamples));
        if (this.toeSamples.length) this.toeRest = Math.max(0, median(this.toeSamples));
      }
      return;
    }
    const rest = this.ankleRest;

    // IK weight fades in on the ground and out in the air — no hard switches
    this.ikWeight = MathUtils.clamp(this.ikWeight + (enabled ? dt / 0.25 : -dt / 0.15), 0, 1);
    const w = this.ikWeight;

    // 1) per foot: filtered ground height, then the ankle correction it needs
    legs.forEach((leg) => {
      const ankleY = leg.foot.getWorldPosition(vC).y;
      const stride = Math.max(0, ankleY - this.rootPos.y - rest); // animation lift (swing)
      const planted = stride < PLANTED_STRIDE;
      const fromY = Math.max(ankleY + 0.3, this.rootPos.y + MAX_UP + 0.1);
      const ground = this.groundUnder(leg, fromY, fromY - (this.rootPos.y - MAX_DOWN) + 0.25, query);
      const raw = ground.ankle;

      this.tiltTarget.identity();
      if (raw) {
        if (leg.ground === null) leg.ground = raw.y;
        // A swinging foot travels with the body, so carry its ground estimate
        // along with the root (no lag running up/down a slope — a world-space
        // filter lagged ~0.5 m downhill and the foot landed on air). A planted
        // foot stays put in the world, so its estimate does too.
        leg.ground += rootDy * (1 - leg.plant);
        // A swinging foot crossing a step edge sees the ground jump by a whole
        // step — follow that a bit slower; a planted foot follows fast.
        const rate = planted ? 30 : raw.y > leg.ground ? 18 : 12;
        leg.ground += (raw.y - leg.ground) * (1 - Math.exp(-rate * dt));
        this.normal.set(raw.nx, raw.ny, raw.nz);
        if (planted && this.normal.y > 0.5) {
          this.tiltTarget.setFromUnitVectors(UP, this.normal);
          const angle = 2 * Math.acos(Math.min(1, Math.abs(this.tiltTarget.w)));
          qTmp.copy(this.tiltTarget);
          this.tiltTarget.identity().slerp(qTmp, Math.min(1, MAX_TILT / Math.max(angle, 1e-6)));
        }
      }
      // How much this foot is "standing": 1 on contact, 0 mid-swing (smoothed,
      // so the switch never pops).
      const plantTarget = 1 - MathUtils.smoothstep(stride, PLANTED_STRIDE, PLANTED_STRIDE * 4);
      leg.plant += (plantTarget - leg.plant) * (1 - Math.exp(-20 * dt));
      if (leg.ground === null) {
        leg.need = 0;
        leg.support = 0;
      } else {
        // standing foot: re-base onto its own ground (may pull the hips down);
        // swinging foot: keep the animation's arc, only stop it entering the ground.
        const groundRel = leg.ground + rest - (ankleY - stride);
        const swingNeed = Math.max(0, leg.ground + rest - ankleY);
        leg.support = leg.plant * groundRel;
        leg.need = MathUtils.clamp(
          MathUtils.lerp(swingNeed, groundRel, leg.plant),
          -MAX_DOWN,
          MAX_UP,
        );
      }
      leg.tilt.slerp(this.tiltTarget, 1 - Math.exp(-12 * dt));

      // Toe clearance: the IK keeps the foot's world orientation and the tilt
      // rotates it about the ankle, so the final toe height is known exactly.
      // Never let it sink below its own ground — the ankle-plane placement
      // alone let the toe dig into an uphill slope while the tilt caught up.
      if (leg.toe && this.toeRest !== null && ground.toeY !== null && leg.ground !== null) {
        const ankle = leg.foot.getWorldPosition(vA);
        qTmp.identity().slerp(leg.tilt, w);
        const toeAboveAnkle = leg.toe.getWorldPosition(vB).sub(ankle).applyQuaternion(qTmp).y;
        const toeNeed = ground.toeY + this.toeRest - toeAboveAnkle - ankleY;
        leg.need = Math.min(MAX_UP, Math.max(leg.need, toeNeed));
      }
    });

    // 2) hips drop to the standing foot that needs to go lowest — a foot in the
    // air never drags the hips (that folded the other leg on slopes)
    const targetPelvis = w * MathUtils.clamp(Math.min(legs[0].support, legs[1].support), -MAX_DOWN, MAX_HIPS_UP);
    const pelvisRate = targetPelvis < this.pelvis ? 22 : 12;
    this.pelvis += (targetPelvis - this.pelvis) * (1 - Math.exp(-pelvisRate * dt));
    if (Math.abs(this.pelvis) > 1e-4) {
      const base = hips.position.clone();
      hips.getWorldPosition(vA);
      vA.y += this.pelvis;
      hips.parent!.worldToLocal(vA);
      hips.position.copy(vA);
      this.lastHips = { base, written: hips.position.clone() };
      hips.updateWorldMatrix(false, true);
    } else {
      this.lastHips = null;
    }

    // 3) bend each leg so its ankle lands on its own ground, then tilt the sole
    const bases = legs.flatMap((leg) =>
      [leg.up, leg.knee, leg.foot].map((bone) => ({ bone, base: bone.quaternion.clone() })),
    );
    legs.forEach((leg, index) => {
      const ankleDelta = w * leg.need - this.pelvis;
      if (Math.abs(ankleDelta) > 0.004) {
        const target = leg.foot.getWorldPosition(new Vector3());
        target.y += ankleDelta;
        // The knee axis comes from the pole, not the exact leg plane, so a big
        // bend (standing across a slope) lands a few cm short — refine.
        const pole = index === 0 ? this.kneePoleL : this.kneePoleR;
        // Only when reachable: a straight leg can't get closer, and repeating
        // would push the knee past straight (hyperextension).
        const reach =
          leg.up.getWorldPosition(vA).distanceTo(leg.knee.getWorldPosition(vB)) +
          vB.distanceTo(leg.foot.getWorldPosition(vC));
        const iterations = leg.up.getWorldPosition(vA).distanceTo(target) < reach - 0.02 ? 4 : 1;
        for (let i = 0; i < iterations; i++) {
          solveTwoBone(leg, target, pole);
          if (leg.foot.getWorldPosition(vC).distanceToSquared(target) < 1e-6) break;
        }
      }
      if (w > 0.01 && leg.tilt.w < 0.99999) {
        qTmp.identity().slerp(leg.tilt, w);
        rotateBoneWorld(leg.foot, qTmp);
      }
    });
    for (const { bone, base } of bases) {
      if (!bone.quaternion.equals(base)) {
        this.lastLegBones.push({ bone, base, written: bone.quaternion.clone() });
      }
    }
  }
}
