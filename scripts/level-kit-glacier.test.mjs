// node_modules/.bin/esbuild scripts/level-kit-glacier.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import RAPIER from "@dimforge/rapier3d-compat";
import { Euler, Mesh, Quaternion, Vector3 } from "three";
import { glacier } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/glacier.ts";
import { buildDesert, desertLayout, deviceResolution } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/desert.ts";
import { glacierHeight } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/glacier-height.ts";
import { DesertTracks } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/desert-tracks.ts";
import { looseStoneCollider, rockGeometry } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/rock-geometry.ts";
import { RockGround } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/rock-ground.ts";

await RAPIER.init();
const level = glacier();
const terrain = level.objects.find(o => o.type === "glacier");
const { settings, width, depth, radius } = desertLayout(terrain);
assert.equal(radius, 0);
const beacons = level.objects.filter(o => o.type === "beacon");
const routes = {
  pass: [[0,169],[0,107],[0,68],[-2,28],[-2,0],[-1,-23],[5,-55],[6,-76],[4,-106],[0,-142],[1,-165]],
  ridge: [[0,107],[0,89],[-36,85],[-67,75],[-76,58],[-89,10],[-89,2],[-88,-25],[-88,-53],[-93,-89],[-81,-111],[-79,-132],[-32,-145],[1,-165]],
  cave: [[0,107],[0,92],[42,87],[77,60],[99,37],[99,8],[99,-24],[94,-88],[76,-109],[58,-105],[40,-112],[4,-106]],
  channel: [[-89,2],[-94,21],[-103,19],[-111,0],[-122,-26],[-125,-39],[-88,-41],[-51,-39],[-4,-35],[40,-49],[73,-52],[92,-43],[99,-24]],
};
const problems = new Set();
for (const touch of [false,true]) {
  const resolution = deviceResolution(settings.resolution, touch);
  const field = buildDesert(width, depth, { ...settings, resolution }, 0, 0, "glacier");
  const tracks = new DesertTracks(field, terrain);
  const step = (x,z) => {
    const heel = new Vector3(x, glacierHeight(x,z), z);
    assert.equal(tracks.project(heel, .5), terrain);
    return tracks.stamp(heel, heel.clone().add(new Vector3(0,0,-.18)), 1);
  };
  assert.equal(step(0,169),true);
  assert.equal(step(6,-76),false);
  tracks.clear();
  const world = new RAPIER.World({ x:0, y:-9.81, z:0 });
  const desc = RAPIER.ColliderDesc, ground = new RockGround();
  const surface = new Mesh(field.geometry);
  surface.scale.set(...terrain.scale);
  ground.addSurface(surface);
  const owners = new Map();
  for (const o of level.objects) {
    const [sx,sy,sz] = o.scale;
    const add = (shape, lift = 0) => {
      const [x,y,z] = o.position;
      const c = world.createCollider(shape.setTranslation(x,y + lift,z).setRotation(new Quaternion().setFromEuler(new Euler(...o.rotation))));
      owners.set(c.handle, o.name + " at " + [x,z]);
    };
    if (o.type === "glacier") add(desc.heightfield(field.rows, field.cols, Float32Array.from(field.heights), {x:sx,y:sy,z:sz}));
    if (o.type === "beacon") add(desc.cuboid(.33,1.36,.33), 1.36);
    if (o.type === "box") add(desc.cuboid(sx/2,sy/2,sz/2));
    if (o.type !== "rocks" || o.physics === "none") continue;
    const rock = rockGeometry(o.rock);
    const {geometry, solidVertexCount, solidIndexCount} = rock;
    const solid = (pos, idx) => add(desc.trimesh(Float32Array.from(pos, (p,i) => p * o.scale[i%3]), Uint32Array.from(idx)));
    solid(geometry.attributes.position.array.subarray(0,3*solidVertexCount), geometry.index.array.subarray(0,solidIndexCount));
    const model = new Mesh(geometry);
    model.scale.set(...o.scale);
    model.position.set(...o.position);
    model.rotation.set(...o.rotation);
    ground.addRock(model, rock, () => {
      const stones = looseStoneCollider(rock,sy);
      if (stones) solid(stones.vertices, stones.indices);
    });
  }
  ground.update(false);
  world.step();
  const visited = new Set();
  for (const [name, path] of Object.entries(routes)) {
    let height = glacierHeight(...path[0]);
    const down = {x:0,y:-1,z:0};
    for (let i=1; i<path.length; i++) {
      const [x0,z0] = path[i-1], [x1,z1] = path[i];
      const steps = Math.ceil(Math.hypot(x1-x0,z1-z0) / .25);
      for (let j=1; j<=steps; j++) {
        const x = x0 + (x1-x0)*j/steps, z = z0 + (z1-z0)*j/steps;
        const hit = world.castRayAndGetNormal(new RAPIER.Ray({ x, y:height+.65, z },down),1.3,true);
        if (!hit || hit.normal.y < Math.cos(50*Math.PI/180)) {
          problems.add(name + " slope " + [Math.round(x), Math.round(z)]);
          height = glacierHeight(x,z);
          continue;
        }
        height += .65 - hit.timeOfImpact;
        for (const [half,r] of [[.8,.4],[.6,.29]]) {
          const p = {x,y:height+half+r+.2,z};
          const block = world.intersectionWithShape(p,new Quaternion(),new RAPIER.Capsule(half-.2,r));
          if (block) problems.add(name + " blocked by " + owners.get(block.handle) + " at " + [Math.round(x), Math.round(z)]);
        }
        for (const b of beacons) {
          const [bx,by,bz] = b.position;
          if (Math.hypot(bx-x, by-height, bz-z) < 4.5) visited.add(b.id);
        }
      }
    }
  }
  assert.equal(visited.size, beacons.length);
  world.free();
  assert.equal(problems.size, 0, [...problems].slice(0,50).join(" / "));
  console.log("PASS glacier at", resolution, "with both rigs, all six signals and four connecting trails");
}
