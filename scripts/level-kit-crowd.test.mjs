// node_modules/.bin/esbuild scripts/level-kit-crowd.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import RAPIER from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import { Encounter } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/level-combat.ts";
import { enemyTerrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-navigation.ts";
import { StalkerBrain, STALKER_PROFILE, resized } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/stalker-brain.ts";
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

// Those who come down off the backs of others may overlap until all have made room.
const climbed = new WeakMap();
function checkSpacing(actors, now = 0) {
  for (const a of actors) if (a.climbing) climbed.set(a, now);
  const settling = a => actors.some(b => now - (climbed.get(b) ?? -Infinity) < 1.5 && Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z) < 2.6);
  for (let i = 0; i < actors.length; i++) for (let j = i + 1; j < actors.length; j++) {
    const a = actors[i], b = actors[j];
    if (a.climbing || b.climbing) continue;
    const min = (a instanceof StalkerBrain ? 0.59 : 0.42) + (b instanceof StalkerBrain ? 0.59 : 0.42);
    const gap = Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z);
    assert.ok(gap >= min - 1e-3 || settling(a), `body spacing ${gap} < ${min}`);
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
  for (let f = 0; f < fps * 3.5; f++) {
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
    checkSpacing(pack, i / fps);
  }
  assert.ok(attacks > 0 && actions.has("Bound") && actions.has("Pounce"), "a crowd can still hunt");
}

// The capsule stays in place while the shoulders stoop and then move out from
// under a climber. Only the skinned contacts should carry it.
{
  const { hunter, terrain } = create();
  const player = new Vector3(-10, 1.2, 0);
  const a = hunter(-10, -2), support = hunter(-10, -.75), third = hunter(-14, -2);
  a.handholds = [new Vector3()];
  const shoulder = new Vector3(-10, 1.52, -1.95);
  support.handholds = [shoulder];
  third.handholds = [new Vector3(-14, 1.7, -2)];
  a.motion = "Climb";
  const layer = a.supports;
  assert(layer.start(a, player, terrain, .5));
  const still = { ...terrain, step: (p, _x, _z, out) => !!out.copy(p) };
  const tick = () => layer.step(a, player, still, 1 / 60);
  for (let i = 0; i < 80; i++) tick();
  assert.equal(layer.air, shoulder.y);
  shoulder.y -= .5;
  for (let i = 0; i < 40; i++) tick();
  assert.equal(layer.air, shoulder.y, "follow the moving shoulder with no change to the capsule");
  assert(layer.contacts.includes(shoulder));
  support.down = true;
  tick();
  assert(layer.falling && !layer.contacts.length && layer.air < shoulder.y, "the support was knocked down");
}

// Round a player who stands still everybody attacks, climbs over the others or
// looks for a way in. Dummies on shorter legs stand closer together.
for (const [size, count] of [[1, 5], [1, 9], [0.69, 9], [0.69, 14]]) for (const fps of [30, 60]) {
  const { encounter, terrain } = create();
  const player = new Vector3(-10, 1.2, 0), upper = { chest: new Vector3(-10, 1.35, 0), head: new Vector3(-10, 1.65, 0) };
  const pack = Array.from({ length: count }, (_, i) => {
    const a = new StalkerBrain(new Vector3(-10 + 6 * Math.cos(i * 2.4), 0, 6 * Math.sin(i * 2.4)), 0, i / count, "", resized(STALKER_PROFILE, size));
    encounter.hunters.add(a);
    terrain.place(a);
    return a;
  });
  const wait = new Map(), attackers = new Set();
  let idle = 0, longest = 0, top = 0, climbs = 0;
  for (let i = 0; i < 16 * fps; i++) for (const a of pack) {
    const x = a.position.x, z = a.position.z, y = a.position.y;
    if (a.update(1 / fps, player, terrain, upper)) attackers.add(a);
    assert.ok(Math.abs(a.position.y - y) < 0.35 || a.motion === "Pounce" || a.motion === "Bound", "no jump in height");
    assert.ok(a.climbing || a.leaping || a.position.y < 0.01, "nobody hangs in the air");
    top = Math.max(top, a.supports?.air ?? 0);
    assert.ok(a.pitch > -0.7 && a.pitch < 1.25, "a body on the slope of the heap leans " + a.pitch);
    if (i < 5 * fps) continue;
    assert.ok(Math.hypot(a.position.x - player.x, a.position.z - player.z) > 0.55 * a.reach, "never on top of the player");
    const still = a.motion === "Idle" && Math.hypot(a.position.x - x, a.position.z - z) * fps < 0.4;
    wait.set(a, still ? (wait.get(a) ?? 0) + 1 / fps : 0);
    longest = Math.max(longest, wait.get(a));
    idle += still; climbs += a.climbing;
  }
  const share = idle / (11 * fps * count);
  assert.ok(share < 0.15 && longest < 1.5, `${count} of ${size}: idle ${share}, longest ${longest}`);
  assert.ok(attackers.size > count / 2, `only ${attackers.size} of ${count} attack`);
  if (count >= 9) assert.ok(climbs > 0 && top > 1.7 * size, "a wave over the backs " + top);
  // Thrown off the heap, it lies on the floor and carries nobody up there.
  const thrown = pack.find(a => a.climbing && a.supports.air > a.size);
  if (thrown) {
    thrown.down = true;
    assert.ok(!thrown.climbing && !thrown.supports && !thrown.pitch && Math.abs(thrown.position.y) < 0.01, "a body on the floor is out of the heap");
    thrown.down = false;
  }
  // Shot on top, it comes down and fights on.
  const high = pack.find(a => a.climbing);
  if (high) {
    high.loseGrip();
    for (let i = 0; i < fps * 1.2 && high.climbing; i++) high.update(1 / fps, player, terrain, upper);
    assert.ok(!high.climbing && high.position.y < 0.01, "slips down when shot");
  }
  console.log("pack", size, count, fps, "idle", share.toFixed(2), "longest", longest.toFixed(2), "attackers", attackers.size, "top", top.toFixed(2));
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
