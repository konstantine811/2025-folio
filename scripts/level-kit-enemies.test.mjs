// node_modules/.bin/esbuild scripts/level-kit-enemies.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import RAPIER from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import { EnemyBrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-brain.ts";
import { enemyTerrain, RADIUS } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-navigation.ts";
import { Encounter, useVitals } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/level-combat.ts";

await RAPIER.init();
const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
const box = (x, y, z, width, height, depth) => world.createCollider(
  RAPIER.ColliderDesc.cuboid(width / 2, height / 2, depth / 2).setTranslation(x, y, z));
box(0, -0.1, 0, 60, 0.2, 60);
box(0, 1.5, 10, 5, 3, 0.7);
box(7, 0.12, 0, 1, 0.24, 3);
world.step();
const terrain = enemyTerrain({ world, rapier: RAPIER }, 0xffffffff);
const temp = new Vector3();
assert.ok(!terrain.step(new Vector3(29.9, 0, 0), 0.4, 0, temp), "cliff");
assert.ok(terrain.step(new Vector3(6.2, 0, 0), 0.5, 0, temp) && Math.abs(temp.y - 0.24) < 0.01, "low step");

for (const fps of [15, 60, 120]) {
  const player = new Vector3(0, 1.2, 4);
  const start = new Vector3(0, 0, 15);
  const guard = new EnemyBrain(start, Math.PI, 0.25);
  const tick = (agent, shot = false) => agent.update(1 / fps, player, shot, terrain, []);
  for (let i = 0; i < fps; i++) {
    assert.ok(!tick(guard));
    assert.ok(!guard.visible && !guard.aiming, "cannot see through wall");
  }
  assert.ok(!tick(guard, true));
  assert.equal(guard.mode, "investigate");
  let shot = false;
  for (let i = 0; i < fps * 5; i++) {
    const fire = tick(guard);
    const { x, z } = guard.position;
    assert.ok(Math.abs(x) > 2.5 + RADIUS - 0.01 || Math.abs(z - 10) > 0.35, "body clears wall");
    if (fire) {
      assert.ok(guard.visible && terrain.clear(guard.eye, guard.lastKnown));
      shot = true;
      break;
    }
  }
  assert.ok(shot, "found a way round the wall before firing");
  const seen = guard.lastKnown.clone();
  player.set(0, 1.2, -50);
  assert.ok(!tick(guard) && !guard.visible && !guard.aiming, "lost sight stops fire");
  assert.ok(guard.lastKnown.equals(seen), "no tracking through cover");

  const investigator = new EnemyBrain(start, Math.PI, 0.35);
  player.set(0, 1.2, 4);
  tick(investigator, true);
  player.set(0, 1.2, -50);
  const modes = new Set();
  for (let i = 0; i < fps * 20; i++) {
    assert.ok(!tick(investigator));
    modes.add(investigator.mode);
  }
  for (const mode of ["investigate", "search", "return", "guard", "patrol"]) assert.ok(modes.has(mode), mode);
  const watcher = new EnemyBrain(new Vector3(12, 0, 0), 0, 0.7);
  player.set(12, 1.2, -8);
  assert.ok(!tick(watcher) && !watcher.visible, "behind the guard");
  player.z = 9;
  assert.ok(!tick(watcher) && watcher.visible, "reaction time before first shot");
  let shots = 0, reloading = 0;
  for (let i = 0; i < fps * 37; i++) {
    if (tick(watcher)) {
      assert.ok(watcher.aiming && watcher.reload < 0);
      watcher.fired();
      shots++;
    }
    if (watcher.reload >= 0) {
      assert.equal(shots, 30);
      reloading++;
    }
  }
  assert.ok(shots > 30 && reloading > 2.5 * fps, "automatic reload and return to firing");
  console.log("PASS Enemy perception, path, memory, patrol, firing and reload at", fps, "fps");
}
const encounter = new Encounter([0, 1.3, 4]);
const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(5, 2, -2).setLinvel(3, 0, 1));
for (let i = 0; i < 10; i++) encounter.hit(body);
assert.equal(useVitals.getState().hp, 0);
encounter.update(0.9);
assert.ok(new Vector3().copy(body.translation()).distanceTo(new Vector3(0, 1.3, 4)) < 0.001);
assert.equal(body.linvel().x, 0);
encounter.hit(body);
assert.equal(useVitals.getState().hp, 100, "temporary protection");
encounter.update(3.1);
encounter.hit(body);
assert.equal(useVitals.getState().hp, 90);
encounter.reset();
assert.equal(useVitals.getState().hp, 100, "clean Play session");
world.free();
console.log("PASS player damage and return to PlayerStart");
