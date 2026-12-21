// node_modules/.bin/esbuild scripts/level-kit-rock-ground.test.mjs --bundle --platform=node --format=esm | node --input-type=module
import assert from "node:assert/strict";
import { BoxGeometry, Group, Mesh, Raycaster, Vector3 } from "three";
import { rockSettings } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/rocks.ts";
import { rockGeometry } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/rock-geometry.ts";
import { RockGround } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/rock-ground.ts";
import { buildDesert } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/desert.ts";
import { terrainRaycast } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/desert-lod.ts";

const ground = new RockGround();
const rock = rockGeometry(rockSettings({ shape:"boulder", seed:221, tilt:22, debris:100 }));
const cluster = new Mesh(rock.geometry);
const group = new Group();
group.add(cluster);
group.position.set(2,1,-3);
group.rotation.set(.1,.73,-.09);
group.scale.set(1.23,.81,1.31);
const { geometry, chips, solidVertexCount, rest } = rock;
const pos = geometry.attributes.position;
const solid = pos.array.slice(0,solidVertexCount*3);
const remove = ground.addRock(cluster,rock);
const floor = new Mesh(new BoxGeometry(20,.2,20));
floor.position.set(2,.9,-3);
floor.rotation.z = .42;
const detach = ground.addSurface(floor);
function expectedHeight(mesh,x,z) {
  return new Raycaster(new Vector3(x,40,z),new Vector3(0,-1,0)).intersectObject(mesh,false)[0]?.point.y;
}
function check(height) {
  let count = 0;
  for (const {start,end,center} of chips) {
    const p = center.clone().applyMatrix4(cluster.matrixWorld);
    const y = height(p.x,p.z);
    const shift = new Vector3(0, y-p.y, 0);
    let above = false, below = false;
    for (let i=start;i<end;i++) {
      const actual = new Vector3().fromBufferAttribute(pos,i);
      if (y === undefined) {
        assert.equal(actual.lengthSq(),0,"unsupported chip must not render");
        continue;
      }
      const want = new Vector3().fromArray(rest,3*(i-solidVertexCount)).applyMatrix4(cluster.matrixWorld).add(shift);
      actual.applyMatrix4(cluster.matrixWorld);
      assert.ok(actual.distanceTo(want)<2e-5,"every vertex receives the same world-space displacement");
      above ||= actual.y>y;
      below ||= actual.y<y;
    }
    if (y !== undefined) {
      assert.ok(above && below,"chip intersects surface");
      count++;
    }
  }
  assert.deepEqual(pos.array.slice(0,solidVertexCount*3),solid,"rock and collider stay fixed");
  return count;
}
ground.update(true);
const sloped = pos.array.slice();
assert.equal(check((x,z)=>expectedHeight(floor,x,z)),chips.length);
const version = pos.version;
for (let i=0;i<30;i++) ground.update(true);
assert.equal(pos.version,version,"idle editor does not reproject");
const distant = new Mesh(new BoxGeometry(32,1,32));
distant.position.x = 100;
const releaseDistant = ground.addSurface(distant);
ground.update(false);
releaseDistant();
ground.update(false);
assert.equal(pos.version,version,"distant tile streaming does not update this formation");
group.position.x+=.5;
ground.update(true);
check((x,z)=>expectedHeight(floor,x,z));
group.position.x-=.5;
ground.update(true);
assert.deepEqual(pos.array,sloped,"no drift after dragging");
floor.rotation.z = 0;
floor.scale.x = .05;
ground.update(true);
const supported = check((x,z)=>expectedHeight(floor,x,z));
assert.ok(supported > 0 && supported < chips.length,"edge clips only overhanging stones");
floor.visible = false;
ground.update(true);
assert.equal(check(()=>undefined),0);
detach();

// A field arriving after the rock, replaced when the dune seed changes.
const dune = new Mesh();
dune.position.set(2,.72,-3);
dune.rotation.y=-.7;
dune.scale.set(18,1.35,12);
for (const seed of [123,634]) {
  const field = buildDesert(18,12,{seed,resolution:42,spacing:9});
  dune.geometry=field.geometry;
  dune.raycast=terrainRaycast(field);
  const release = ground.addSurface(dune);
  ground.update(false);
  const real = new Mesh(field.geometry);
  real.matrixWorld.copy(dune.matrixWorld);
  assert.equal(check((x,z)=>expectedHeight(real,x,z)),chips.length);
  const version = pos.version;
  for (let i=0;i<30;i++) ground.update(false);
  assert.equal(pos.version,version,"idle Play does not reproject");
  release();
  field.geometry.dispose();
}
const snow = new Group();
snow.position.set(2,.75,-3);
snow.scale.set(8,.25,8);
ground.addSurface(snow,.6);
ground.update(false);
assert.equal(check(()=>1),chips.length);
remove();
console.log("PASS",chips.length,"chips on rotated slope, moving, platform edge, streamed dunes, snow, idle frames");
