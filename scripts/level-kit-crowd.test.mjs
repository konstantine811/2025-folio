// node_modules/.bin/esbuild scripts/level-kit-crowd.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import RAPIER from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import { Encounter } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/level-combat.ts";
import { enemyTerrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-navigation.ts";
import { StalkerBrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/stalker-brain.ts";
import { EnemyBrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-brain.ts";

await RAPIER.init();
const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
const box = (x, y, z, w, h, d) => world.createCollider(
  RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, y, z));
box(0, -0.1, 0, 60, 0.2, 60);
box(12, 1.25, 3, 15, 2.5, 6);
world.step();
const create = () => {
  const encounter = new Encounter([0, 1.2, 0]);
  const terrain = enemyTerrain({ world, rapier: RAPIER }, 0xffffffff, encounter);
  function hunter(x, z, y = 0, yaw = 0) {
    const actor = new StalkerBrain(new Vector3(x, y, z), yaw, encounter.stalkers.size * 0.07);
    encounter.stalkers.add(actor);
    terrain.place(actor);
    actor.home.copy(actor.position);
    return actor;
  }
  function guard(x, z, y = 0) {
    const actor = new EnemyBrain(new Vector3(x, y, z), 0, 0.24);
    encounter.living.add(actor);
    terrain.place(actor);
    actor.home.copy(actor.position);
    return actor;
  }
  return { encounter, terrain, hunter, guard };
};

function checkSpacing(actors) {
  for (let i = 0; i < actors.length; i++) for (let j = i + 1; j < actors.length; j++) {
    const a = actors[i], b = actors[j];
    const min = (a instanceof StalkerBrain ? 0.59 : 0.42) + (b instanceof StalkerBrain ? 0.59 : 0.42);
    const gap = Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z);
    assert.ok(gap >= min - 1e-6, `body spacing ${gap} < ${min}`);
  }
}

for (const fps of [10, 60, 120]) {
  // Three hunters in single file see a player on an inaccessible ledge.
  const { hunter, terrain } = create();
  const pack = [hunter(12, -5), hunter(12, -7), hunter(12, -9)];
  const player = new Vector3(12, 3.7, 1);
  for (let i = 0; i < fps * 11; i++) {
    for (const a of pack) {
      a.update(1 / fps, player, terrain);
      assert.ok(a.position.z <= -0.35, "no sidestep into the platform");
    }
    checkSpacing(pack);
  }
  assert.ok(pack[1].position.z > -1, "the second hunter found a place beside the first");
  assert.ok(pack.every(a => a.motion === "Idle"), "no alternating steps against the wall");
}

for (const fps of [10, 60, 120]) {
  const { encounter, hunter, guard, terrain } = create();
  const pack = [hunter(-10, -9), hunter(-10, -11), hunter(-12, -8), hunter(-8, -8),
    hunter(-6, -12), hunter(-13, -13), guard(-9, -9), guard(-12, -10)];
  const player = new Vector3(-10, 1.2, 0);
  const actions = new Set();
  let attacks = 0;
  for (let i = 0; i < 12 * fps; i++) {
    for (const a of pack) {
      if (a instanceof StalkerBrain) {
        if (a.update(1 / fps, player, terrain)) attacks++;
        actions.add(a.motion);
      } else a.update(1 / fps, player, terrain, encounter.living);
    }
    checkSpacing(pack);
  }
  assert.ok(attacks > 0 && actions.has("Bound") && actions.has("Pounce"), "a crowd can still hunt");
}

{
  const { encounter, terrain, guard, hunter } = create();
  const lead = hunter(-12, 0, 0, Math.PI / 2);
  const crossing = hunter(-9, -3);
  const walker = guard(-7, -1.1);
  const goal = new Vector3(-9, 0, 3);
  const step = new Vector3();
  assert.ok(terrain.leapClear(crossing, goal));
  const player = new Vector3(-2, 1.2, 0);
  for (let i = 0; i < 60 && lead.motion !== "Bound"; i++) lead.update(1 / 60, player, terrain);
  assert.equal(lead.motion, "Bound");
  assert.ok(!terrain.leapClear(crossing, goal), "crossing arcs cannot be booked at the same time");
  assert.ok(!terrain.leapClear(crossing, lead.jumpTarget), "landing already taken");
  terrain.advance(walker, 0, 0.45, step);
  assert.ok(step.z <= -1.01 + 1e-6, "guard gives way to the landing");
  encounter.stalkers.delete(lead);
  assert.ok(terrain.leapClear(crossing, goal), "death immediately frees the path");
  terrain.advance(walker, 0, 0.45, step);
  assert.ok(step.z > -0.7);
}

{
  const { terrain, guard, hunter } = create();
  const group = [hunter(0, 0), hunter(0, 0), guard(0, 0), guard(0, 0)];
  checkSpacing(group);
  const above = hunter(0, 0, 4);
  assert.ok(above.position.equals(new Vector3(0, 4, 0)), "independent floors");
  const out = new Vector3();
  assert.equal(terrain.advance(above, 0.08, 0, out), false, "no floor under a step");
}

world.free();
console.log("PASS Crowd clearance, ledge queues, mixed pursuits, crossing leaps, deaths and stacked starts");
