import {
  Bone, Box3, Euler, Float32BufferAttribute, Group, MathUtils, Matrix4, Quaternion, Skeleton, SkinnedMesh,
  Uint16BufferAttribute, Vector3, type AnimationClip, type BufferGeometry, type Object3D,
} from "three";
import { boneId } from "../../character-controller/character-animation/pose-corrections";

// Cylinder centres in sample-hub-character.glb, in mm in the original mesh.
// The last point sets the tip direction. The right index was exported curled,
// while the left was exported straight. The other four digits are mirrored.
type Point = [number, number, number];
type Digit = { axis: Point; points: [Point, Point, Point, Point] };
const hand: Record<string, Digit> = {
  index: { axis: [0.058, 0.104, -0.993], points: [
    [248.52, 770.83, -92.47], [250.63, 743.78, -95.17], [251.7, 723.94, -97.18], [253.47, 701.68, -99.4],
  ] },
  middle: { axis: [0.065, 0.036, -0.997], points: [
    [250.42, 768.8, -111.89], [239.01, 739.64, -113.69], [222.78, 724.23, -115.3], [202.01, 715.97, -116.95],
  ] },
  ring: { axis: [0.065, -0.004, -0.998], points: [
    [251.31, 770.52, -130.83], [241.57, 744.82, -131.37], [226.95, 731.02, -132.27], [206.25, 723.1, -133.59],
  ] },
  pinky: { axis: [0.083, -0.129, -0.988], points: [
    [251.77, 773.92, -149.82], [243.1, 751.56, -147.63], [229.05, 737.33, -146.96], [212.3, 730.35, -147.45],
  ] },
  thumb: { axis: [0.967, -0.239, -0.088], points: [
    [222.97, 821.56, -94.11], [216.5, 792.1, -85.09], [211.73, 770.83, -79.64], [207.17, 749.98, -73.04],
  ] },
};
const rightIndex: Digit = { axis: [0.058, -0.104, 0.993], points: [
  [-248.14, 770.83, -92.47], [-238.51, 745.52, -95.68], [-224.12, 731.74, -97.96], [-203.36, 723.66, -100.02],
] };
const segments = ["root", "mid", "tip"];
const rad = MathUtils.degToRad;
const restCurl = [14, 19, 10];
const restThumb = [-25, 10, 7];
type ShellPart = { center: Vector3; slot: number };
const skins = new WeakMap<BufferGeometry, BufferGeometry>();

// Each solid mechanical part has exactly one influence. Keep all unrelated
// weights on the shared outline, but remove finger influences from the wrist.
function rebind(source: BufferGeometry, wrists: Map<number, number>, slotAt: (i: number) => number | undefined) {
  const cached = skins.get(source);
  if (cached) return cached;
  const { skinIndex, skinWeight } = source.attributes;
  const joints = new Uint16BufferAttribute(skinIndex.array, 4);
  const weights = new Float32BufferAttribute(skinWeight.array, 4);
  for (let i = 0; i < joints.count; i++) {
    const slot = slotAt(i);
    if (slot !== undefined) {
      joints.setXYZW(i, slot, 0, 0, 0);
      weights.setXYZW(i, 1, 0, 0, 0);
    } else {
      for (let j = 0; j < 4; j++) {
        const wrist = wrists.get(joints.getComponent(i, j));
        if (wrist !== undefined) joints.setComponent(i, j, wrist);
      }
    }
  }
  const geometry = source.clone().setAttribute("skinIndex", joints).setAttribute("skinWeight", weights);
  skins.set(source, geometry);
  return geometry;
}

// One inverted shell covers the entire character. Find its separate pieces
// by shared edges across normal seams. A single coincident vertex is not
// enough to join two pieces (the little finger has touching segments).
function splitOutline(source: BufferGeometry, groups: ShellPart[], digits: BufferGeometry[], wrists: Map<number, number>) {
  const cached = skins.get(source);
  if (cached) return cached;
  const { position } = source.attributes;
  const triangles = source.index!;
  const count = position.count;
  const parent = new Int32Array(count).fill(-1);
  const points = new Map<string, number>(), edges = new Map<number, number>();
  const point = new Vector3();
  const bounds = new Box3().setFromPoints(groups.map(g => g.center)).expandByScalar(0.061);
  const vertex = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    point.fromBufferAttribute(position, i);
    if (!bounds.containsPoint(point)) continue;
    const key = point.toArray().join();
    if (!points.has(key)) points.set(key, i);
    vertex[i] = points.get(key)!;
    parent[i] = i;
  }
  function find(i: number) {
    while (i !== parent[i]) i = parent[i] = parent[parent[i]];
    return i;
  }
  for (let i = 0; i < triangles.count; i += 3) {
    const first = triangles.getX(i);
    if (parent[first] < 0) continue;
    for (let j = 0; j < 3; j++) {
      const a = triangles.getX(i + j), b = triangles.getX(i + (j + 1) % 3);
      if (parent[a] < 0 || parent[b] < 0) continue;
      const x = vertex[a], y = vertex[b];
      const edge = Math.min(x, y) * count + Math.max(x, y);
      parent[find(a)] = find(b);
      const other = edges.get(edge);
      if (other !== undefined) parent[find(other)] = find(b);
      else edges.set(edge, a);
    }
  }
  const boxes = new Map<number, Box3>();
  for (let i = 0; i < count; i++) {
    if (parent[i] < 0) continue;
    const root = find(i);
    if (!boxes.has(root)) boxes.set(root, new Box3());
    boxes.get(root)!.expandByPoint(point.fromBufferAttribute(position, i));
  }
  const lookup = new Map<number, number>();
  for (const [root, box] of boxes) {
    box.getCenter(point);
    const group = groups.find(g => g.center.distanceTo(point) < 0.003);
    if (group) lookup.set(root, group.slot);
  }
  const shell = rebind(source, wrists, i => parent[i] < 0 ? undefined : lookup.get(find(i)));
  // The exported 3 mm shell folds through the narrow hinge slots. Use the
  // solid's topology with a thin inverted hull. Reuse the matching vertex
  // slots in the body shell so this doesn't add any extra draw calls.
  const { position: p, normal: n, skinIndex } = shell.attributes;
  const fingerSlots = new Set(groups.map(g => g.slot));
  for (const wrist of wrists.values()) fingerSlots.delete(wrist);
  const free = [];
  for (let i = 0; i < count; i++) if (fingerSlots.has(skinIndex.getX(i))) free.push(i);
  if (free.length !== digits.reduce((sum, g) => sum + g.attributes.position.count, 0)) return shell;
  const indices = [];
  for (let i = 0; i < triangles.count; i += 3) {
    const a = triangles.getX(i);
    if (!fingerSlots.has(skinIndex.getX(a))) indices.push(a, triangles.getX(i + 1), triangles.getX(i + 2));
  }
  const normal = new Vector3();
  let offset = 0;
  for (const geometry of digits) {
    const attrs = geometry.attributes, faces = geometry.index!;
    for (let i = 0; i < attrs.position.count; i++) {
      const dst = free[offset + i];
      normal.fromBufferAttribute(attrs.normal, i).normalize();
      point.fromBufferAttribute(attrs.position, i).addScaledVector(normal, 0.0009);
      p.setXYZ(dst, point.x, point.y, point.z);
      n.setXYZ(dst, -normal.x, -normal.y, -normal.z);
      skinIndex.setX(dst, attrs.skinIndex.getX(i));
    }
    for (let i = 0; i < faces.count; i += 3) {
      indices.push(free[offset + faces.getX(i)], free[offset + faces.getX(i + 2)], free[offset + faces.getX(i + 1)]);
    }
    offset += attrs.position.count;
  }
  return shell.setIndex(indices);
}

function basis(axis: Vector3, along: Vector3) {
  const y = along.clone().normalize();
  const z = new Vector3().crossVectors(axis, y).normalize();
  return new Matrix4().makeBasis(new Vector3().crossVectors(y, z), y, z);
}

// Index1..3 remain the shared controls for animations and existing levels.
// Copy their rotations about each digit's own hinge before individual edits.
function hinge(parent: Object3D, driver: Bone, pivot: Vector3, name: string) {
  const frame = new Group(), joint = new Bone();
  const origin = driver.position.clone();
  frame.updateMatrix = () => {
    frame.position.subVectors(driver.position, origin).add(pivot);
    frame.quaternion.copy(driver.quaternion);
    frame.matrix.compose(frame.position, frame.quaternion, frame.scale);
    frame.matrixWorldNeedsUpdate = true;
  };
  joint.name = name;
  parent.add(frame);
  frame.add(joint);
  return joint;
}

const installed = new WeakSet<Object3D>();
/** Run once on the model clone. All parts share its new skeleton, while the
 * original GLB and cached animations remain available to other scenes. */
export function installHubFingers(model: Object3D) {
  if (installed.has(model)) return;
  const parts = new Map<string, SkinnedMesh>();
  model.traverse(mesh => {
    if (!(mesh instanceof SkinnedMesh)) return;
    if (mesh.name.includes("pinkyRootMesh") && mesh.name.includes("outline")) {
      // A second primitive in the shell node contains knuckles and wrist pins.
      parts.set(!Array.isArray(mesh.material) && mesh.material.name === "outline" ? "outline" : "pins", mesh);
    } else if (!mesh.name.includes("outline")) {
      parts.set(mesh.name.split("Mesh")[0].toLowerCase().replace("inder", "index").replace("thunb", "thumb"), mesh);
    }
  });
  const outline = parts.get("outline");
  if (!outline || !parts.has("palm") || !Object.keys(hand).every(d => segments.every(p => parts.has(d + p)))) return;
  const bones = outline.skeleton.bones.slice(), inverses = outline.skeleton.boneInverses.slice();
  const slots = new Map(bones.map((b, i) => [boneId(b.name), i]));
  const wrists = new Map<number, number>();
  const groups: ShellPart[] = [];
  const digits: BufferGeometry[] = [];
  const targets = new Map<string, number[]>();
  for (const side of ["left", "right"] as const) {
    const right = side === "right", sign = right ? 1 : -1;
    const wrist = slots.get(side + "hand")!;
    const bind = outline.bindMatrix;
    const toWrist = inverses[wrist].clone().multiply(bind);
    const unit = new Vector3().setFromMatrixScale(toWrist).x;
    const palm = new Group();
    palm.name = side + "PalmFrame";
    // X across the knuckles, Y along the hand, Z into the grip.
    palm.quaternion.setFromRotationMatrix(new Matrix4().extractRotation(toWrist).multiply(
      basis(new Vector3(0.058, 0, sign), new Vector3(-0.204 * sign, -0.979, 0)),
    ));
    bones[wrist].add(palm);
    const toPalm = palm.quaternion.clone().invert();
    const shared = [1, 2, 3].map(i => slots.get(side + "handindex" + i)!);
    shared.forEach((slot, i) => {
      const driver = bones[slot];
      if (!i) palm.add(driver);
      driver.position.set(0, [0.0845, 0.0275, 0.0205][i] * unit, 0);
      driver.rotation.set(rad(restCurl[i]), 0, 0);
      wrists.set(slot, wrist);
    });
    targets.set("palm", [...(targets.get("palm") ?? []), wrist]);
    for (const digit of Object.keys(hand)) {
      const thumb = digit === "thumb";
      const source = right && digit === "index" ? rightIndex : hand[digit];
      const axis = new Vector3(...source.axis);
      const points = source.points.map(p => new Vector3(...p).multiplyScalar(0.001));
      if (right && source !== rightIndex) {
        // Asset reflection plane at X = 0.19 mm. Hinge axes are axial vectors.
        for (const p of points) p.x = 0.00038 - p.x;
        axis.set(axis.x, -axis.y, -axis.z);
      }
      let parent: Object3D = palm;
      if (thumb) {
        const opposition = new Group();
        opposition.rotation.y = Math.PI;
        palm.add(opposition);
        parent = opposition;
      }
      segments.forEach((segment, i) => {
        const pivot = i ? new Vector3(0, points[i].distanceTo(points[i - 1]) * unit, 0)
          : points[0].clone().applyMatrix4(toWrist).applyQuaternion(toPalm);
        let slot: number;
        if (thumb) {
          slot = slots.get(side + "handthumb" + (i + 1))!;
          const joint = bones[slot];
          if (!i) {
            parent.add(joint);
            pivot.applyQuaternion(parent.quaternion.clone().invert());
          }
          joint.position.copy(pivot);
          joint.rotation.set(rad(restThumb[i]), 0, i ? 0 : rad(15 * sign));
          wrists.set(slot, wrist);
        } else {
          slot = bones.length;
          bones.push(hinge(parent, bones[shared[i]], pivot, side + "finger" + digit + (i + 1)));
        }
        parent = bones[slot];
        // Undo the baked bend of this exact piece before using the new hinge.
        inverses[slot] = basis(axis, points[i + 1].clone().sub(points[i]))
          .setPosition(points[i]).scale(new Vector3().setScalar(1 / unit)).premultiply(bind).invert();
        const name = digit + segment;
        targets.set(name, [...(targets.get(name) ?? []), slot]);
      });
    }
  }
  const skeleton = new Skeleton(bones, inverses);
  const point = new Vector3();
  for (const [name, mesh] of parts) {
    const ids = targets.get(name);
    if (!ids && !/^(index|middle|ring|pinky|thumb)knot$/.test(name) && name !== "forearm" && name !== "pins") continue;
    const position = mesh.geometry.attributes.position;
    if (ids) {
      const boxes = [new Box3(), new Box3()];
      for (let i = 0; i < position.count; i++) {
        point.fromBufferAttribute(position, i);
        boxes[point.x > 0 ? 0 : 1].expandByPoint(point);
      }
      boxes.forEach((box, i) => groups.push({ center: box.getCenter(new Vector3()), slot: ids[i] }));
    }
    mesh.skeleton = skeleton;
    mesh.geometry = rebind(mesh.geometry, wrists, i => ids?.[position.getX(i) > 0 ? 0 : 1]);
    if (ids && name !== "palm") digits.push(mesh.geometry);
  }
  outline.skeleton = skeleton;
  outline.geometry = splitOutline(outline.geometry, groups, digits, wrists);
  installed.add(model);
}

// Mixamo's grouped index starts inside the palm and its thumb is rolled
// differently. Retain the animated curl while removing the imported twist
// and translations that would pull the new hinges apart.
export function hubHandClip(source: AnimationClip) {
  const clip = source.clone();
  const e = new Euler(), q = new Quaternion();
  clip.tracks = clip.tracks.filter(track => {
    const match = /(left|right)hand(index|thumb)([1-4])\.(\w+)$/i.exec(track.name);
    if (!match) return true;
    const i = Number(match[3]) - 1;
    if (i > 2 || match[4] !== "quaternion") return false;
    const thumb = match[2].toLowerCase() === "thumb", sign = match[1].toLowerCase() === "right" ? 1 : -1;
    for (let k = 0; k < track.values.length; k += 4) {
      e.setFromQuaternion(q.fromArray(track.values, k));
      const bend = MathUtils.clamp(e.x, 0, rad(85));
      const angle = thumb ? rad(restThumb[i]) + bend * 0.25 : rad(restCurl[i]) * 0.5 + bend * 0.65;
      q.setFromEuler(e.set(angle, 0, thumb && i === 0 ? rad(15 * sign) : 0)).toArray(track.values, k);
    }
    return true;
  });
  return clip;
}
