// node_modules/.bin/esbuild scripts/level-kit-foundry.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import { Quaternion, Vector3 } from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import { readGlb } from "./glb-pack.mjs";
import { levelDemo } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-demos.ts";
import { foundryColliders, foundryYaw } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/foundry-shape.ts";
import { FoundryLine } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/foundry-line.ts";
import { Encounter } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/level-combat.ts";
import { enemyTerrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-navigation.ts";
import { StalkerBrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/stalker-brain.ts";
import { armedProfile } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/robot-rig.ts";

const { doc, size } = readGlb("public/3d-models/foundry/foundry.glb");
assert.ok(size < 2e6 && doc.meshes.length <= 8);
for (const name of ["Citadel", "Mother", "Eye", "Amber", "Glass", "Pulse"]) assert.ok(doc.nodes.some(n => n.name === name));
assert.ok(Math.abs(foundryYaw([Math.PI, 0.1, Math.PI]) - (Math.PI - 0.1)) < 1e-6);
await RAPIER.init();
for (const angle of [Math.PI, 0.67, 0]) {
  const demo = levelDemo("foundry");
  const site = demo.objects.find(o => o.type === "foundry");
  site.rotation[1] = angle;
  site.position = [3, 0, -4];
  const axis = new Vector3(0, 1, 0);
  const local = point => new Vector3(...point).applyAxisAngle(axis, angle).add(new Vector3(...site.position));
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.createCollider(RAPIER.ColliderDesc.cuboid(90, 0.1, 90).setTranslation(0, -0.1, 0));
  for (const { center, half, yaw } of foundryColliders) {
    world.createCollider(RAPIER.ColliderDesc.cuboid(...half).setTranslation(...local(center).toArray())
      .setRotation(new Quaternion().setFromAxisAngle(axis, angle + yaw)));
  }
  world.step();
  const player = local([0, 1.3, 29]);
  const enc = new Encounter(player.toArray());
  const terrain = enemyTerrain({ world, rapier: RAPIER }, 0xffffffff, enc);
  assert.ok(terrain.clear(local([0, 1, -20]), player));
  assert.ok(!terrain.clear(local([0, 1, -8]), local([10, 1, -8])));
  const line = new FoundryLine(site);
  const actors = new Map(), retired = [];
  const frame = dt => {
    line.step(dt, enc, terrain, player, id => retired.push(id));
    for (const unit of line.units) {
      if (unit.fall) continue;
      const { object } = unit;
      if (!actors.has(unit)) {
        const p = new Vector3(...object.position);
        p.y = terrain.ground(p.x, p.z, p.y + 0.38, 1).y;
        const brain = new StalkerBrain(p, object.rotation[1], actors.size * 0.03, object.id, armedProfile(object.weapon));
        brain.departure = unit.exit;
        enc.hunters.add(brain);
        terrain.place(brain);
        actors.set(unit, brain);
      }
      actors.get(unit).update(dt, player, terrain);
    }
  };
  for (let i = 0; i < 20 * 30; i++) frame(1 / 30);
  assert.equal(actors.size, 12);
  for (const [unit, actor] of actors) {
    const p = actor.position.clone().sub(new Vector3(...site.position)).applyAxisAngle(axis, -angle);
    assert.ok(p.z > 0, unit.object.id + " stuck at " + p.toArray());
  }
  for (let i = 0; i < 60; i++) {
    const unit = [...line.units].find(u => !u.fall);
    enc.hunters.delete(actors.get(unit));
    unit.fall = {};
    enc.fallen.add(unit.fall);
    if (enc.fallen.size > 50) enc.fallen.delete([...enc.fallen][0]);
    for (let f = 0; f < 42; f++) frame(0.1);
    assert.ok(line.units.size <= 62 && enc.hunters.size <= 12);
  }
  assert.equal(retired.length, 10);
  assert.equal(enc.hunters.size, 12);
  assert.equal(demo.objects.filter(o => o.type === "enemy").length, 0);
  console.log("PASS foundry, yaw", angle, "clear gate, 12 live, 60 replacements and cleanup");
  world.free();
}
