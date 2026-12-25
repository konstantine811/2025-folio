import { Bone, MathUtils, Object3D, Quaternion, Vector3 } from "three";
import { PlatformRise } from "../physics/platform";
import { WALKABLE_NORMAL_Y } from "../physics/ray-cast";
import { rotateBoneWorld, solveTwoBone } from "./ik-utils";

/**
 * Foot IK core (no React / rapier): Unreal "Foot Placement" for Mixamo rigs.
 * Ground is queried through a callback, so the exact same solver runs in the
 * game (rapier rays) and in offline tests (analytic ground).
 */

export type GroundHit = {
  y: number; nx: number; ny: number; nz: number;
  /** the lift this ground belongs to; `y` is its height as drawn */
  platform?: Object3D | null;
};
/** Vertical ray down from (x, fromY, z), `length` long → walkable hit or null. */
export type GroundQuery = (x: number, z: number, fromY: number, length: number) => GroundHit | null;
/** Height of each joint above a flat sole, in world metres. */
export type FootRest = {
  ankle: number;
  toe: number;
  /** Distance over which to ease moving feet into contact and full extension. */
  strideSoftness?: number;
};

export type Leg = {
  up: Bone;
  knee: Bone;
  /** Optional skinning joint at the knee, parented to the thigh beside the shin. */
  bend?: Object3D;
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
  /** moves that height along with a lift */
  ride: PlatformRise;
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
const vTmp = new Vector3();
const qTmp = new Quaternion();

// Smooth maximum with matching slopes at both ends. It never goes below
// either clearance, even when the load shifts from heel to toe.
function contactHeight(a: number, b: number, width: number) {
  const overlap = width - Math.abs(a - b);
  return Math.max(a, b) + (overlap > 0 ? overlap * overlap / (4 * width) : 0);
}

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

export class FootIKSolver {
  rig: { hips: Bone; legs: [Leg, Leg] } | null = null;
  ankleRest: number | null = null;
  toeRest: number | null = null;
  private restSamples: number[] = [];
  private toeSamples: number[] = [];
  /** Optional compression of soft ground under each loaded foot, in metres. */
  readonly surfaceSink = [0,0];
  pelvis = 0;
  ikWeight = 0;
  private lastLegBones: { bone: Bone; base: Quaternion; written: Quaternion }[] = [];
  private lastHips: { base: Vector3; written: Vector3 } | null = null;
  private rootPos = new Vector3();
  private prevRootY: number | null = null;
  private forward = new Vector3();
  private kneePoleL = new Vector3();
  private kneePoleR = new Vector3();
  private ankleTarget = new Vector3();
  private normal = new Vector3();
  private tiltTarget = new Quaternion();
  private stance = 0;
  private readonly strideSoftness: number;

  constructor(rest?: FootRest) {
    this.strideSoftness = rest?.strideSoftness ?? 0;
    // A clip can finish loading in the middle of a step or jump. Known
    // rigs have fixed clearances independent of the first animation frames.
    if (rest) {
      this.ankleRest = rest.ankle;
      this.toeRest = rest.toe;
    }
  }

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
  update(root: Object3D, delta: number, enabled: boolean, query: GroundQuery, standing = false) {
    // Fade out the last step as locomotion blends to idle. A different
    // pelvis height in a standing clip is not a lifted foot.
    this.stance = enabled ? MathUtils.clamp(this.stance + (standing ? delta : -delta) / 0.15, 0, 1) : 0;
    this.placeFeet(root, delta, enabled, query);

    // The pilot's clips key the helper at half the shin rotation. External
    // clips and foot placement can change the shin independently, even on
    // the first frames while the solver is learning the standing height.
    if (this.rig) {
      for (const { knee, bend } of this.rig.legs) {
        bend?.quaternion.identity().slerp(knee.quaternion, 0.5);
      }
    }
  }

  private placeFeet(root: Object3D, delta: number, enabled: boolean, query: GroundQuery) {
    if (!this.rig) {
      const hips = findBone(root, BONES.hips);
      const l = BONES.left.map((n) => findBone(root, n));
      const r = BONES.right.map((n) => findBone(root, n));
      if (!hips || l.slice(0, 3).some((b) => !b) || r.slice(0, 3).some((b) => !b)) return;
      const leg = (b: (Bone | null)[]): Leg => ({
        up: b[0]!,
        knee: b[1]!,
        bend: b[0]!.children.find(child => child.name === b[1]!.name + "Bend"),
        foot: b[2]!,
        toe: b[3],
        need: 0,
        plant: 1,
        support: 0,
        ground: null,
        ride: new PlatformRise(),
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
    root.getWorldPosition(vA);
    // On respawn the model can reach the new dune one frame before the
    // physics rays. Discard the old support and resume on the next sample.
    if (this.prevRootY !== null && vA.distanceToSquared(this.rootPos) > Math.max(1, delta * 10) ** 2) {
      this.prevRootY = null;
      this.lastHips = null;
      this.pelvis = this.ikWeight = 0;
      this.surfaceSink.fill(0);
      for (const leg of legs) {
        leg.ground = null;
        leg.need = leg.support = 0;
        leg.plant = 1;
        leg.tilt.identity();
      }
      return;
    }
    this.rootPos.copy(vA);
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
    const softness = this.strideSoftness * (1 - this.stance);

    // 1) per foot: filtered ground height, then the ankle correction it needs
    legs.forEach((leg,index) => {
      const ankleY = leg.foot.getWorldPosition(vC).y;
      const stride = (1 - this.stance) * Math.max(0, ankleY - this.rootPos.y - rest);
      const contact = softness > 0
        ? 1 - MathUtils.smoothstep(stride, 0, 3 * PLANTED_STRIDE)
        : Number(stride < PLANTED_STRIDE);
      // Start easing earlier during the fast swing, then narrow the blend
      // to keep a loaded boot close to the floor.
      const width = softness * (1.5 - contact);
      const fromY = Math.max(ankleY + 0.3, this.rootPos.y + MAX_UP + 0.1);
      const ground = this.groundUnder(leg, fromY, fromY - (this.rootPos.y - MAX_DOWN) + 0.25, query);
      const raw = ground.ankle;

      this.tiltTarget.identity();
      if (raw) {
        const rise = leg.ride.update(raw.platform);
        if (leg.ground === null) leg.ground = raw.y;
        // A swinging foot travels with the body, so carry its ground estimate
        // along with the root (no lag running up/down a slope — a world-space
        // filter lagged ~0.5 m downhill and the foot landed on air). A planted
        // foot stays put in the world, so its estimate does too, unless it
        // stands on a lift.
        leg.ground += rootDy * (1 - leg.plant) + rise * leg.plant;
        // A swinging foot crossing a step edge sees the ground jump by a whole
        // step — follow that a bit slower; a planted foot follows fast.
        const rate = MathUtils.lerp(raw.y > leg.ground ? 18 : 12, 30, contact);
        leg.ground += (raw.y - leg.ground) * (1 - Math.exp(-rate * dt));
        this.normal.set(raw.nx, raw.ny, raw.nz);
        if (contact > 0 && this.normal.y > 0.5) {
          this.tiltTarget.setFromUnitVectors(UP, this.normal);
          const angle = 2 * Math.acos(Math.min(1, Math.abs(this.tiltTarget.w)));
          qTmp.copy(this.tiltTarget);
          this.tiltTarget.identity().slerp(qTmp, contact * Math.min(1, MAX_TILT / Math.max(angle, 1e-6)));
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
        const ankleNeed = leg.ground + rest - ankleY;
        // While striding, let the pelvis follow the terrain. A low ankle in
        // the clip should bend that knee without also kicking the hips up.
        const groundRel = softness > 0
          ? MathUtils.lerp(leg.ground - this.rootPos.y, ankleNeed, this.stance)
          : ankleNeed + stride;
        leg.support = leg.plant * groundRel;
        const need = softness > 0
          ? contactHeight(leg.support, ankleNeed, width)
          : MathUtils.lerp(Math.max(0, ankleNeed), groundRel, leg.plant);
        leg.need = MathUtils.clamp(need, -MAX_DOWN, MAX_UP);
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
        leg.need = Math.min(MAX_UP, contactHeight(leg.need, toeNeed, width));
      }
      if (enabled && raw && this.surfaceSink[index]) {
        const sink = leg.plant*this.surfaceSink[index];
        leg.need = Math.max(-MAX_DOWN,leg.need-sink);
        leg.support -= sink;
      }
    });

    // 2) hips drop to the standing foot that needs to go lowest — a foot in the
    // air never drags the hips (that folded the other leg on slopes)
    const targetPelvis = w * MathUtils.clamp(Math.min(legs[0].support, legs[1].support), -MAX_DOWN, MAX_HIPS_UP);
    // The capsule already follows the slope. Let the legs absorb alternating
    // foot heights and move the pelvis with the longer-term change in support.
    // Keep the fast response when standing, landing or stepping off a ledge.
    const rate = targetPelvis < this.pelvis ? 22 : 12;
    const smallStep = 1 - MathUtils.smoothstep(Math.abs(targetPelvis - this.pelvis), 0.075, 0.17);
    const pelvisRate = softness > 0 ? MathUtils.lerp(rate, 3, smallStep * w * (1 - this.stance)) : rate;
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
      const softReach = leg.ground === null ? 0 : softness * w;
      const ankleDelta = w * leg.need - this.pelvis;
      if (softReach > 0 || Math.abs(ankleDelta) > (this.stance === 1 ? 0.001 : 0.004)) {
        const target = leg.foot.getWorldPosition(this.ankleTarget);
        target.y += ankleDelta;
        // The knee axis comes from the pole, not the exact leg plane, so a big
        // bend (standing across a slope) lands a few cm short — refine.
        const pole = index === 0 ? this.kneePoleL : this.kneePoleR;
        const hip = leg.up.getWorldPosition(vA);
        const reach = hip.distanceTo(leg.knee.getWorldPosition(vB)) + vB.distanceTo(leg.foot.getWorldPosition(vC));
        // Near full extension a millimetre of ankle travel can move the knee
        // by centimetres. Approach the reach limit with a continuous slope.
        const distance = hip.distanceTo(target);
        const slack = reach - distance;
        if (softReach > 0 && slack < softReach && distance > 0) {
          const gap = softReach * Math.exp(slack / softReach - 1);
          target.lerp(hip, (gap - slack) / distance);
        }
        // Refine a foot being lifted clear of the floor. When extending a
        // moving leg, switching iteration counts mid-stride pops the knee.
        const refine = softReach > 0 ? ankleDelta > 0 : slack > 0.02;
        const iterations = refine ? 4 : 1;
        for (let i = 0; i < iterations; i++) {
          solveTwoBone(leg.up, leg.knee, leg.foot, target, pole);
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
