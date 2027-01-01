// node scripts/level-kit-viter-tripo.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BufferAttribute, BufferGeometry, DoubleSide, Matrix4, Ray, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshBVH } from "three-mesh-bvh";
import { fitOutfit } from "../outputs/level-kit/viter-tripo/fit.mjs";

// Read the same geometry as the viewer without decoding images in Node.
const loader = new GLTFLoader().register(() => ({
  name: "geometry-only",
  loadTexture: async () => new Texture(),
}));
async function load(name) {
  const file = new URL(`../outputs/level-kit/viter-tripo/viter-${name}.glb`, import.meta.url);
  const { scene } = await loader.parseAsync(new Uint8Array(readFileSync(file)).buffer, "");
  scene.updateMatrixWorld(true);
  return scene;
}

const body = await load("base"), outfit = await load("nomad");
const scarf = outfit.getObjectByName("Cowl"), pack = outfit.getObjectByName("RadioPack");
const straps = outfit.getObjectByName("ShoulderStraps"), mantle = outfit.getObjectByName("Mantle");
const skin = body.getObjectByName("Viter");
const cache = new Map(), identity = new Matrix4();
function surface(mesh) {
  const key = [mesh.id, ...(mesh.morphTargetInfluences ?? [])].join(",");
  if (!cache.has(key)) {
    const geometry = new BufferGeometry(), point = new Vector3();
    const positions = new Float32Array(3 * mesh.geometry.attributes.position.count);
    for (let i = 0; i < positions.length / 3; i++) {
      mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld).toArray(positions, i * 3);
    }
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    geometry.setIndex(mesh.geometry.index);
    geometry.boundsTree = new MeshBVH(geometry, { indirect: true });
    cache.set(key, geometry);
  }
  return cache.get(key);
}

// Probe from inside the torso. Intersection tests alone would accept a
// floating layer with a tunic-sized gap between the skin and the lining.
function checkFit(layer, x, y, direction) {
  const probe = new Ray(new Vector3(x, y, -.02), new Vector3(0, 0, direction));
  const distance = mesh => surface(mesh).boundsTree.raycastFirst(probe, DoubleSide).distance;
  const gap = distance(layer) - distance(skin);
  assert(gap > 0 && gap < .01, [layer.name, x, y, gap].join(" / "));
}

const all = new Set(outfit.children.map(item => item.userData.slot));
assert.equal(all.size, 9);
const shapes = new Set();
for (const tunic of [true, false]) for (const cape of [true, false]) for (const worn of [true, false]) {
  const active = new Set(all);
  if (!tunic) active.delete("tunic");
  if (!cape) active.delete("cape");
  if (!worn) active.delete("scarf");
  fitOutfit(outfit, active);
  assert.equal(scarf.visible, worn);
  if (worn) shapes.add(surface(scarf));
  if (cape && !tunic) {
    assert(!surface(mantle).boundsTree.intersectsGeometry(surface(skin), identity));
    for (const x of [-.045, 0, .045]) for (const y of [.735, .755, .775]) checkFit(mantle, x, y, -1);
  }

  // traverseVisible includes the inner fabric of each enabled garment.
  for (const item of worn ? [scarf, pack, straps] : [pack, straps]) {
    const { boundsTree } = surface(item);
    for (const root of [body, outfit]) root.traverseVisible(other => {
      if (!other.isMesh || other === item) return;
      if (item.userData.slot === "pack" && other.userData.slot === "pack") return;
      assert.equal(boundsTree.intersectsGeometry(surface(other), identity), false,
        `${item.name} intersects ${other.name} with ${[...active].join(", ")}`);
    });
  }
  // Each sling must run from a top socket to the lower side of the case.
  const anchors = new Set();
  surface(straps).boundsTree.bvhcast(surface(pack).boundsTree, identity, {
    intersectsTriangles(a, b) {
      if (!a.intersectsTriangle(b)) return false;
      const { x, y } = a.a;
      if (Math.abs(x) > .035 && (y < .66 || y > .76)) anchors.add([Math.sign(x), y > .76].join());
      return false;
    },
  });
  assert.equal(anchors.size, 4);
  active.delete("pack");
  fitOutfit(outfit, active);
  assert(!straps.visible && !pack.visible);
  assert.equal(scarf.morphTargetInfluences[scarf.morphTargetDictionary.Loose], 1);
  if (worn && !tunic) for (const x of [-.03, 0, .03]) checkFit(scarf, x, .77, 1);
  if (worn) for (const root of [body, outfit]) root.traverseVisible(other => {
    if (other.isMesh && other !== scarf) assert(!surface(scarf).boundsTree.intersectsGeometry(surface(other), identity));
  });
}
assert.equal(shapes.size, 4);
fitOutfit(outfit, new Set(all));
for (const item of [mantle, scarf, pack, straps]) assert.ok(item.visible && item.morphTargetInfluences.every(value => value === 0));
console.log("Verified scarf clearance and four strap anchors in eight backpack configurations.");

// Check the rim from below too. The fabric should touch the inner leather
// without protruding past it, including under the two pouches.
const strap = outfit.getObjectByName("UtilityBelt");
const travel = outfit.getObjectByName("Tunic"), cargo = outfit.getObjectByName("Trousers");
const shell = item => item.children[0];
const ray = new Ray();
function section(mesh) {
  return surface(mesh).boundsTree.raycast(ray, DoubleSide).map(h => h.distance);
}
for (const [shirt, pants, offset] of [[true,true,-3], [true,false,-1], [false,true,-20], [false,false,-10]]) {
  const worn = new Set(["belt"]);
  if (shirt) worn.add("tunic");
  if (pants) worn.add("trousers");
  fitOutfit(outfit, worn);
  const layers = [body.getObjectByName("Viter")];
  if (shirt) layers.push(shell(travel));
  if (pants) layers.push(shell(cargo));
  for (const y of [570,573,580,591,598,600]) for (let degree = 0; degree < 360; degree++) {
    const a = degree * Math.PI / 180;
    ray.origin.set(0, (y + offset) / 1000, -.012);
    ray.direction.set(Math.sin(a), 0, Math.cos(a));
    const band = section(strap), cloth = Math.max(...layers.flatMap(section));
    assert(Math.min(...band) - cloth < .001 && Math.max(...band) > cloth,
      `Waist gap or penetration at ${degree}°, ${y+offset} mm in ${[...worn]}`);
  }
  worn.delete("belt");
  fitOutfit(outfit, worn);
  for (const item of [travel, cargo]) for (const mesh of item.children) {
    assert.equal(mesh.morphTargetInfluences[mesh.morphTargetDictionary.Unbelted], 1);
  }
}
for (const belted of [false,true]) {
  const worn = new Set(all);
  if (!belted) worn.delete("belt");
  fitOutfit(outfit, worn);
  for (const top of travel.children) for (const bottom of cargo.children) {
    assert(!surface(top).boundsTree.intersectsGeometry(surface(bottom), identity), "Tunic and waistband");
  }
}
console.log("Verified both belt edges and fabric tension with the four layer combinations.");

// Cast from the inside of each digit just behind the hem. An oversized
// opening, a flattened wall or a cap across a finger should fail here.
const hand = surface(body.getObjectByName("Viter")).boundsTree;
const sections = [
  [358,772,-24], [400,768,-24], [424,759,15],
  [448,767,-47], [452,769,-33.5], [455,770,-19], [451.75,770,-4.6],
];
for (const side of [-1,1]) {
  const glove = outfit.getObjectByName(side < 0 ? "Glove_R" : "Glove_L");
  assert.equal(glove.userData.slot, "gloves");
  const [leather, lining] = glove.children.map(surface);
  for (const layer of [leather, lining]) {
    assert(!hand.intersectsGeometry(layer, identity), glove.name + " intersects the hand");
  }
  for (const [x,y,z] of sections) {
    ray.origin.set(side*x, y, z).multiplyScalar(.001);
    for (let i = 0; i < 32; i++) {
      const a = i * Math.PI / 16;
      ray.direction.set(0, Math.cos(a), Math.sin(a));
      const skin = hand.raycastFirst(ray, DoubleSide).distance;
      const seam = lining.boundsTree.raycastFirst(ray, DoubleSide).distance;
      const outer = leather.boundsTree.raycastFirst(ray, DoubleSide).distance;
      assert(skin < seam && seam - skin < .00045 && outer > seam + .0003,
        [glove.name, x, i, skin, seam, outer].join(" / "));
    }
    if (x === 400) continue;
    ray.direction.set(x === 358 ? -side : side, 0, x === 424 ? .39 : 0).normalize();
    for (const layer of [leather, lining]) {
      assert(!layer.boundsTree.raycastFirst(ray, DoubleSide), glove.name + " blocked opening at " + x);
    }
  }
}
console.log("Verified close-fitting glove shells, wrist openings and ten separate finger openings.");
