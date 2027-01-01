// Build the skinned Level Kit model from the fitted Tripo meshes and the
// Scout wardrobe. Invoked by viter-export.py, with the original Mixamo bind.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { MeshoptSimplifier } from "meshoptimizer";
import { BufferAttribute, BufferGeometry, DoubleSide, Matrix3, MathUtils, Ray, Vector3 } from "three";
import { MeshBVH } from "three-mesh-bvh";

await MeshoptSimplifier.ready;
const dir = "outputs/level-kit/viter-tripo/";
const V = (x, y, z) => new Vector3(x, y, z);
const { abs, sin, cos, min, max, round } = Math;
const { lerp } = MathUtils;
const ramp = (v, a, b) => MathUtils.smoothstep((v - a) / (b - a), 0, 1);
const formats = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const sizes = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
function open(file) {
  const raw = readFileSync(file), n = raw.readUInt32LE(12);
  const gltf = JSON.parse(raw.subarray(20, 20 + n)), bin = raw.subarray(28 + n);
  const view = i => {
    const { byteOffset = 0, byteLength } = gltf.bufferViews[i];
    return bin.subarray(byteOffset, byteOffset + byteLength);
  };
  const data = i => {
    const a = gltf.accessors[i], b = view(a.bufferView);
    return new formats[a.componentType](b.buffer, b.byteOffset + (a.byteOffset || 0), a.count * sizes[a.type]);
  };
  return { gltf, data, view };
}

const scout = open(process.argv[2]), body = open(dir + "viter-base.glb"), kit = open(dir + "viter-nomad.glb");
const { skins, animations } = scout.gltf;
const nodes = scout.gltf.nodes.slice(0, skins[0].joints.length);
const roots = [skins[0].skeleton], meshes = [], parts = [], bufferViews = [], accessors = [];
const materials = [scout.gltf.materials[0]], textures = [], images = [];
let offset = 0;
function append(chunk) {
  const index = bufferViews.push({ buffer: 0, byteLength: chunk.length, byteOffset: offset }) - 1;
  const pad = -chunk.length & 3;
  parts.push(chunk, Buffer.alloc(pad));
  offset += chunk.length + pad;
  return index;
}
function write(values, type, componentType, normalized = false, bounds = false) {
  const packed = new formats[componentType](values);
  const a = { type, componentType, count: packed.length / sizes[type], bufferView: append(Buffer.from(packed.buffer)) };
  if (normalized) a.normalized = true;
  if (bounds) {
    a.min = Array(3).fill(Infinity);
    a.max = Array(3).fill(-Infinity);
    for (const [i, v] of packed.entries()) {
      if (!Number.isFinite(v)) throw Error("Non-finite vertex");
      a.min[i % 3] = min(a.min[i % 3], v);
      a.max[i % 3] = max(a.max[i % 3], v);
    }
  }
  return accessors.push(a) - 1;
}
const copied = new Map();
function keep(i) {
  if (!copied.has(i)) {
    const a = scout.gltf.accessors[i];
    const bufferView = append(scout.view(a.bufferView));
    copied.set(i, accessors.push({ ...a, bufferView }) - 1);
  }
  return copied.get(i);
}
skins[0].inverseBindMatrices = keep(skins[0].inverseBindMatrices);
for (const clip of animations) for (const s of clip.samplers) {
  s.input = keep(s.input);
  s.output = keep(s.output);
}

// When Node is launched from Blender on macOS, streaming a 2K PNG in
// and the WebP out through two pipes can block. Give cwebp a file.
function webp(data) {
  const dir = mkdtempSync(join(tmpdir(), "viter-atlas-"));
  try {
    const png = join(dir, "skin.png");
    writeFileSync(png, data);
    return execFileSync("cwebp", ["-quiet", "-q", "96", "-m", "5", "-o", "-", png],
      { maxBuffer: 8 << 20, timeout: 30000 });
  } finally {
    rmSync(dir, { recursive: true });
  }
}

for (const model of [body, kit]) for (const image of model.gltf.images) {
  const data = model.view(image.bufferView);
  // Keep the original 2K UV atlases. PNG skin benefits most from compression.
  const encoded = image.mimeType === "image/png" ? webp(data) : data;
  const index = images.length;
  images.push({ name: image.name, mimeType: encoded === data ? image.mimeType : "image/webp", bufferView: append(encoded) });
  textures.push(encoded === data ? { source: index } : { extensions: { EXT_texture_webp: { source: index } } });
  materials.push({ name: image.name, doubleSided: true,
    pbrMetallicRoughness: { baseColorTexture: { index }, metallicFactor: 0, roughnessFactor: .94 } });
}

const joints = new Map(nodes.map((n, i) => [n.name.split(":").at(-1), i]));
function attach(name, primitive, targetNames = []) {
  const mesh = { name, primitives: [primitive] };
  if (targetNames.length) {
    mesh.weights = targetNames.map(() => 0);
    mesh.extras = { targetNames };
  }
  roots.push(nodes.length);
  nodes.push({ name, skin: 0, mesh: meshes.push(mesh) - 1 });
  console.log(name, accessors[primitive.indices].count / 3);
}

// The Scout trousers have a higher and wider waist. Fit their waistband
// to the inside of the Traveller belt without changing the relaxed mesh.
function scoutWaist(p) {
  const band = kit.gltf.meshes.find(m => m.name === "UtilityBelt").primitives[0];
  const surface = (asset, primitive) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(asset.data(primitive.attributes.POSITION), 3));
    geometry.setIndex(new BufferAttribute(asset.data(primitive.indices), 1));
    return new MeshBVH(geometry, { indirect: true });
  };
  const belt = surface(kit, band), legs = surface(scout, p);
  const positions = scout.data(p.attributes.POSITION);
  const delta = new Float32Array(positions.length);
  const ray = new Ray(), originZ = -.012 * 1.91;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2] - originZ;
    if (y <= .99 || Math.hypot(x,z) < .001) continue;
    const height = MathUtils.clamp(y, 1.088, 1.14);
    // A cardinal ray can land on the mirrored seam between the legs.
    ray.direction.set(x + z * .0001, 0, z - x * .0001).normalize();
    ray.origin.set(0, (height - .012) / 1.896, -.012);
    const inside = belt.raycastFirst(ray, DoubleSide).distance * 1.91;
    ray.origin.set(0, height, originZ);
    const outer = Math.max(...legs.raycast(ray, DoubleSide).map(h => h.distance));
    if (!(outer > .07 && outer < .19)) throw Error("Invalid Scout waist section");
    const pull = ((inside + .005) / outer - 1) * ramp(y, .99, 1.075);
    delta[i] = x * pull;
    delta[i + 2] = z * pull;
  }
  return { POSITION: write(delta, "VEC3", 5126, false, true) };
}

// Match the Scout sleeve to the wrist twist of the new hand. The extra
// leather cuff extends up the forearm, clear of the glove's clasp.
function scoutWrists(name, p) {
  const a = p.attributes, pos = scout.data(a.POSITION);
  const tucked = name === "Vest" ? new Float32Array(pos.length) : null;
  const bone = scout.data(a.JOINTS_0), weight = scout.data(a.WEIGHTS_0);
  for (let i = 0; i < pos.length; i += 3) {
    const sign = Math.sign(pos[i]), side = sign < 0 ? "Right" : "Left";
    if (abs(pos[i]) < .22) continue;
    if (name === "Cuffs") {
      pos[i] = sign * (.359 + (abs(pos[i]) - .395) * 1.15);
      pos[i+1] = 1.076 + (pos[i+1] - 1.002) * 1.15;
      pos[i+2] = -.039 + (pos[i+2] + .032) * 1.15;
    }
    const reach = .436 * (abs(pos[i]) - .395) - .9 * (pos[i+1] - 1.005);
    let u = 366 + reach * 1000 / 1.922;
    if (tucked && u > 340) {
      // Wrap the two end rings of the sleeve around the elliptical wrist.
      // The angle comes from the original sleeve, the centre from the hand.
      const hem = u > 360;
      const lateral = .9 * (abs(pos[i]) - (hem ? .394 : .378)) + .436 * (pos[i+1] - (hem ? 1 : 1.043));
      const angle = Math.atan2(pos[i+2] + (hem ? .032 : .035), lateral);
      u = hem ? 358 : 338;
      const center = bindPoint(sign * u, 771.4, -23.9, "Arms");
      const width = (hem ? 42 : 45) * cos(angle);
      pos[i] = (center.x + sign * .9 * width) / 1000;
      pos[i+1] = (center.y + .436 * width) / 1000;
      pos[i+2] = (center.z + (hem ? 39 : 42) * sin(angle)) / 1000;
      // Only the sleeve compresses beneath the bracer. With bare hands
      // the opening relaxes around the wrist, including the thumb side.
      const pull = hem ? -.010 : -.004;
      tucked[i] = sign * .9 * pull * cos(angle);
      tucked[i+1] = .436 * pull * cos(angle);
      tucked[i+2] = pull * sin(angle);
      // Keep the lip rigid with the hand, so interpolation across the
      // long sleeve quads cannot cut through the exposed skin.
      u = 358;
    }
    if (u < 303) continue;
    const hand = name === "Cuffs" ? 0 : round(255 * wristWeight(u));
    const j = i / 3 * 4;
    bone.set([joints.get(side+"Hand"), joints.get(side+"ForeArm"), 0, 0], j);
    weight.set([hand, 255-hand, 0, 0], j);
  }
  return tucked;
}
for (const mesh of scout.gltf.meshes) {
  const p = mesh.primitives[0], attributes = {};
  const refit = mesh.name === "Cuffs" || mesh.name === "Vest";
  const tucked = refit && scoutWrists(mesh.name, p);
  for (const [k, i] of Object.entries(p.attributes)) {
    attributes[k] = refit && k === "POSITION" ? write(scout.data(i), "VEC3", 5126, false, true) : keep(i);
  }
  const primitive = { attributes, indices: keep(p.indices), material: 0 };
  if (tucked) {
    primitive.targets = [{ POSITION: write(tucked, "VEC3", 5126, false, true) }];
    attach(mesh.name, primitive, ["Tucked"]);
    continue;
  }
  if (mesh.name === "FieldLegs") {
    primitive.targets = [scoutWaist(p)];
    attach(mesh.name, primitive, ["Cinched"]);
    continue;
  }
  if (mesh.name !== "Keepers") {
    attach(mesh.name, primitive);
    continue;
  }
  // Follow the rigid outer shell of the radio. Only the cushion changes
  // when the scarf is removed. The blade rack rides on the outer shell.
  const radio = kit.gltf.meshes.find(m => m.name === "RadioPack");
  const { targets, attributes: attr } = radio.primitives[0];
  const base = kit.data(attr.POSITION);
  let back = 2;
  for (let i = 5; i < base.length; i += 3) if (base[i] < base[back]) back = i;
  const keys = ["WithoutCape", "WithoutOuterwear", "CapeOnly"];
  primitive.targets = keys.map(key => {
    const index = radio.extras.targetNames.indexOf(key);
    const dz = kit.data(targets[index].POSITION)[back] * 1.91;
    const delta = new Float32Array(accessors[attributes.POSITION].count * 3);
    for (let i = 2; i < delta.length; i += 3) delta[i] = dz;
    return { POSITION: write(delta, "VEC3", 5126, false, true) };
  });
  attach(mesh.name, primitive, keys);
}

// The two front folds rest on the sleeves. Let them rise with the
// forward swing without pulling the collar, chest or rear panel loose.
function shoulderFold(p) {
  const x = abs(p.x);
  return ramp(x, 57, 154) * ramp(x, 257, 215) * ramp(p.y, 1290, 1370)
    * ramp(p.y, 1590, 1510) * ramp(p.z, -5, 56);
}

// Beyond the web, use the same rotation across an entire thumb section,
// including the lining and the rolled edge around it.
function thumbBlend(u, z) {
  return lerp(ramp(z, -6, 20), z > 6 ? 1 : 0, ramp(u, 415, 422));
}

// Millimetres in the fitting scene. Sweep each extended arm around the
// deltoid, then rotate the wrist to put its palm in the rig's grip plane.
function bindPoint(x, y, z, name) {
  const side = x < 0 ? -1 : 1, u = abs(x);
  const p = V(x * 1.91, 12 + y * 1.896, z * 1.91 + 24 * ramp(y, 365, 85));
  if (name === "Scarf") {
    // Give the fibres some clearance over the moving shoulder seams.
    p.z += 4 * ramp(z, 10, 52);
    p.y += 4 * ramp(y,730,818) * ramp(u,35,74);
  }
  if (name === "Boots") p.y += 10 * ramp(y, 75, 0);
  if (name === "Viter" || name === "Headset" || name === "Hair" || name === "Mantle" || name === "Pack" || name === "Belt" || name === "Trousers") return p;
  // The ends of both shoulder straps are sewn to the rigid radio.
  // Only the padded sections over the deltoid follow the arm sweep.
  const strap = name === "ShoulderStraps";
  const arm = strap
    ? .23 * ramp(u, 64, 93) * ramp(y, 710, 810) * ramp(z, -99, -41)
    : ramp(u, 66, 133) * ramp(y, 653, 706);
  if (strap) {
    // Roll the outer edge down onto the shoulder as the arms lower.
    const cap = ramp(y, 762, 810), edge = ramp(u, 70, 117);
    p.x += side * 11 * ramp(y, 702, 774) * ramp(z, -91, -53);
    p.y -= (2 + 22 * edge) * cap * ramp(z, -72, -49) * ramp(z, 29, -5);
    p.z -= (2 + 2 * ramp(y, 750, 814)) * ramp(z, -19, 23) * ramp(y, 670, 711);
    // Keep the sliders high on the chest, clear of the side of the vest.
    p.y += 8 * ramp(y, 669, 706) * ramp(y, 757, 733);
    p.x += side * 4 * ramp(y, 630, 664) * ramp(y, 726, 693) * ramp(z, -38, 32);
  }
  if (!arm) return p;
  const a = lerp(1.16, 1.12, ramp(u, 213, 276));
  const along = (u - 92) * 1.922;
  const twist = side * -1.42 * ramp(u, 273, 358);
  const centerZ = -24 + 6 * ramp(u, 277, 385);
  const dy = p.y - 1475.71, dz = p.z - centerZ * 1.91;
  const width = dy * cos(twist) - dz * sin(twist);
  const depth = dy * sin(twist) + dz * cos(twist);
  const forearm = ramp(u, 235, 368);
  const wrist = ramp(u, 353, 435);
  const under = ramp(y, 779, 704) * ramp(u, 227, 118);
  const ax = 172 + along * cos(a) - 9 * forearm + width * sin(a) + 73 * under;
  const ay = 1482 - along * sin(a) + width * cos(a) - 29 * under;
  const az = -44 - 8 * ramp(u, 92, 230) + 20 * forearm + depth;
  const hand = V(395 + (u - 368) * .65 + width * .91, 1005 - (u - 368) * 1.64 + width * .36, -32 + depth);
  // Match the slope and reach of the two different Mixamo knuckle rows.
  // Use one continuous transform across the palm, guards and bare fingers.
  const row = ramp(u, 354, 419);
  const end = ramp(u, 434, 493), across = ramp(z, -49, -4);
  const arch = 1 - ramp(abs(z + 21), 2, 25);
  if (side < 0) {
    hand.x += row * lerp(lerp(-5, 14, across), lerp(-20, 12, across), end);
    hand.y -= row * lerp(25 + 5 * arch, 24 + 4 * arch, end);
    hand.z += row * (14 + end * 3 + 20 * (1 - across));
  } else {
    hand.x += row * lerp(lerp(21, 32, across), lerp(8, 25, across), end);
    hand.y -= row * lerp(21 + 6 * arch, 17, end);
    hand.z += row * lerp(2, -4, across);
  }
  // Roll the thumb pad towards the palm without shearing the web.
  const thumb = thumbBlend(u, z) * ramp(u, 377, 419);
  hand.x += (side < 0 ? 2 : -9) * thumb;
  hand.y += (side < 0 ? -2 : 17) * thumb;
  hand.z += (side < 0 ? 6 : 37) * thumb;
  p.lerp(V(lerp(ax, hand.x, wrist) * side, lerp(ay, hand.y, wrist), lerp(az, hand.z, wrist)), arm);
  return p;
}

// Same continuous weights for both sides of a seam and the clothing over it.
function chain(t, ...keys) {
  for (let i = 2; i < keys.length; i += 2) {
    if (t > keys[i]) continue;
    if (keys[i-1] === keys[i+1]) return { [keys[i-1]]: 1 };
    const s = ramp(t, keys[i-2], keys[i]);
    return { [keys[i-1]]: 1 - s, [keys[i+1]]: s };
  }
  return { [keys.at(-1)]: 1 };
}
function mixWeights(a, b, t) {
  const out = {};
  for (const k in a) out[k] = a[k] * (1 - t);
  for (const k in b) out[k] = (out[k] ?? 0) + b[k] * t;
  return out;
}
// Use a shared band of weights at the waist. Cloth, the body and the
// bottom edge of the belt stay together when the pelvis and spine turn.
function skin(x, y, z, name) {
  const waist = { Hips: .61, Spine: .39 };
  if (name === "Belt") return waist;
  const weights = anatomy(x, y, z, name);
  if (name === "ShoulderStraps") return mixWeights(weights, { Spine2: 1 }, ramp(z, -45, -101));
  if (name === "Tunic" || name === "Trousers" || name === "Torso" || name === "BareLegs") {
    const snug = ramp(y, 512, 543) * ramp(y, 653, 611);
    if (snug) return mixWeights(weights, waist, snug);
  }
  return weights;
}

function wristWeight(u) {
  return ramp(u, 303, 349);
}

function anatomy(x, y, z, name) {
  const s = x < 0 ? "Right" : "Left", u = abs(x);
  if (["Headset", "Hair"].includes(name)) return { Head: 1 };
  if (name === "Pack") return { Spine2: 1 };
  if (name === "Mantle") return chain(y, 535, "Hips", 600, "Spine", 675, "Spine1", 725, "Spine2");

  if (y < 566) {
    const leg = chain(y, 45, s+"Foot", 104, s+"Leg", 242, s+"Leg", 332, s+"UpLeg");
    if (y < 45) return chain(z, 28, s+"Foot", 83, s+"ToeBase");
    return mixWeights(leg, { Hips: 1 }, max(ramp(y, 458, 562), ramp(y, 424, 481) * ramp(u, 52, 0) * .57));
  }
  const trunk = chain(y, 565, "Hips", 612, "Spine", 676, "Spine1", 748, "Spine2");
  if (["Torso","Arms","UpperArms","Viter"].includes(name) && y > 769) {
    Object.assign(trunk, mixWeights(trunk, chain(y, 779, "Spine2", 814, "Neck", 835, "Head"),
      max(ramp(u, 79, 41), ramp(y, 805, 830))));
  }
  if (u < 53 || y < 655 || name === "Viter" && y > 830) return trunk;
  const arm = u > 303 ? { [s+"ForeArm"]: 1 - wristWeight(u), [s+"Hand"]: wristWeight(u) }
    : chain(u, 72, s+"Shoulder", 142, s+"Arm", 205, s+"Arm", 262, s+"ForeArm");
  if (u > 394) {
    // The palm and the leather covering it share a broad hinge at the
    // thumb. Keep the four knuckle plates on the palm up to the web.
    const hand = { [s+"Hand"]: 1 };
    if (z > 5 && u < 452) {
      const hinge = u + .39 * (z - 16);
      const thumb = chain(hinge, 395, s+"Hand", 408, s+"HandThumb1", 422, s+"HandThumb2", 431, s+"HandThumb2", 447, s+"HandThumb3");
      return mixWeights(hand, thumb, thumbBlend(u, z) * (x < 0 ? .36 : .74));
    }
    if (u <= 434) return hand;
    const digit = z > -11.83 ? "Index" : z > -26.44 ? "Middle" : z > -40.72 ? "Ring" : "Pinky";
    const f = s+"Hand"+digit;
    const tip = { Pinky: 478.58, Ring: 491.38, Middle: 500, Index: 491.68 }[digit];
    return chain((u - 434) / (tip - 434), 0, s+"Hand", .22, f+1, .55, f+2, .84, f+3);
  }
  return mixWeights(trunk, arm, ramp(u, 54, 126) * ramp(y, 671, 729));
}

// Each guide is a sculpted tip on the continuous Tripo hair surface. Only
// points outside the fixed scalp flex. UV duplicates use the same guide.
const tips = [
  [-94,930,33], [-92,901,-45], [-93,957,-23], [-94,904,18],
  [-54,896,67], [-60,989,25], [-53,895,-79], [-62,991,-24],
  [-24,893,-78], [-26,996,7], [4,895,-71], [17,984,-11],
].map(t => V(...t));
const centre = V(-4, 922, -6);
function lock(p) {
  let id = 0, distance = Infinity;
  for (const [i, tip] of tips.entries()) {
    const d = p.distanceToSquared(tip);
    if (d < distance) { id = i; distance = d; }
  }
  const radius = tips[id].distanceTo(centre);
  const bend = ramp(p.distanceTo(centre), min(59, radius - 14), radius - 3)
    * ramp(p.y, 881, 892) * ramp(Math.sqrt(distance), 39, 12);
  return [id + 1, round(bend * 65535)];
}

function bodyRegion(x,y,z) {
  if (y > 928 || (y > 878 && (z < -52 || x < -55 || z > 52 && x < -12))) return "Hair";
  if (y > 811 && abs(x) < 62) return "Viter";
  if (y > 684 && y < 825 && abs(x) > 65 && abs(x) < 162) return "UpperArms";
  if (y > 700 && abs(x) > 118) {
    // Leave skin under each rolled hem. The fully enclosed palm can be
    // hidden while gripping, just like the feet inside the boots.
    const u = abs(x);
    if (u < 353) return "Arms";
    const opening = z > 6 ? 427 - .39 * (z - 16)
      : z > -11.83 ? 453.75 : z > -26.44 ? 457 : z > -40.72 ? 454 : 450;
    return u < opening - 3 ? "Palms" : "Hands";
  }
  if (y < 102) return "Feet";
  if (y < 565) return "BareLegs";
  return "Torso";
}

// Batches retain UV seams and the original normals. Transform normals with
// the local inverse transpose, including the fitted belt, scarf and radio.
function vertex(p, normal, name, fit) {
  const project = v => {
    const q = bindPoint(...v, name);
    if (name === "Scarf") q.z += 14 * shoulderFold(q);
    // In a bent pose the neck tips forward while the pack stays on the
    // spine. Ease just the inside of the bare collar and the radio padding.
    if (fit === "BodyOnly" || fit === "CapeOnly" || fit === "WithoutOuterwear") {
      if (name === "Scarf") {
        const rear = ramp(v.z, -25, -60);
        q.z -= rear * ramp(v.y, 740, 788) * (fit === "BodyOnly" ? 12 * ramp(abs(v.x), 73, 50) : 3);
        q.y += 10 * ramp(v.y, 791, 818) * ramp(v.z, 8, -32);
        q.y -= 7 * ramp(abs(v.x), 43, 71) * ramp(v.y, 760, 809);
        q.z += ramp(v.z, 0, 32) * (7 * ramp(v.y, 746, 717) + 10 * ramp(v.y, 785, 812));
      }
      if (name === "Mantle") {
        q.z -= 7 * ramp(v.y, 754, 802);
        q.x *= 1 - .091 * ramp(v.y, 609, 622) * ramp(v.y, 669, 645);
      }
      if (name === "Pack") {
        const pad = ramp(abs(v.x), 74, 48) * ramp(v.z, -159, -95);
        q.z -= pad * (fit === "CapeOnly" ? 5 + 14 * ramp(v.y, 720, 669) : 16 * ramp(v.y, 711, 762));
      }
    }
    return q;
  };
  const point = project(p);
  const e = .04;
  const [a,b,c] = [0,1,2].map(i => {
    const v = p.clone();
    v.setComponent(i, v.getComponent(i) + e);
    return project(v).sub(point);
  });
  const matrix = new Matrix3().set(a.x,b.x,c.x,a.y,b.y,c.y,a.z,b.z,c.z);
  normal.applyMatrix3(matrix.invert().transpose()).normalize();
  return [point.multiplyScalar(.001), normal];
}
const batches = new Map();
function batch(name, material, keys = []) {
  if (!batches.has(name)) batches.set(name, {
    name, material, keys, vertices: [], normals: [], uv: [], colors: [], locks: [],
    bones: [], weights: [], indices: [], targets: keys.map(() => ({ points: [], normals: [] })),
  });
  return batches.get(name);
}
function emit(group, p, n, uv, rgb, shapes) {
  const name = group.name.replace("Lining", "");
  const [point, normal] = vertex(p, n.clone(), name);
  let weights = skin(...p, name);
  if (name === "Scarf") {
    const fold = shoulderFold(point.clone().multiplyScalar(1000));
    weights = mixWeights(weights, { [p.x < 0 ? "RightArm" : "LeftArm"]: 1 }, .13 * fold);
  }
  const entries = Object.entries(weights).filter(e => e[1] > 0).sort((a,b) => b[1] - a[1]).slice(0,4);
  const sum = entries.reduce((s,e) => s + e[1], 0);
  while (entries.length < 4) entries.push(["Hips", 0]);
  const amounts = entries.map(([,w]) => round(w * 255 / sum));
  amounts[0] += 255 - amounts.reduce((a,b) => a + b);
  group.bones.push(...entries.map(([key]) => {
    if (!joints.has(key)) throw Error(key);
    return joints.get(key);
  }));
  group.weights.push(...amounts);
  group.vertices.push(...point);
  group.normals.push(...normal);
  if (uv) group.uv.push(...uv);
  if (rgb) group.colors.push(...rgb.map(c => min(65535, round(c*65535))), 65535);
  if (name === "Hair") group.locks.push(...lock(p));
  for (const [i, [dp, dn]] of shapes.entries()) {
    const [q, r] = vertex(dp.add(p), dn.add(n), name, group.keys[i]);
    group.targets[i].points.push(...q.sub(point));
    group.targets[i].normals.push(...r.sub(normal));
  }
  return group.vertices.length / 3 - 1;
}

const limits = { Viter: 35000, Tunic: 13600, Trousers: 13200, Boots: 3650,
  Scarf: 10500, Belt: 6150, Pack: 9500, Headset: 5200 };
const names = { Boot_L: "Boots", Boot_R: "Boots", Glove_L: "Guards", Glove_R: "Guards",
  RadioPack: "Pack", Cowl: "Scarf", UtilityBelt: "Belt" };

function simplify(src, m) {
  const name = names[m.name] || m.name;
  const border = new Set();
  for (const [side, primitive] of m.primitives.entries()) {
    const attr = primitive.attributes;
    const pos = src.data(attr.POSITION), normal = src.data(attr.NORMAL);
    const uv = attr.TEXCOORD_0 != null && src.data(attr.TEXCOORD_0);
    const colors = attr.COLOR_0 != null && src.data(attr.COLOR_0);
    const targets = (primitive.targets || []).map(t => [src.data(t.POSITION), src.data(t.NORMAL)]);
    const point = i => V().fromArray(pos, 3*i).multiplyScalar(1000);
    let index = new Uint32Array(src.data(primitive.indices));
    // Preserve the rolled hems and the narrow space between adjacent fingers.
    if (src === body) {
      // Decimate up to the forearm only. Keep the exact palm and finger
      // cross sections copied by the glove, locking the cut on both sides.
      const trunk = [], hands = [];
      for (let i = 0; i < index.length; i += 3) {
        const face = index.subarray(i, i+3);
        const bucket = face.some(v => abs(pos[3*v]) > .333) ? hands : trunk;
        bucket.push(...face);
      }
      const [reduced] = MeshoptSimplifier.simplify(new Uint32Array(trunk), pos, 3, limits.Viter * 3, .025, ["LockBorder"]);
      index = new Uint32Array([...reduced, ...hands]);
    } else if (name !== "Mantle" && name !== "ShoulderStraps" && name !== "Guards") {
      const limit = side ? 1600 : limits[name];
      [index] = MeshoptSimplifier.simplify(index, pos, 3, limit * 3, .025, m.primitives.length > 1 ? ["LockBorder"] : []);
    }
    const material = colors ? 0 : src === body ? 1 : 2 + primitive.material;
    const mapped = new Map();
    const byPosition = i => pos.subarray(i*3,i*3+3).join();
    if (!side && m.primitives.length > 1) for (const i of index) border.add(byPosition(i));
    for (let k = 0; k < index.length; k += 3) {
      const tri = index.subarray(k,k+3);
      // Keep the bound lips at all openings. The game uses the reverse side
      // of the outer fabric deeper inside, avoiding two competing surfaces.
      if (side && !tri.some(i => border.has(byPosition(i)))) continue;
      const region = src === body
        ? bodyRegion(...point(tri[0]).add(point(tri[1])).add(point(tri[2])).divideScalar(3))
        : name + (side ? "Lining" : "");
      const group = batch(region, material, m.extras?.targetNames);
      for (const i of tri) {
        const key = i + region;
        if (!mapped.has(key)) {
          const p = point(i), n = V().fromArray(normal,i*3);
          const shifts = targets.map(([d,e]) => [V().fromArray(d,i*3).multiplyScalar(1000),V().fromArray(e,i*3)]);
          const color = colors && Array.from(colors.subarray(i*3,i*3+3));
          mapped.set(key, emit(group,p,n,uv && uv.subarray(i*2,i*2+2),color,shifts));
        }
        group.indices.push(mapped.get(key));
      }
    }
  }
}
for (const src of [body,kit]) for (const m of src.gltf.meshes) simplify(src,m);

// Pin every vertex shared by the face and the hair, including duplicates
// on opposite sides of a UV seam. Wind must never open the hairline.
const hair = batches.get("Hair"), head = batches.get("Viter");
const seam = new Set();
const pointKey = (b, i) => b.vertices.slice(i, i + 3).map(Math.fround).join();
for (let i = 0; i < head.vertices.length; i += 3) seam.add(pointKey(head, i));
for (let i = 0; i < hair.vertices.length; i += 3) {
  if (seam.has(pointKey(hair, i))) hair.locks[i / 3 * 2 + 1] = 0;
}

for (const b of batches.values()) {
  const attributes = {
    POSITION: write(b.vertices, "VEC3", 5126, false, true),
    NORMAL: write(b.normals, "VEC3", 5126),
    JOINTS_0: write(b.bones, "VEC4", 5121),
    WEIGHTS_0: write(b.weights, "VEC4", 5121, true),
  };
  if (b.locks.length) attributes._LOCK = write(b.locks,"VEC2",5123);
  if (b.uv.length) attributes.TEXCOORD_0 = write(b.uv,"VEC2",5126);
  if (b.colors.length) attributes.COLOR_0 = write(b.colors,"VEC4",5123,true);
  if (b.vertices.length/3 > 65535) throw Error(b.name);
  const primitive = { attributes, indices: write(b.indices, "SCALAR", 5123), material: b.material };
  if (b.targets.length) primitive.targets = b.targets.map(t => ({
    POSITION: write(t.points,"VEC3",5126,false,true), NORMAL: write(t.normals,"VEC3",5126),
  }));
  attach(b.name, primitive, b.keys);
}
const doc = { asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: roots }], nodes, skins, animations,
  extensionsUsed: ["EXT_texture_webp"], extensionsRequired: ["EXT_texture_webp"], images, textures,
  materials, meshes, accessors, bufferViews, buffers: [{ byteLength: offset }] };
const json = Buffer.from(JSON.stringify(doc));
const header = Buffer.concat([json, Buffer.alloc(-json.length & 3, 32)]);
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const result = Buffer.concat([Buffer.from("glTF"), u32(2), u32(28 + header.length + offset),
  u32(header.length), Buffer.from("JSON"), header, u32(offset), Buffer.from("BIN\0"), ...parts]);
writeFileSync(process.argv[3], result);
console.log(process.argv[3], result.length, "bytes");
