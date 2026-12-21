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
box(12, 2.25, 3, 15, 4.5, 6);
world.step();
const create = () => {
  const encounter = new Encounter([0, 1.2, 0]);
  const terrain = enemyTerrain({ world, rapier: RAPIER }, 0xffffffff, encounter);
  function hunter(x, z, y = 0, yaw = 0) {
    const actor = new StalkerBrain(new Vector3(x, y, z), yaw, encounter.hunters.size * 0.07);
    encounter.hunters.add(actor);
    terrain.place(actor);
    actor.home.copy(actor.position);
    return actor;
  }
  function guard(x, z, y = 0) {
    const actor = new EnemyBrain(new Vector3(x, y, z), 0, 0.24);
    encounter.guards.add(actor);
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
  const player = new Vector3(12, 5.7, 1);
  for (let i = 0; i < fps * 11; i++) {
    for (const a of pack) {
      a.update(1 / fps, player, terrain);
      assert.ok(a.position.z <= -0.35, "no sidestep into the platform");
    }
    checkSpacing(pack);
    if (i === fps * 4.5) {
      assert.ok(pack[1].position.z > -1, "the second hunter found a place beside the first");
      assert.ok(pack.every(a => a.motion === "Idle"), "no alternating steps against the wall");
    }
  }
  assert.ok(pack.every(a => a.patrolling && !a.contact), "give up on an unreachable ledge and patrol");
}

{
  const wall = box(-10, 2.1, -2, 4, 4.2, 0.3);
  world.step();
  const { hunter, terrain, encounter } = create();
  const spotter = hunter(-6, -1), follower = hunter(-10, -4);
  const player = new Vector3(-10, 1.2, 0);
  spotter.update(0.02, player, terrain);
  follower.update(0.02, player, terrain);
  assert.equal(spotter.contact, "sight");
  assert.equal(follower.visible, false);
  assert.equal(follower.contact, "ally");
  assert.ok(follower.lastKnown.equals(player));
  encounter.hunters.delete(spotter);
  player.x += 0.4;
  follower.update(0.1, player, terrain);
  assert.equal(follower.contact, "memory");
  assert.equal(follower.lastKnown.x, -10, "a report cannot track a hidden player");
  world.removeCollider(wall, true);
}

for (const fps of [10, 60, 120]) {
  const shelf = box(-10, 1.25, 1.5, 3, 2.5, 8);
  world.step();
  const { hunter, terrain, encounter } = create();
  const pack = [[0, -4], [-0.7, -6], [1, -6], [2, -5], [2, 1], [2.2, -1], [-2.1, 0], [-2.3, 1.5]]
    .map(([x, z]) => hunter(x - 10, z));
  const player = new Vector3(-10, 3.7, 0);
  const attackers = new Set();
  for (let f = 0; f < fps * 3; f++) {
    for (const a of pack) {
      if (a.update(1 / fps, player, terrain)) {
        assert.ok(Math.abs(a.position.y - 2.5) < 1e-4, "no hits through the platform");
        attackers.add(a);
      }
      if (!f) assert.ok(a.visible, "spot the player above the lip");
      if (f > fps * 2 && a.position.y < 0.1) assert.equal(a.motion, "Idle", "no shuffling under a full ledge");
    }
    checkSpacing(pack);
  }
  assert.ok(attackers.size >= 2, "land on different sides of the player and attack");
  assert.ok(pack.some(a => a.waitingForLanding), "wait for a safe opening");
  for (const a of attackers) encounter.hunters.delete(a);
  const waiting = [...encounter.hunters];
  let replaced = false;
  for (let f = 0; f < fps * 2; f++) {
    for (const a of waiting) if (a.update(1 / fps, player, terrain)) replaced = true;
    checkSpacing(waiting);
  }
  assert.ok(replaced, "resume the hunt when a landing opens up");
  world.removeCollider(shelf, true);
}

{
  const shelf = box(-10, 1.6, 0, 2, 3.2, 5);
  world.step();
  const { hunter, terrain } = create();
  const a = hunter(-10, -5);
  const player = new Vector3(-10, 4.4, -1.85);
  let sidestepped = false;
  for (let f = 0; f < 180; f++) {
    a.update(1 / 60, player, terrain);
    if (a.position.y < 0.1 && Math.abs(a.position.x + 10) > 1) sidestepped = true;
    assert.ok(Math.hypot(a.position.x - player.x, a.position.z - player.z) > 0.94, "avoid jumping through the player");
  }
  assert.ok(sidestepped && a.position.y > 3.19, "approach a defended edge from the side");
  world.removeCollider(shelf, true);
}

{
  const shelf = box(-10, 1.25, 0, 1.1, 2.5, 5);
  world.step();
  const { hunter, terrain } = create();
  const a = hunter(-13, -4);
  const player = new Vector3(-10, 3.7, 0);
  for (let i = 0; i < 120; i++) a.update(1 / 60, player, terrain);
  assert.ok(Math.abs(a.position.y - 2.5) < 1e-4, "land lengthwise on a narrow block");
  player.set(-10, 1.2, -6);
  for (let i = 0; i < 180; i++) a.update(1 / 60, player, terrain);
  assert.ok(Math.abs(a.position.y) < 1e-4 && a.position.z < -4, "follow the player down");
  const roof = box(-10, 5.5, 0, 10, 0.2, 12);
  world.step();
  const other = hunter(-10, -2.91);
  player.set(-10, 3.7, 1.6);
  for (let i = 0; i < 60; i++) {
    other.update(1 / 60, player, terrain);
    assert.ok(other.visible, "look above a lip that blocks the lower sight line");
    assert.notEqual(other.motion, "Bound", "a low ceiling blocks the climb");
  }
  world.removeCollider(roof, true);
  world.removeCollider(shelf, true);
}

{
  const { hunter, terrain } = create();
  const a = hunter(0, -2.8), b = hunter(0, 0);
  const player = new Vector3(0, 1.2, 4);
  for (let i = 0; i < 60; i++) {
    a.update(1 / 60, player, terrain);
    if (i === 2) assert.ok(Math.abs(a.position.x) > 0.01 && a.position.z < -2.6, "steer during the first push");
    checkSpacing([a, b]);
  }
  assert.ok(a.position.z > 1, "pass the stationary hunter");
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
      } else a.update(1 / fps, player, terrain, encounter.guards);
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
  for (let i = 0; i < 60 && lead.motion !== "Pounce"; i++) lead.update(1 / 60, player, terrain);
  assert.equal(lead.motion, "Pounce");
  assert.ok(!terrain.leapClear(crossing, goal), "crossing arcs cannot be booked at the same time");
  assert.ok(!terrain.leapClear(crossing, lead.jumpTarget), "landing already taken");
  terrain.advance(walker, 0, 0.45, step);
  assert.ok(step.z <= -1.01 + 1e-6, "guard gives way to the landing");
  encounter.hunters.delete(lead);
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
console.log("PASS Pack sightings, steering, platform pursuit, ledge queues, mixed pursuits, crossing leaps, deaths and stacked starts");
