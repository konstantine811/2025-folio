// node_modules/.bin/esbuild scripts/level-kit-arah.test.mjs --bundle --platform=node --format=esm | node --input-type=module
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PerspectiveCamera, Vector3 } from "three";
import { levelDemo } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-demos.ts";
import { rockGeometry } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/rock-geometry.ts";
import { arahRuins } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/arah-ruins.ts";
import { landingCamera } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/arah-landing.ts";
import { desertSettings, duneSampler } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/desert.ts";

const scene = levelDemo("arah");
const objects = scene.objects;
const start = objects.find(o => o.type === "playerStart");
const site = objects.find(o => o.type === "foundry");
assert.equal(start.weapon, "machineGun");
assert.equal(site.rotation[1], Math.PI);
assert.deepEqual(site.position,[0,0,0]);
assert.equal(objects.filter(o => o.type === "enemy").length,0);
assert.equal(levelDemo("foundry").id,"foundry-preview");
const sand = objects.find(o => o.type === "desert");
const dunes = duneSampler(desertSettings(sand.desert));
const ground = (x,z) => sand.position[1] + dunes(x,z)*sand.scale[1];
assert.equal(start.position[1], ground(0,start.position[2]));
const rocks = objects.filter(o=>o.type==="rocks");
assert.equal(new Set(objects.map(o=>o.rotation)).size, objects.length, "Placement must not rotate other objects");
assert.equal(new Set(rocks.map(o=>o.rock.shape)).size,6);
const { geometry: ruins, vertices, indices } = arahRuins();
assert.equal(ruins.groups.length, 0, "One material for all towers and arches");
assert.equal(ruins.attributes.uv.count, ruins.attributes.position.count);
assert.ok(ruins.attributes.uv.array.every(v => v > 0 && v < 1));
assert.ok(ruins.attributes.position.array.every(Number.isFinite));
assert.ok(ruins.attributes.normal.array.every(Number.isFinite));
assert.ok(indices.every(i => i < vertices.length/3));
assert.ok(indices.length / 3 < 3312, "Fewer physics triangles than the original block mesh");
let textureBytes = 0;
for (const name of ["plate","relief"]) {
  const buffer = readFileSync("public/3d-models/arah/" + name + ".webp");
  assert.equal(buffer.toString("ascii",8,12), "WEBP");
  textureBytes += buffer.length;
}
assert.ok(textureBytes < 450 * 1024, "Keep the shared atlas pair small");
console.log("PASS ruins:", ruins.index.count/3, "render triangles,",indices.length/3, "physics triangles,",textureBytes, "texture bytes");
let triangles = ruins.index.count / 3;
const point = new Vector3(), up = new Vector3(0,1,0);
function check(geometry, count, yaw, offset) {
  for (let i=0;i<count;i++) {
    point.fromBufferAttribute(geometry.attributes.position,i).applyAxisAngle(up,yaw).add(offset);
    if (point.z < 0 && point.z > start.position[2]-6) {
      assert.ok(Math.abs(point.x)>2.3, "Keep the three deployment lanes clear");
    }
  }
}
check(ruins, ruins.attributes.position.count, 0, new Vector3());
for (let i=0; i<vertices.length; i+=3) {
  if (vertices[i+2] < 0 && vertices[i+2] > start.position[2]-6) assert.ok(Math.abs(vertices[i])>2.3);
}
for (const o of rocks) {
  const { geometry, solidVertexCount } = rockGeometry(o.rock);
  check(geometry, solidVertexCount, o.rotation[1], new Vector3(...o.position));
  triangles += geometry.index.count/3;
  geometry.dispose();
}
ruins.dispose();
assert.ok(triangles<75000);
console.log("PASS Arah:",rocks.length,"rock groups, clear approach,",triangles,"triangles including ruins");
for (const fps of [30,60,120]) {
  const camera = new PerspectiveCamera();
  const target = new Vector3();
  const eye = new Vector3(.55,2.95,-37.5), look = new Vector3(.55,2.73,-34);
  let ready=0;
  const shot=landingCamera(()=>ready++);
  const last = new Vector3();
  for(let i=0;i<4*fps;i++) {
    camera.position.copy(eye);
    target.copy(look);
    shot(camera,target,1/fps);
    const p = camera.position;
    assert.ok(p.y > ground(p.x,p.z)+1);
    assert.ok(p.z < target.z);
    if (i) assert.ok(p.distanceTo(last)*fps < 28, "No jump in the handoff");
    last.copy(p);
  }
  assert.equal(ready,1);
  assert.ok(camera.position.equals(eye) && target.equals(look));
}
console.log("PASS aerial descent and camera handoff at 30, 60 and 120 Hz");
