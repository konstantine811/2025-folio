import { BufferAttribute, MathUtils, Matrix3, Vector3, type Bone, type Object3D, type SkinnedMesh } from "three";
import { fieldGust } from "../../arah/field-wind";

const { clamp, smoothstep } = MathUtils;

// Distances in metres. The spring restores the authored folds. The lighter
// edges trail the bone more, while the reinforced trousers keep their volume.
const hem =    { reach: .132, spring: 181, inertia: .48, drag: .87 };
const sleeve = { reach: .088, spring: 186, inertia: .37, drag: .84 };
const hood =   { reach: .022, spring: 640, inertia: .18, drag: .56 };
const thigh =  { reach: .024, spring: 690, inertia: .14, drag: .44 };

// The lower strap bears on the lapel. Ease the cloth under it into the
// Sling's bone weights so the pelvis cannot pull the flap through the bag.
// Build once, then swap the two byte arrays only when the sling changes.
export function strappedLapel(mesh: SkinnedMesh) {
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
  const indices = skinIndex.clone(), weights = skinWeight.clone();
  const joint = (name: string) => mesh.skeleton.bones.findIndex(b => b.name === "mixamorig" + name);
  const strap = [[joint("Spine2"), .79], [joint("Spine"), .18], [joint("Hips"), .03]];
  const mix = new Map<number, number>();
  for (let i = 0; i < position.count; ++i) {
    const x = Math.abs(position.getX(i)), y = position.getY(i), z = position.getZ(i);
    const f = smoothstep(y, .96, 1.12) * (1 - smoothstep(y, 1.265, 1.41)) *
      smoothstep(z, .045, .13) * (1 - smoothstep(x, .115, .22));
    if (!f) continue;
    mix.clear();
    for (let k = 0; k < 4; ++k) {
      const w = skinWeight.getComponent(i, k);
      if (w) mix.set(skinIndex.getComponent(i, k), w * (1 - f));
    }
    for (const [id, w] of strap) mix.set(id, (mix.get(id) ?? 0) + w * f);
    const top = Array.from(mix).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((s, entry) => s + entry[1], 0);
    // Cumulative rounding keeps the packed weights at exactly 255.
    let total = 0, used = 0;
    for (let k = 0; k < 4; ++k) {
      total += top[k]?.[1] ?? 0;
      const end = Math.round(255 * total / sum);
      indices.setComponent(i, k, top[k]?.[0] ?? 0);
      weights.setComponent(i, k, (end - used) / 255);
      used = end;
    }
  }
  return { skinIndex: indices, skinWeight: weights };
}

// Most points are already inside their travel limits.
function limit(v: Vector3, max: number) {
  const d2 = v.lengthSq();
  if (d2 > max * max) v.multiplyScalar(max / Math.sqrt(d2));
}

class Capsule {
  readonly base = new Vector3();
  readonly axis = new Vector3();
  inverse = 0;
  constructor(readonly start: Bone, readonly end: Bone, readonly radius: number) {}

  sample() {
    this.base.setFromMatrixPosition(this.start.matrixWorld);
    this.axis.setFromMatrixPosition(this.end.matrixWorld).sub(this.base);
    this.inverse = 1 / Math.max(1e-8, this.axis.lengthSq());
  }
}

// Loose fabric slides back towards the elbow when a hand turns up.
// Move the rest shape before solving contacts, so the lining and the
// outer edge gather together and the fingers can leave through the opening.
class Cuff {
  readonly axis = new Vector3();
  gather = 0;
  sideways = 0;
  constructor(readonly arm: Capsule, readonly palm: Capsule) {}

  sample(scale: number) {
    this.axis.copy(this.arm.axis).normalize();
    const straight = this.axis.dot(this.palm.axis) * Math.sqrt(this.palm.inverse);
    this.gather = scale * (.029 * smoothstep(this.axis.y, -.68, .22)
      + .019 * (1 - smoothstep(straight, .62, .93)));
    this.sideways = 1 - this.axis.y * this.axis.y;
  }
}

class Point {
  vertex = 0;
  score = Infinity;
  readonly target = new Vector3();
  readonly travel = new Vector3();
  readonly force = new Vector3();
  readonly offset = new Vector3();
  readonly velocity = new Vector3();
  readonly before = new Vector3();
  readonly shift = new Vector3();
  readonly turn = new Vector3();
  readonly planes: Vector3[];
  readonly depths: number[] = [];
  count = 0;

  constructor(readonly fabric: typeof hem, readonly free: number, readonly contacts: Capsule[],
    readonly opposite: number, readonly phase: number, readonly cuff?: Cuff) {
    this.planes = contacts.map(() => new Vector3());
  }
}

type Link = { a: Point; b: Point; direction: Vector3; length: number; compress: number; stretch: number };

/** A sparse wrap around each loose part of the garment. Each control follows a
 * real skinned vertex, so a pose change also changes the unstressed shape.
 * UV-split corners at the same bind position get identical interpolation. */
function tailor(mesh: SkinnedMesh) {
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
  const indices = new BufferAttribute(new Uint8Array(position.count * 4), 4);
  const weights = new BufferAttribute(new Uint8Array(position.count * 4), 4, true);
  const points: Point[] = [], links: Link[] = [], capsules: Capsule[] = [];
  const bone = (name: string) => mesh.skeleton.getBoneByName("mixamorig" + name)!;
  function body(start: string, end: string, radius: number) {
    const shape = new Capsule(bone(start), bone(end), radius);
    capsules.push(shape);
    return shape;
  }
  const coat = mesh.name === "Haori";
  const sides = ["Left", "Right"];
  const elbows = coat ? sides.flatMap(side => {
    const key = mesh.morphTargetDictionary?.["Flex" + side];
    return key === undefined ? [] : [{
      top: bone(side + "Arm"), elbow: bone(side + "ForeArm"), wrist: bone(side + "Hand"), key,
    }];
  }) : [];
  const legs = sides.map(side => body(side + "UpLeg", side + "Leg", coat ? .16 : .098));
  const torso = coat ? body("Hips", "Spine2", .176) : null;

  // Rings have a sewn edge at row zero. The hood and pants are sewn at both ends.
  function wrap(count: number, rows: number[], fabric: typeof hem, contacts: Capsule[], cuff?: Cuff) {
    const start = points.length;
    const loose = fabric === sleeve || fabric === hem;
    const link = (a: Point, b: Point, vertical: boolean) => {
      // The open edge can gather across the grain as the arm swings.
      if (a.free || b.free) links.push({ a, b, direction: new Vector3(), length: 0,
        compress: loose ? (vertical ? .83 : .78) : .9, stretch: loose && vertical ? 1.075 : 1.04 });
    };
    for (const free of rows) {
      const row = points.length;
      for (let i = 0; i < count; i++) {
        const opposite = row + (i + count / 2) % count;
        const phase = 2 * Math.PI * i / count * (fabric === hem ? 4 : 2) - free * 2.7 + start * .1;
        points.push(new Point(fabric, free, contacts, opposite, phase, cuff));
      }
    }
    for (let i = start; i < points.length; ++i) {
      // The last row follows the longer lining. Its two corners are free
      // to part as a knee comes up, with no spring across the front slit.
      if (fabric !== hem || i !== points.length - 1) {
        link(points[i], points[(i - start + 1) % count ? i + 1 : i + 1 - count], false);
      }
      if (i >= start + count) link(points[i], points[i - count], true);
    }
    function corner(i: number, k: number, id: number, weight: number, mobility: number, penalty: number) {
      indices.setComponent(i, k, id);
      weights.setComponent(i, k, weight * mobility);
      // Sampling a sewn seam still needs the nearest vertex on that seam.
      const p = points[id];
      if (1 - weight + penalty < p.score) {
        p.vertex = i;
        p.score = 1 - weight + penalty;
      }
    }
    return (i: number, angle: number, height: number, mobility = 1) => {
      const u = (angle / (2 * Math.PI) + 1) * count - (fabric === hem ? .5 : 0), col = Math.floor(u);
      const v = clamp(height, 0, 1) * (rows.length - 1), row = Math.min(Math.floor(v), rows.length - 2);
      const x = u - col, y = v - row;
      const a = start + row * count + col % count, b = start + row * count + (col + 1) % count;
      // Many vertices share the clamped weight. Sample the actual seam.
      const penalty = Math.abs(height - clamp(height, 0, 1));
      corner(i, 0, a, (1 - x) * (1 - y), mobility, penalty);
      corner(i, 1, b, x * (1 - y), mobility, penalty);
      corner(i, 2, a + count, (1 - x) * y, mobility, penalty);
      corner(i, 3, b + count, x * y, mobility, penalty);
    };
  }

  const cuffs: Cuff[] = [];
  const sleeves = coat ? sides.map(side => {
    const arm = body(side + "ForeArm", side + "Hand", .058);
    const id = mesh.skeleton.bones.indexOf(arm.start);
    const bind = (joint: Bone) => new Vector3().setFromMatrixPosition(
      mesh.skeleton.boneInverses[mesh.skeleton.bones.indexOf(joint)].clone().invert());
    const elbow = bind(arm.start), along = bind(arm.end).sub(elbow).normalize();
    const across = new Vector3(-along.y, along.x, 0).normalize(), front = new Vector3().crossVectors(along, across);
    const hand = body(side + "Hand", side + "HandMiddle1", .057);
    const cuff = new Cuff(arm, hand);
    cuffs.push(cuff);
    const map = wrap(10, [0, .24, .62, 1], sleeve, [arm, hand, torso!, ...legs], cuff);
    const p = new Vector3();
    return (i: number) => {
      for (let k = 0; k < 4; k++) {
        if (skinIndex.getComponent(i, k) !== id) continue;
        p.fromBufferAttribute(position, i).sub(elbow);
        // The outer edge of the bell is longer than the palm side.
        // Sample the bias cut all the way around the wrist.
        const sign = Math.sign(along.x);
        const angle = Math.atan2(p.dot(across) - sign * .011, p.dot(front) - .006);
        const length = .247 + sign * .023 * Math.sin(angle) - .014 * Math.cos(angle);
        map(i, angle, p.dot(along) / length,
          smoothstep(skinWeight.getComponent(i, k), .15, .84));
        return true;
      }
      return false;
    };
  }) : [];
  const skirt = coat ? wrap(20, [0, .28, .57, .83, 1], hem, legs) : null;
  const rim = coat ? wrap(8, [0, 1, .78, 0], hood, [body("Neck", "HeadTop_End", .103)]) : null;
  const pants = coat ? [] : legs.map(leg => wrap(8, [0, .92, 1, 0], thigh, [leg]));

  for (let i = 0; i < position.count; ++i) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i), side = x > 0 ? 0 : 1;
    if (!coat) {
      if (y >= .595 && y <= 1.035) pants[side](i, Math.atan2(x - Math.sign(x) * .119, z + .011) + Math.PI / 8,
        (y - .602) / .42, smoothstep(Math.abs(x), .004, .066));
    } else if (y >= 1.57) {
      // Place the two front columns on either side of the visor opening.
      rim!(i, Math.atan2(x, z + .012) + Math.PI / 8, (y - 1.59) / .32);
    } else if (!sleeves[side](i) && y < 1.139) {
      // Rows 0–3 cover the belted coat. Spread row 4 from one inner
      // corner of the ivory lining around the back to the other corner.
      const angle = Math.atan2(x, z), arc = Math.abs(angle);
      const edge = .704 + .101 * smoothstep(-z, .043, .218);
      const drop = (.865 - y) / (.865 - edge);
      const corner = Math.PI / 20;
      const opened = corner + (Math.PI - corner) * Math.max(0, arc - .348) / (Math.PI - .348);
      const part = smoothstep(drop, 0, .9);
      skirt!(i, Math.sign(angle) * (arc + (opened - arc) * part),
        .75 * (1.126 - Math.max(y, .865)) / .261 + .25 * Math.max(0, drop));
    }
  }
  return { points, moving: points.filter(p => p.free), links, capsules, indices, weights, elbows, cuffs };
}

class Fabric {
  readonly cage;
  private readonly local = new Matrix3();
  private readonly delta = new Vector3();
  private readonly upper = new Vector3();
  private readonly lower = new Vector3();
  private active = false;

  constructor(readonly mesh: SkinnedMesh) {
    this.cage = tailor(mesh);
  }

  hide() {
    this.active = false;
  }

  // The contacts are tangent planes at the current skin samples. They also
  // stop a swinging sleeve from changing sides through the forearm in one step.
  private contacts(p: Point, scale: number) {
    p.count = 0;
    for (const shape of p.contacts) {
      const n = p.planes[p.count].subVectors(p.target, shape.base);
      n.addScaledVector(shape.axis, -clamp(n.dot(shape.axis) * shape.inverse, 0, 1));
      const r = shape.radius * scale, d = n.length();
      if (d < .0001 || d >= r + p.fabric.reach) continue;
      n.multiplyScalar(1 / d);
      // A high knee already penetrates the skinned lapel before inertia.
      // Let the leg carry the flap upwards, up to its available slack.
      const slack = p.fabric === hem ? .125 : shape === p.cuff?.palm ? .05 : .012;
      p.depths[p.count++] = Math.min(r - d, p.free * slack);
    }
  }

  // When the cuff is sandwiched between a thigh and the forearm, correcting
  // the second contact can undo the first. Revisit only those conflicts.
  private project(p: Point, floor: number) {
    const bottom = Math.min(.006, floor - p.target.y);
    const reach = p.fabric.reach * p.free;
    for (let pass = 0; pass < 4; ++pass) {
      let retry = false;
      for (let i = 0; i < p.count; i++) {
        const normal = p.planes[i], depth = p.depths[i], push = depth - p.offset.dot(normal);
        if (push <= 0) continue;
        p.offset.addScaledVector(normal, push);
        if (depth > 0 && p.offset.lengthSq() > reach * reach) {
          // At full extension only the tangential part can slide. Scaling
          // the whole offset back would pull the cloth inside the thigh.
          p.offset.addScaledVector(normal, -depth);
          limit(p.offset, Math.sqrt(reach * reach - depth * depth));
          p.offset.addScaledVector(normal, depth);
        }
        if (i > 0 && push > .0001) retry = true;
      }
      if (p.offset.y < bottom) {
        p.offset.y = bottom;
        retry = p.count > 0;
      }
      if (p.cuff) {
        // Inertia on a fast draw must not throw the lip back over the grip.
        const slide = p.offset.dot(p.cuff.axis);
        const forward = Math.max(0, .037 - p.cuff.gather) * p.free;
        p.offset.addScaledVector(p.cuff.axis, clamp(slide, -.031 * p.free, forward) - slide);
      }
      limit(p.offset, reach);
      if (!retry) break;
    }
  }

  step(dt: number, wind: Vector3, floor: number, reset: boolean, time: number) {
    const { points, moving, capsules, links } = this.cage;
    const { mesh, delta } = this;
    if (!mesh.visible) return this.hide();
    mesh.updateMatrixWorld(true);
    this.local.setFromMatrix4(mesh.matrixWorld).invert();
    const scale = mesh.matrixWorld.getMaxScaleOnAxis();
    reset ||= !this.active;
    this.active = true;
    // Shorten the inside of the sleeve as the elbow closes. The fold and
    // its normals are authored in bind space, before skinning and inertia.
    for (const { top, elbow, wrist, key } of this.cage.elbows) {
      delta.setFromMatrixPosition(elbow.matrixWorld);
      this.upper.setFromMatrixPosition(top.matrixWorld).sub(delta).normalize();
      this.lower.setFromMatrixPosition(wrist.matrixWorld).sub(delta).normalize();
      const bend = smoothstep(this.upper.dot(this.lower), -.98, .24);
      const flex = mesh.morphTargetInfluences!;
      flex[key] = reset ? bend : MathUtils.damp(flex[key], bend, 20, dt);
    }
    for (const shape of capsules) shape.sample();
    for (const cuff of this.cage.cuffs) cuff.sample(scale);

    const filter = 1 - Math.exp(-26 * dt);
    for (const p of points) {
      delta.copy(p.target);
      mesh.getVertexPosition(p.vertex, p.target).applyMatrix4(mesh.matrixWorld);
      if (p.cuff) p.target.addScaledVector(p.cuff.axis, -p.cuff.gather * p.free);
      p.turn.setScalar(0);
      if (reset) {
        p.travel.setScalar(0);
        p.velocity.setScalar(0);
        p.offset.setScalar(0);
        p.shift.setScalar(0);
        if (p.cuff) p.shift.addScaledVector(p.cuff.axis, -p.cuff.gather * p.free).applyMatrix3(this.local);
      }
      if (!p.free || reset) continue;
      this.contacts(p, scale);
      // Work in displacements relative to the animation. A change of velocity
      // imparts an impulse, steady motion only produces relative airflow.
      delta.subVectors(p.target, delta).divideScalar(dt);
      limit(delta, 10);
      delta.sub(p.travel).multiplyScalar(filter);
      p.travel.add(delta);
      p.velocity.addScaledVector(delta, -p.fabric.inertia * p.free);
    }
    if (reset) return;

    // Resolve airflow on the posed sleeve or hem. The windward side takes
    // pressure, while the lee edge ripples in its wake. No flow, no ripple.
    for (const p of moving) {
      const air = p.force.subVectors(wind, p.travel), speed = air.length();
      if (p.fabric === sleeve || p.fabric === hem) {
        const radial = delta.subVectors(p.target, points[p.opposite].target).normalize();
        const pressure = air.dot(radial);
        const wake = Math.min(speed, 6) * (1 + .65 * p.free) * smoothstep(pressure, -2, 1);
        const ripple = Math.sin(p.phase + time * 12) + .46 * Math.sin(p.phase * .74 - time * 17);
        // Air can leave through the open cuff. Too much tangential drag
        // pins the whole ring against its travel limit on a steady run.
        const drag = p.fabric === sleeve ? 1.55 + .22 * speed : 2.6 + .36 * speed;
        air.multiplyScalar(drag).addScaledVector(radial, pressure * Math.abs(pressure) * .76 + wake * ripple);
      } else air.multiplyScalar(3.4 + .55 * speed);
      air.multiplyScalar(p.fabric.drag * p.free);
      air.y -= 9.81 * p.free;
      if (p.cuff) {
        // Across a raised forearm the cloth rests on the top of the
        // wrist. The sides fold in and the underside hangs below it.
        const { arm, sideways } = p.cuff;
        const radial = delta.subVectors(p.target, arm.base);
        radial.addScaledVector(arm.axis, -radial.dot(arm.axis) * arm.inverse).normalize();
        const sides = Math.max(0, sideways - radial.y * radial.y);
        air.addScaledVector(radial, -7.4 * sides * p.free);
        air.y -= 4.7 * sideways * p.free;
      }
    }

    // Measure stretch against the posed garment, including the change of
    // circumference when an elbow bends. Thin pleats may compress a little.
    for (const link of links) {
      link.length = Math.max(.001, link.direction.subVectors(link.b.target, link.a.target).length());
    }
    const steps = Math.min(6, Math.ceil(dt * 100)), h = dt / steps;
    const damping = Math.exp(-14 * h), looseDamping = Math.exp(-10.8 * h);
    for (let step = 0; step < steps; ++step) {
      for (const p of moving) {
        p.before.copy(p.offset);
        p.velocity.addScaledVector(p.force, h).addScaledVector(p.offset, -h * p.fabric.spring)
          .multiplyScalar(p.fabric === hem || p.fabric === sleeve ? looseDamping : damping);
        p.offset.addScaledVector(p.velocity, h);
      }
      // Alternating directions keep the two sides of the hem equally stiff.
      for (let pass = 0; pass < 2; ++pass) {
        for (let k = 0; k < links.length; ++k) {
          const { a, b, direction, length, compress, stretch } = links[pass ? links.length - 1 - k : k];
          delta.subVectors(b.offset, a.offset).add(direction);
          const d = Math.max(.0001, delta.length());
          const excess = d - clamp(d, compress * length, stretch * length);
          if (!excess) continue;
          delta.multiplyScalar(.78 * excess / (d * (a.free + b.free)));
          a.offset.addScaledVector(delta, a.free);
          b.offset.addScaledVector(delta, -b.free);
        }
        for (const p of moving) this.project(p, floor);
      }
      for (const p of moving) {
        limit(p.velocity.subVectors(p.offset, p.before).divideScalar(h), 3);
      }
    }

    // Small-angle change of the normal from the four adjacent threads.
    for (const { a, b, direction, length } of links) {
      delta.subVectors(b.offset, a.offset).cross(direction).multiplyScalar(-.4 / Math.max(.0009, length * length));
      if (a.free) a.turn.add(delta);
      if (b.free) b.turn.add(delta);
    }
    for (const p of moving) {
      p.shift.copy(p.offset);
      if (p.cuff) p.shift.addScaledVector(p.cuff.axis, -p.cuff.gather * p.free);
      p.shift.applyMatrix3(this.local);
      limit(p.turn.applyMatrix3(this.local).multiplyScalar(scale), .48);
    }
  }
}

/** Only the two loose garments are simulated. No per-frame mesh copies. */
export class RoninCloth {
  readonly layers;
  readonly head;
  private readonly hips;
  private readonly last = new Vector3();
  private readonly air = new Vector3();
  private time = 0;

  constructor(root: Object3D) {
    this.layers = ["Haori", "Cargo"].map(name => new Fabric(root.getObjectByName(name) as SkinnedMesh));
    this.head = root.getObjectByName("mixamorigHead")!;
    this.hips = root.getObjectByName("mixamorigHips")!;
  }

  get dressed() { return this.layers[0].mesh.visible || this.layers[1].mesh.visible; }

  update(delta: number, heading: number, strength: number, grounded: boolean) {
    if (delta <= 0) return;
    if (!this.dressed) {
      this.time = 0;
      return;
    }
    this.hips.updateWorldMatrix(true, true);
    const origin = this.air.setFromMatrixPosition(this.hips.matrixWorld);
    const reset = !this.time || delta > .12 || origin.distanceToSquared(this.last) > 1;
    this.last.copy(origin);
    const dt = MathUtils.clamp(delta, .001, .06);
    this.time += dt;
    const gust = fieldGust(this.time) * strength;
    this.air.set(Math.cos(heading) * gust, 0, Math.sin(heading) * gust);
    const floor = grounded ? this.hips.parent!.matrixWorld.elements[13] : -Infinity;
    for (const layer of this.layers) layer.step(dt, this.air, floor, reset, this.time);
  }
}
