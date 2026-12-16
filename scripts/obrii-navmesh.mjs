// node --experimental-transform-types scripts/obrii-navmesh.mjs
import { readFile, writeFile } from "node:fs/promises";
import { BoxGeometry, CylinderGeometry, Mesh, Vector3, Texture } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { init, exportNavMesh } from "recast-navigation";
import { generateSoloNavMesh } from "recast-navigation/generators";
import { placeStations, SEAT } from "../src/components/page-partials/pages/experimental/three-scenes/demo-scenes/obrii/tour/journey.ts";
import { chapters } from "../src/components/page-partials/pages/experimental/three-scenes/demo-scenes/obrii/tour/portfolio-route.ts";
import { deckBarriers } from "../src/components/page-partials/pages/experimental/three-scenes/demo-scenes/obrii/deck/glazing.ts";
import { cycleRack, deskLamp, dockSupports, receiverMount } from "../src/components/page-partials/pages/experimental/three-scenes/demo-scenes/obrii/deck/deck-layout.ts";

const folder = new URL("../public/3d-models/obrii/", import.meta.url);
const bytes = await readFile(new URL("deck.glb", folder));
const { scene } = await new GLTFLoader().register(() => ({
  name: "EXT_texture_webp", loadTexture: async () => new Texture(),
})).parseAsync(new Uint8Array(bytes).buffer, "");
const stations = placeStations(scene, chapters);
const positions = [], indices = [];
function add(mesh) {
  mesh.updateWorldMatrix(true, false);
  const base = positions.length / 3, v = new Vector3();
  const { attributes, index } = mesh.geometry;
  for (let i = 0; i < attributes.position.count; i++) {
    v.fromBufferAttribute(attributes.position, i).applyMatrix4(mesh.matrixWorld).toArray(positions, positions.length);
  }
  for (const i of index.array) indices.push(base + i);
}
for (const mesh of scene.children) {
  if (mesh.isMesh && !["Hull", "CrewDetails", "Planters"].includes(mesh.name)) add(mesh);
}
for (const { half, position, quaternion } of [
  ...deckBarriers, ...dockSupports, receiverMount, cycleRack,
  { half: deskLamp.half, position: [deskLamp.position[0], deskLamp.position[1] + deskLamp.half[1], deskLamp.position[2]] },
  { half: [.226, .35, .13], position: [-1.99, 1.39, -.45] },
]) {
  const box = new Mesh(new BoxGeometry(...half.map(h => h * 2)));
  box.position.fromArray(position);
  if (quaternion) box.quaternion.copy(quaternion);
  add(box);
}
// Keep PIK out of the illuminated projector footprints, even though the
// low bases themselves are below its maximum step height.
for (const { x, distance } of stations) {
  const pad = new Mesh(new CylinderGeometry(.52, .52, 1.5, 20));
  pad.position.set(x, .75, -distance);
  add(pad);
}
// Same clearance around the observation chair as the trail fallback.
const chair = new Mesh(new CylinderGeometry(.83, .83, 1.5, 32));
chair.position.set(0, .75, -SEAT);
add(chair);
await init();
// 5 cm cells, 2.5 cm vertical slices. Allow the 16 cm stairs, leave
// 45 cm horizontally for the visor and just over 1.24 m vertically.

const result = generateSoloNavMesh(positions, indices, {
  cs: .05, ch: .025, walkableSlopeAngle: 40, walkableHeight: 51,
  walkableClimb: 8, walkableRadius: 9, maxSimplificationError: .7,
  minRegionArea: 40, mergeRegionArea: 100, maxEdgeLen: 100,
  bounds: [[-9, -.4, -51], [9, 3.5, 23]],
});
if (!result.success) throw Error(result.error);
const data = exportNavMesh(result.navMesh);
result.navMesh.destroy();
await writeFile(new URL("pik.navbin", folder), data);
console.log("PIK NavMesh", data.length, "bytes");
