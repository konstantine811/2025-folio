// node_modules/.bin/esbuild scripts/level-kit-pathfinding.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import RAPIER from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import { Encounter } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/level-combat.ts";
import { enemyTerrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-navigation.ts";
import { StalkerBrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/stalker-brain.ts";
import { EnemyBrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-brain.ts";
import { robotProfile } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/robot-rig.ts";

await RAPIER.init();
let slowest = 0;

function arena(build) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const box = (x, y, z, w, h, d) => world.createCollider(
    RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, y, z));
  box(0, -0.1, 0, 120, 0.2, 120);
  build(box);
  world.step();
  const encounter = new Encounter([0, 1.2, 0]);
  const terrain = enemyTerrain({ world, rapier: RAPIER }, 0xffffffff, encounter);
  const path = terrain.path;
  terrain.path = (...args) => {
    const t = performance.now();
    const result = path(...args);
    slowest = Math.max(slowest, performance.now() - t);
    return result;
  };
  function hunter(x, y, z, robot = true, yaw = Math.PI) {
    const actor = new StalkerBrain(new Vector3(x, y, z), yaw, encounter.hunters.size * 0.3, "H", robot ? robotProfile : undefined);
    encounter.hunters.add(actor);
    terrain.place(actor);
    actor.home.copy(actor.position);
    return actor;
  }
  return { world, encounter, terrain, hunter };
}

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

for (const fps of [10, 60]) {
  // The level in the report: two robots on a block stacked on a wider one.
  const { hunter, terrain, world } = arena(box => {
    box(0, 1, 0, 16, 2, 6);
    box(-2, 3.25, 0, 5, 2.5, 4);
  });
  const pack = [hunter(-2, 4.5, -1), hunter(-1.2, 4.5, 0.8)];
  const player = new Vector3(0, 1.2, -14);
  const leaps = new Set();
  let attacks = 0;
  for (let i = 0; i < fps * 10; i++) {
    for (const a of pack) {
      if (a.update(1 / fps, player, terrain)) attacks++;
      leaps.add(a.motion);
    }
  }
  assert.ok(leaps.has("Bound"), "jump off the block");
  assert.ok(pack.every(a => a.position.y < 0.05 && flat(a.position, player) < 3), "both reach the player on the ground");
  assert.ok(attacks > 0, "and attack");
  world.free();
}
console.log("PASS robots jump down from a stacked block to a player on the ground at 10/60 fps");

{
  // Too deep to leap at the player directly; drop to the closest floor first.
  const { hunter, terrain, world } = arena(box => box(0, 3, 0, 4, 6, 4));
  const a = hunter(0, 6, 0, false);
  const player = new Vector3(0, 1.2, 25);
  for (let i = 0; i < 60 * 8; i++) a.update(1 / 60, player, terrain);
  assert.ok(a.position.y < 0.05 && flat(a.position, player) < 4, "a 6 m drop on the way");
  world.free();
}
console.log("PASS hunter drops 6 m from a tower and keeps hunting");

{
  // A staircase of blocks, each within one leap, up to a 6 m roof.
  const { hunter, terrain, world } = arena(box => {
    box(10, 1, 0, 4, 2, 6);
    box(14, 2, 0, 4, 4, 6);
    box(18, 3, 0, 4, 6, 6);
  });
  const a = hunter(0, 0, 0, false, Math.PI / 2);
  const player = new Vector3(19, 7.2, 0);
  let top = 0;
  for (let i = 0; i < 60 * 14 && top < 5.9; i++) {
    a.update(1 / 60, player, terrain);
    top = Math.max(top, a.position.y);
  }
  assert.ok(top > 5.9, "climb the steps to the roof, got " + top.toFixed(2));
  world.free();
}
console.log("PASS hunter climbs a staircase of blocks to a 6 m roof");

{
  // A 30 m wall with one end open: far beyond the old 110-node local search.
  const { hunter, terrain, world } = arena(box => box(4, 2, 0, 30, 4, 0.6));
  const a = hunter(8, 0, -4, false, 0);
  const player = new Vector3(8, 1.2, 6);
  a.alert(player);
  let around = false;
  for (let i = 0; i < 60 * 16 && !around; i++) {
    a.update(1 / 60, player, terrain);
    around = a.position.z > 1 && flat(a.position, player) < 3;
  }
  assert.ok(around, "walk around the end of the wall");
  world.free();
}
console.log("PASS hunter walks around a 30 m wall");

{
  // Two doors. A packmate stands still in the near one, take the far one.
  const { hunter, terrain, world } = arena(box => {
    box(-7, 2, 0, 6, 4, 0.6);
    box(0.5, 2, 0, 5, 4, 0.6);
    box(7.5, 2, 0, 5, 4, 0.6);
  });
  const blocker = hunter(-3, 0, 0, false);
  const a = hunter(-3, 0, -6, false, 0);
  const player = new Vector3(-3, 1.2, 9);
  a.alert(player);
  let through = false;
  for (let i = 0; i < 60 * 14 && !through; i++) {
    a.update(1 / 60, player, terrain);
    assert.ok(flat(a.position, blocker.position) >= 1.18 - 1e-6, "no overlap with the packmate");
    through = a.position.z > 1;
  }
  assert.ok(through && a.position.x > 2, "go through the other door");
  world.free();
}
console.log("PASS hunter takes another door around a packmate standing in the way");

{
  // A pillar nobody can climb. Give up, patrol, and hunt again once the
  // player comes down.
  const { hunter, terrain, world } = arena(box => box(0, 4.5, 0, 3, 9, 3));
  const a = hunter(0, 0, -8, false, 0);
  const player = new Vector3(0, 10.2, 0);
  let gaveUp = -1;
  for (let i = 0; i < 60 * 12; i++) {
    a.update(1 / 60, player, terrain);
    if (gaveUp < 0 && a.patrolling) gaveUp = i / 60;
  }
  assert.ok(gaveUp > 3 && gaveUp < 9, "patrol after a few seconds, got " + gaveUp);
  assert.ok(!a.contact && a.patrolling, "ignore the player on the pillar");
  const patrolFrom = a.position.clone();
  let walked = 0;
  for (let i = 0; i < 60 * 8; i++) {
    a.update(1 / 60, player, terrain);
    walked = Math.max(walked, flat(a.position, patrolFrom));
  }
  assert.ok(walked > 1.5, "walk patrol legs");
  player.set(6, 1.2, -6);
  let hunting = false;
  for (let i = 0; i < 60 * 2 && !hunting; i++) {
    a.update(1 / 60, player, terrain);
    hunting = !a.patrolling && a.contact === "sight";
  }
  assert.ok(hunting, "hunt again when the player comes down");
  world.free();
}
console.log("PASS hunter gives up on an unreachable pillar, patrols, and resumes the hunt");

{
  // The guard's post is now walled in. After failing to get back for a
  // while, it adopts its current spot and patrols there.
  const { terrain, world } = arena(box => {
    box(0, 2, -4, 8, 4, 0.5);
    box(0, 2, 4, 8, 4, 0.5);
    box(-4, 2, 0, 0.5, 4, 8);
    box(4, 2, 0, 0.5, 4, 8);
  });
  const guard = new EnemyBrain(new Vector3(0, 0, -12), 0, 0.3);
  guard.home.set(0, 0, 0);
  const away = new Vector3(0, 1.2, 60);
  const modes = [];
  for (let i = 0; i < 60 * 16; i++) {
    guard.update(1 / 60, away, terrain, []);
    if (modes.at(-1) !== guard.mode) modes.push(guard.mode);
  }
  const outside = (p) => Math.abs(p.x) > 4.25 || Math.abs(p.z) > 4.25;
  assert.ok(modes.includes("return") && modes.lastIndexOf("patrol") > modes.indexOf("return"), "patrol after failing to return: " + modes);
  assert.ok(outside(guard.home) && outside(guard.position), "a new post outside the yard");
  world.free();
}
console.log("PASS guard gives up on an unreachable post and patrols where it is");

console.log(`INFO slowest path search ${slowest.toFixed(1)} ms`);
assert.ok(slowest < 60, "path searches stay bounded");
