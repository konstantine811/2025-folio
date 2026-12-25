import { BufferAttribute, BufferGeometry, Object3D, SkinnedMesh, Vector3 } from "three";

/**
 * Cape cloth (no React): a Verlet particle grid whose top row is pinned in an
 * arc around the neck of a Mixamo rig and that collides with capsules on the
 * torso and legs. Sized from the rig. World axes, but positions are relative to
 * the neck: the wearer moves every frame and the cloth only in whole steps, so
 * in world space it would trail a moving body by the part of a step still due.
 */

export type CapeOptions = {
  /** particles across / down */
  cols?: number;
  rows?: number;
  /** length as a share of the hips→neck distance */
  length?: number;
  /** how much wider the hem is than the shoulders (0 = straight) */
  flare?: number;
  /** velocity kept per step (lower = heavier air) */
  damping?: number;
  /** wind sway strength */
  wind?: number;
  /** World-space azimuth in radians from +X towards +Z. Omit for local sway. */
  windHeading?: number;
  /** Depth of the folds in metres at rest. */
  pleat?: number;
};

type Capsule = { a: Vector3; b: Vector3; r: number };

const norm = (name: string) => name.replace(/^mixamorig[:_]?/i, "").replace(/[:_]/g, "");

function findBones(root: Object3D, names: string[]): Record<string, Object3D | undefined> {
  const out: Record<string, Object3D | undefined> = {};
  root.traverse((o) => {
    if (!(o as { isBone?: boolean }).isBone) return;
    const n = norm(o.name);
    if (names.includes(n) && !out[n]) out[n] = o;
  });
  return out;
}

const BONES = [
  "Hips",
  "Spine1",
  "Spine2",
  "Neck",
  "Head",
  "LeftArm",
  "RightArm",
  "LeftUpLeg",
  "RightUpLeg",
  "LeftLeg",
  "RightLeg",
  "LeftFoot",
  "RightFoot",
] as const;
type BoneName = (typeof BONES)[number];

/**
 * Body colliders: the segment ends are bones; the radius is measured once from
 * the skinned mesh (the back surface of the vertices those bones carry), so the
 * cloth rests on the actual body of any character instead of sinking into it.
 */
const CAPSULE_BONES: string[][] = [
  ["Hips", "Spine", "Spine1"],
  ["Spine2", "Neck"],
  ["LeftShoulder", "RightShoulder"],
  ["LeftUpLeg"],
  ["RightUpLeg"],
  ["LeftLeg"],
  ["RightLeg"],
];
/** radius / torso length when the mesh can't be measured */
const FALLBACK_RADII = [0.24, 0.25, 0.14, 0.15, 0.15, 0.11, 0.11];
/** cloth thickness kept off the body (share of the torso length) */
const THICKNESS = 0.035;

const GRAVITY = -9.81;
/** heavy fabric: pulled down harder than air can lift it */
const WEIGHT = 1.8;
/** velocity kept per step relative to the body: lower = settles faster */
const BODY_DAMPING = 0.975;
const STEP = 1 / 120;
const ITERATIONS = 8;
/** At low frame rates take fewer, longer steps. A fixed step would need more
 *  steps per frame exactly when frames are already slow. */
const MAX_STEPS = 3;
const MAX_H = 1 / 30;
/** Constraint passes per step once the frame needs MAX_STEPS. Slightly
 *  stretchier cloth instead of a slower frame. */
const SLOW_ITERATIONS = 5;

export class CapeSim {
  readonly cols: number;
  readonly rows: number;
  readonly geometry: BufferGeometry;
  private pos: Float32Array;
  private prev: Float32Array;
  private constraints: Int32Array;
  private rest: Float32Array;
  private bones: Partial<Record<BoneName, Object3D>> | null = null;
  private w: Record<BoneName, Vector3>;
  private capsules: Capsule[] = [];
  /** measured capsule radii as a share of the torso length (null = not yet) */
  private radii: number[] | null = null;
  private opts: Required<Omit<CapeOptions, "windHeading">> & Pick<CapeOptions, "windHeading">;
  private accumulator = 0;
  /** length of the previous step, for time-corrected Verlet velocity */
  private lastH = STEP;
  private time = 0;
  private ready = false;
  /** laid out fresh: takes up the wearer's speed as it is, without a jerk */
  private fresh = true;
  /** The neck in world space. Draw the geometry from here. */
  readonly origin = new Vector3();
  private lastOrigin = new Vector3();
  /** velocity of the body (neck), now and during the previous step */
  private speed = new Vector3();
  private lastSpeed = new Vector3();
  private t = {
    up: new Vector3(),
    right: new Vector3(),
    back: new Vector3(),
    center: new Vector3(),
    p: new Vector3(),
    d: new Vector3(),
    q: new Vector3(),
  };
  private pins: Float32Array;
  private pinsPrev: Float32Array;

  constructor(options: CapeOptions = {}) {
    // props left out arrive as undefined: `??` keeps the defaults for those
    this.opts = {
      cols: options.cols ?? 13,
      rows: options.rows ?? 16,
      length: options.length ?? 2.4,
      flare: options.flare ?? 1.1,
      damping: options.damping ?? 0.996,
      wind: options.wind ?? 0.15,
      windHeading: options.windHeading,
      pleat: options.pleat ?? 0,
    };
    const { cols, rows } = this.opts;
    this.cols = cols;
    this.rows = rows;
    const n = cols * rows;
    this.pos = new Float32Array(n * 3);
    this.prev = new Float32Array(n * 3);
    this.pins = new Float32Array(cols * 3);
    this.pinsPrev = new Float32Array(cols * 3);
    this.w = Object.fromEntries(BONES.map((b) => [b, new Vector3()])) as Record<BoneName, Vector3>;

    // structural (across, down), shear and bend (down, 2 apart) links
    const links: number[] = [];
    const id = (c: number, r: number) => r * cols + c;
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        if (c + 1 < cols) links.push(id(c, r), id(c + 1, r));
        if (r + 1 < rows) links.push(id(c, r), id(c, r + 1));
        if (c + 1 < cols && r + 1 < rows) links.push(id(c, r), id(c + 1, r + 1), id(c + 1, r), id(c, r + 1));
        if (r + 2 < rows) links.push(id(c, r), id(c, r + 2));
        if (c + 2 < cols) links.push(id(c, r), id(c + 2, r));
      }
    this.constraints = new Int32Array(links);
    this.rest = new Float32Array(links.length / 2);

    const index: number[] = [];
    for (let r = 0; r + 1 < rows; r++)
      for (let c = 0; c + 1 < cols; c++) {
        const a = id(c, r), b = id(c + 1, r), d = id(c, r + 1), e = id(c + 1, r + 1);
        index.push(a, d, b, b, d, e);
      }
    const uv = new Float32Array(n * 2);
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        uv[id(c, r) * 2] = c / (cols - 1);
        uv[id(c, r) * 2 + 1] = 1 - r / (rows - 1);
      }
    this.geometry = new BufferGeometry();
    this.geometry.setAttribute("position", new BufferAttribute(this.pos, 3));
    this.geometry.setAttribute("uv", new BufferAttribute(uv, 2));
    this.geometry.setIndex(index);
  }

  /** Read the rig's bones (from the neck) and rebuild the body frame + colliders. */
  private readRig(root: Object3D): boolean {
    if (!this.bones) {
      const found = findBones(root, [...BONES]);
      if (!found.Hips || !found.Neck || !found.LeftArm || !found.RightArm) return false;
      this.bones = found as Partial<Record<BoneName, Object3D>>;
    }
    root.updateWorldMatrix(true, true);
    this.bones.Neck!.getWorldPosition(this.origin);
    for (const name of BONES) this.bones[name]?.getWorldPosition(this.w[name]).sub(this.origin);
    const w = this.w;
    if (!this.bones.Spine2) w.Spine2.lerpVectors(w.Hips, w.Neck, 0.7);
    if (!this.bones.Spine1) w.Spine1.lerpVectors(w.Hips, w.Neck, 0.4);

    const { up, right, back } = this.t;
    up.subVectors(w.Neck, w.Hips).normalize();
    right.subVectors(w.RightArm, w.LeftArm);
    right.addScaledVector(up, -right.dot(up)).normalize();
    back.crossVectors(right, up).normalize();

    const torso = w.Hips.distanceTo(w.Neck);
    this.torsoLength = torso;
    const shoulders = w.LeftArm.distanceTo(w.RightArm);
    const caps = this.capsules;
    const cap = (i: number, a: Vector3, b: Vector3, r: number) => {
      caps[i] ??= { a: new Vector3(), b: new Vector3(), r };
      caps[i].a.copy(a);
      caps[i].b.copy(b);
      caps[i].r = r;
    };
    const radius = (i: number) => (this.radii?.[i] ?? FALLBACK_RADII[i]) * torso;
    cap(0, this.t.p.copy(w.Hips).addScaledVector(up, torso * 0.1), this.t.q.copy(w.Spine2), radius(0));
    cap(1, w.Spine2, this.t.p.copy(w.Neck), radius(1));
    cap(2, w.LeftArm, w.RightArm, radius(2));
    // legs fall back to the hips/knees when a bone is missing: zero-length is fine
    cap(3, w.LeftUpLeg, this.bones.LeftLeg ? w.LeftLeg : w.LeftUpLeg, radius(3));
    cap(4, w.RightUpLeg, this.bones.RightLeg ? w.RightLeg : w.RightUpLeg, radius(4));
    cap(5, w.LeftLeg, this.bones.LeftFoot ? w.LeftFoot : w.LeftLeg, radius(5));
    cap(6, w.RightLeg, this.bones.RightFoot ? w.RightFoot : w.RightLeg, radius(6));
    if (!this.radii) this.radii = this.measureRadii(root, torso);

    // pins: shoulder → back of the neck → shoulder (a quadratic curve over the
    // trapezius), taken from the bones so it sits on the body, not in the air
    const { cols } = this;
    const el = this.t.d.copy(w.LeftArm).addScaledVector(up, torso * 0.1).addScaledVector(back, torso * 0.06 + this.opts.pleat);
    el.addScaledVector(right, shoulders * 0.08); // a bit in from the arm joint
    const er = this.t.q.copy(w.RightArm).addScaledVector(up, torso * 0.1).addScaledVector(back, torso * 0.06 + this.opts.pleat);
    er.addScaledVector(right, -shoulders * 0.08);
    // control point: above and behind the neck base, so the middle hugs the neck
    const ctrl = this.t.center
      .copy(w.Neck)
      .addScaledVector(up, torso * 0.22)
      .addScaledVector(back, torso * 0.16 + this.opts.pleat * 2);
    for (let c = 0; c < cols; c++) {
      const t = c / (cols - 1);
      const a = (1 - t) * (1 - t), b = 2 * t * (1 - t), d = t * t;
      this.pins[c * 3] = el.x * a + ctrl.x * b + er.x * d;
      this.pins[c * 3 + 1] = el.y * a + ctrl.y * b + er.y * d;
      this.pins[c * 3 + 2] = el.z * a + ctrl.z * b + er.z * d;
    }
    return true;
  }

  /**
   * Per capsule: how far the back surface of its bones' vertices reaches from
   * the segment (95th percentile, so stray vertices don't inflate it).
   */
  private measureRadii(root: Object3D, torso: number): number[] {
    const samples: number[][] = CAPSULE_BONES.map(() => []);
    const v = new Vector3();
    const ab = new Vector3();
    const back = this.t.back;
    root.traverse((o) => {
      const mesh = o as SkinnedMesh;
      if (!mesh.isSkinnedMesh || !mesh.geometry.attributes.skinIndex) return;
      // "attached" meshes refresh this only on render; the body may have moved since
      if (mesh.bindMode === "attached") mesh.bindMatrixInverse.copy(mesh.matrixWorld).invert();
      const owner = mesh.skeleton.bones.map((bone) => {
        const n = norm(bone.name);
        return CAPSULE_BONES.findIndex((names) => names.includes(n));
      });
      const { skinIndex, skinWeight, position } = mesh.geometry.attributes;
      const stride = Math.max(1, Math.floor(position.count / 20000));
      for (let i = 0; i < position.count; i += stride) {
        // the bone with the largest weight decides which capsule the vertex is
        let best = 0;
        for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best)) best = k;
        const c = owner[skinIndex.getComponent(i, best)];
        if (c === undefined || c < 0) continue;
        mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).sub(this.origin);
        const { a, b } = this.capsules[c];
        ab.subVectors(b, a);
        const len2 = ab.lengthSq();
        const h = len2 > 0 ? Math.min(1, Math.max(0, v.clone().sub(a).dot(ab) / len2)) : 0;
        v.sub(ab.multiplyScalar(h).add(a));
        if (v.dot(back) > 0) samples[c].push(v.length());
      }
    });
    return samples.map((list, i) => {
      if (list.length < 8) return FALLBACK_RADII[i];
      list.sort((x, y) => x - y);
      return list[Math.floor(list.length * 0.95)] / torso;
    });
  }

  private get thickness() {
    return this.torsoLength * THICKNESS;
  }
  private torsoLength = 0.5;

  /** Lay the cloth straight down from the pins and compute rest lengths. */
  private reset() {
    const { cols, rows, pos, prev } = this;
    this.lastH = STEP;
    const { up, right, back } = this.t;
    const torso = this.w.Hips.distanceTo(this.w.Neck);
    const length = torso * this.opts.length;
    const dy = length / (rows - 1);
    for (let r = 0; r < rows; r++) {
      const v = r / (rows - 1);
      for (let c = 0; c < cols; c++) {
        const s = (c / (cols - 1)) * 2 - 1;
        const i = (r * cols + c) * 3;
        const spread = this.opts.flare * v * s * torso * .45;
        const fold = this.opts.pleat * Math.sin(12 * s + v) * Math.min(1, v * 7) * (1 - .42 * v);
        const drape = (v * .15 + Math.min(v * 4, 1) * .2) * torso + fold;
        pos[i] = this.pins[c * 3] - up.x * dy * r + right.x * spread + back.x * drape;
        pos[i + 1] = this.pins[c * 3 + 1] - up.y * dy * r + right.y * spread + back.y * drape;
        pos[i + 2] = this.pins[c * 3 + 2] - up.z * dy * r + right.z * spread + back.z * drape;
      }
    }
    prev.set(pos);
    this.pinsPrev.set(this.pins);
    const k = this.constraints;
    for (let j = 0; j < this.rest.length; j++) {
      const a = k[j * 2] * 3, b = k[j * 2 + 1] * 3;
      this.rest[j] = Math.hypot(pos[a] - pos[b], pos[a + 1] - pos[b + 1], pos[a + 2] - pos[b + 2]);
    }
    this.accumulator = 0;
    this.ready = this.fresh = true;
  }

  /**
   * Push a particle out of the body capsules — always toward the back: a cape
   * never belongs in front, so a particle that slipped past a bone's axis is
   * sent back behind it instead of out through the chest.
   */
  private collide(i: number) {
    const { pos } = this;
    const back = this.t.back;
    const p = this.t.p.set(pos[i], pos[i + 1], pos[i + 2]);
    for (const { a, b, r } of this.capsules) {
      const ab = this.t.d.subVectors(b, a);
      const len2 = ab.lengthSq();
      const h = len2 > 0 ? Math.min(1, Math.max(0, this.t.q.subVectors(p, a).dot(ab) / len2)) : 0;
      const closest = this.t.q.copy(a).addScaledVector(ab, h);
      const off = p.sub(closest);
      const pad = r + this.thickness;
      const along = off.dot(back);
      if (off.lengthSq() >= pad * pad && along >= 0) {
        p.set(pos[i], pos[i + 1], pos[i + 2]);
        continue;
      }
      // in front of the axis and within the body's side extent → mirror behind it
      if (along < 0) {
        const side = off.length() - Math.abs(along);
        if (side < pad) off.addScaledVector(back, -2 * along);
        else {
          p.set(pos[i], pos[i + 1], pos[i + 2]);
          continue;
        }
      }
      const dist = off.length();
      if (dist < 1e-6) off.copy(back).multiplyScalar(pad);
      else if (dist < pad) off.multiplyScalar(pad / dist);
      off.add(closest);
      pos[i] = off.x;
      pos[i + 1] = off.y;
      pos[i + 2] = off.z;
      p.set(pos[i], pos[i + 1], pos[i + 2]);
    }
  }

  private step(alpha: number, h: number, iterations: number) {
    const { cols, pos, prev } = this;
    const n = pos.length / 3;
    const g = GRAVITY * WEIGHT * h * h;
    // Damping factors are tuned per 1/120 s step.
    const scale = h / STEP;
    const damping = this.opts.damping ** scale;
    const settle = BODY_DAMPING ** scale;
    const ratio = h / this.lastH;
    this.lastH = h;
    const gust = (Math.sin(this.time * 1.7) * 0.5 + Math.sin(this.time * 3.1 + 1.3) * 0.3 + 0.6) * this.opts.wind;
    const { back, right } = this.t;
    const heading = this.opts.windHeading;
    let wx = back.x * gust, wz = back.z * gust, lift = 0;
    if (heading !== undefined) {
      // Resolve the prevailing wind in the wearer's frame. The torso
      // shelters the upper cloth when the wind blows towards the chest.
      const x = Math.cos(heading), z = Math.sin(heading);
      const speed = .42 * this.opts.wind + .76 * gust;
      const across = (x * right.x + z * right.z) * speed;
      const aft = Math.max(-.14, x * back.x + z * back.z) * speed + .28 * this.opts.wind;
      wx = right.x * across + back.x * aft;
      wz = right.z * across + back.z * aft;
      lift = Math.min(6, .18 * speed + .78 * Math.hypot(this.speed.x, this.speed.z));
    }
    wx *= h * h;
    wz *= h * h;
    // how far the body moves in this step, now and at its previous speed
    const body = this.speed.toArray().map((v) => v * h);
    const before = this.lastSpeed.toArray().map((v) => v * h);
    this.lastSpeed.copy(this.speed);
    for (let k = cols; k < n; k++) {
      const i = k * 3;
      const drop = Math.floor(k / cols) / (this.rows - 1);
      const flutter = heading === undefined ? .7 + .3 * Math.sin(this.time * 2.5 + k * .3)
        : drop * (.92 + .33 * Math.sin(this.time * 5.4 - 8 * drop + (k % cols) * .21));
      const gravity = g + lift * flutter * h * h;
      const ripple = heading === undefined ? 0 : h * h * this.opts.wind * drop *
        (.62 * Math.sin(this.time * 5.8 - 6.3 * drop + (k % cols) * .19) + .34 * Math.sin(this.time * 3.9 - 3 * drop));
      for (let a = 0; a < 3; a++) {
        const x = pos[i + a];
        // swinging relative to the body dies out fast (heavy cloth settles);
        // moving along with the body only meets the light air drag
        const b = body[a];
        const v = (b + ((x - prev[i + a]) * ratio + before[a] - b) * settle) * damping;
        prev[i + a] = x;
        pos[i + a] = x + v - b + (a === 1 ? gravity : a === 0 ? wx * flutter + back.x * ripple : wz * flutter + back.z * ripple);
      }
    }
    // pins follow the bones, interpolated across the substeps
    for (let c = 0; c < cols; c++)
      for (let a = 0; a < 3; a++) {
        const v = this.pinsPrev[c * 3 + a] + (this.pins[c * 3 + a] - this.pinsPrev[c * 3 + a]) * alpha;
        prev[c * 3 + a] = pos[c * 3 + a];
        pos[c * 3 + a] = v;
      }

    const k = this.constraints;
    for (let it = 0; it < iterations; it++) {
      for (let j = 0; j < this.rest.length; j++) {
        const ia = k[j * 2], ib = k[j * 2 + 1];
        const a = ia * 3, b = ib * 3;
        const dx = pos[b] - pos[a], dy = pos[b + 1] - pos[a + 1], dz = pos[b + 2] - pos[a + 2];
        const d = Math.hypot(dx, dy, dz);
        if (d < 1e-9) continue;
        const pinA = ia < cols, pinB = ib < cols;
        if (pinA && pinB) continue;
        const diff = (d - this.rest[j]) / d;
        const wa = pinA ? 0 : pinB ? 1 : 0.5;
        const wb = pinB ? 0 : pinA ? 1 : 0.5;
        pos[a] += dx * diff * wa;
        pos[a + 1] += dy * diff * wa;
        pos[a + 2] += dz * diff * wa;
        pos[b] -= dx * diff * wb;
        pos[b + 1] -= dy * diff * wb;
        pos[b + 2] -= dz * diff * wb;
      }
      if (it % 2 === 1 || it === iterations - 1) for (let p = cols; p < n; p++) this.collide(p * 3);
    }
  }

  /** Advance the cloth to the rig's current pose. Call after animation + IK. */
  update(root: Object3D, delta: number) {
    this.pinsPrev.set(this.pins);
    this.lastOrigin.copy(this.origin);
    if (!this.readRig(root)) return;
    // first frame or teleport (respawn, Play start): lay it out fresh
    if (!this.ready || this.origin.distanceTo(this.lastOrigin) > 2) this.reset();
    else if (delta > 0) {
      // The true speed, also when the frame was longer than the cloth simulates.
      this.speed.subVectors(this.origin, this.lastOrigin).divideScalar(delta);
      if (this.fresh) this.lastSpeed.copy(this.speed);
      this.fresh = false;
      this.accumulator = Math.min(this.accumulator + Math.min(delta, 0.1), MAX_STEPS * MAX_H);
      let steps = Math.floor(this.accumulator / STEP), h = STEP;
      if (steps > MAX_STEPS) {
        steps = MAX_STEPS;
        h = Math.min(MAX_H, this.accumulator / MAX_STEPS);
      }
      for (let s = 0; s < steps; s++) {
        this.time += h;
        this.step((s + 1) / steps, h, steps < MAX_STEPS ? ITERATIONS : SLOW_ITERATIONS);
      }
      this.accumulator = Math.max(0, this.accumulator - steps * h);
      // Between two steps the shoulders still move: keep the top row on them.
      if (!steps) this.pos.set(this.pins);
    }

    const attr = this.geometry.getAttribute("position") as BufferAttribute;
    attr.needsUpdate = true;
    this.geometry.computeVertexNormals();
    this.geometry.computeBoundingSphere();
  }

  dispose() {
    this.geometry.dispose();
  }
}
