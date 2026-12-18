// node_modules/.bin/esbuild scripts/level-kit-enemies.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import RAPIER from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import { EnemyBrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-brain.ts";
import { enemyTerrain, RADIUS } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-navigation.ts";
import { Encounter, hpAfterHit, MAX_HP, useVitals } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/level-combat.ts";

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

  // Only direct visual contact can produce a group alert. A nearby
  // listener behind the wall must not receive live updates or relay it.
  const scout = new EnemyBrain(new Vector3(4, 0, 12), Math.PI, 0.4);
  const listener = new EnemyBrain(new Vector3(0, 0, 13), Math.PI, 0.6);
  const far = new EnemyBrain(new Vector3(-12, 0, 13), Math.PI, 0.2);
  const patrol = new Set([scout, listener, far]);
  player.set(0, 1.2, 4);
  scout.update(1 / fps, player, false, terrain, patrol);
  assert.ok(scout.visible);
  assert.equal(listener.mode, "investigate");
  assert.equal(listener.contact, "ally");
  const report = listener.lastKnown.clone();
  player.x = 1;
  scout.update(1 / fps, player, false, terrain, patrol);
  assert.ok(!listener.update(1 / fps, player, false, terrain, patrol));
  assert.ok(!listener.visible && listener.lastKnown.equals(report));
  assert.equal(far.contact, null, "alert limited to the scout's neighbours");

  // Take real cover, hold it while reloading, emerge and resume firing
  // instead of oscillating between investigate and engage at the corner.
  player.set(3.5, 1.2, 4);
  for (const reload of [false, true]) {
    const hurt = new EnemyBrain(new Vector3(3.76, 0, 12), Math.PI, 0.15);
    tick(hurt);
    if (reload) hurt.reload = 0;
    else hurt.alert(player, true);
    let sheltered = 0, resumed = false;
    for (let i = 0; i < 5 * fps; i++) {
      const fire = tick(hurt);
      if (!i) {
        assert.equal(hurt.mode, "cover");
        const head = hurt.tactics.destination.clone().add(new Vector3(0, 1.91, 0));
        assert.ok(!terrain.clear(head, hurt.lastKnown), "solid obstacle between cover and target");
      }
      if (!hurt.visible && hurt.mode === "cover") sheltered++;
      if (hurt.reload >= 0) assert.equal(hurt.mode, "cover");
      if (fire) {
        assert.ok(hurt.visible && hurt.mode !== "cover" && hurt.reload < 0);
        resumed = true;
        break;
      }
    }
    assert.ok(sheltered > fps / 2 && resumed, "shelter and return to combat");
  }

  const team = [0, 1, 2].map(i => new EnemyBrain(new Vector3(10 + i * 2, 0, 2), 0, i / 3));
  player.set(12, 1.2, 12);
  for (let i = 0; i < fps * 1.2; i++) {
    for (const member of team) if (member.update(1 / fps, player, false, terrain, team)) member.fired();
  }
  assert.equal(team.filter(member => member.mode === "engage").length, 1);
  assert.deepEqual(team.filter(member => member.mode === "flank").map(m => m.tactics.flankSide).sort(), [-1, 1]);

  const solo = () => new EnemyBrain(new Vector3(12, 0, 2), 0, 0.35);
  const exposed = solo();
  tick(exposed);
  exposed.alert(player, true);
  tick(exposed);
  assert.equal(exposed.mode, "retreat", "retreat in the open instead of using imaginary cover");

  const blocked = solo();
  for (let i = 0; i < fps; i++) tick(blocked);
  blocked.blocked();
  assert.ok(!tick(blocked));
  assert.equal(blocked.mode, "flank", "a blocked muzzle prompts a new firing angle");

  const stationary = solo(), approaching = solo();
  let backedOffAt = 0, circled = false;
  for (let i = 0; i < 2.5 * fps; i++) {
    player.z = 12;
    if (tick(stationary)) stationary.fired();
    if (stationary.mode === "flank") circled = true;
    player.z = 20 - 4 * i / fps;
    if (tick(approaching)) approaching.fired();
    if (approaching.mode === "retreat" && !backedOffAt) {
      backedOffAt = Math.hypot(player.x - approaching.position.x, player.z - approaching.position.z);
    }
  }
  assert.ok(circled && stationary.tactics.habits.stationary > 0.5);
  assert.ok(backedOffAt > 5.4 && approaching.tactics.habits.rush > 0.5, "retreat earlier against a charge");
  const learned = approaching.tactics.habits.rush;
  player.z = -50;
  for (let i = 0; i < fps; i++) tick(approaching);
  assert.equal(approaching.tactics.habits.rush, learned, "no learning through obstacles");
  assert.equal(solo().tactics.habits.rush, 0, "observations belong to this guard alone");
  console.log("PASS Enemy cover, alerts, flanks and adaptive movement at", fps, "fps");
}
const encounter = new Encounter([0, 1.3, 4]);
const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(5, 2, -2).setLinvel(3, 0, 1));
let guardHp = MAX_HP;
assert.equal(guardHp, 100);
for (let hits = 1; hits <= 10; hits++) {
  guardHp = hpAfterHit(guardHp);
  encounter.hit(body);
  assert.equal(guardHp, 100 - hits * 10);
  assert.equal(useVitals.getState().hp, guardHp, `equal health after hit ${hits}`);
}
assert.equal(hpAfterHit(guardHp), 0, "health cannot become negative");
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
console.log("PASS equal player and guard damage and return to PlayerStart");
