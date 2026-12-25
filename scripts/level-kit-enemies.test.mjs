// node_modules/.bin/esbuild scripts/level-kit-enemies.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import RAPIER from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import { EnemyBrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-brain.ts";
import { EnemyExperience } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-learning.ts";
import { enemyTerrain, RADIUS } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-navigation.ts";
import { Encounter, hpAfterHit, MAX_HP, RESPAWN_DELAY, useVitals } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/level-combat.ts";

await RAPIER.init();
const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
const box = (x, y, z, width, height, depth) => world.createCollider(
  RAPIER.ColliderDesc.cuboid(width / 2, height / 2, depth / 2).setTranslation(x, y, z));
box(0, -0.1, 0, 60, 0.2, 60);
box(0, 1.5, 10, 5, 3, 0.7);
box(-16, 0.825, 5.5, 14, 1.65, 1.4);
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
  const tick = (agent, shot = false) => {
    if (shot) agent.playerShot(player, new Vector3(0, 1, 10));
    return agent.update(1 / fps, player, terrain, []);
  };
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

  const behindFence = new Vector3(-16, 1.2, 4);
  const upper = { chest: new Vector3(-16, 1.85, 4), head: new Vector3(-16, 2.22, 4) };
  const observer = new EnemyBrain(new Vector3(-16, 0, 13), Math.PI, 0.25);
  const look = () => observer.update(1 / fps, behindFence, terrain, [], upper);
  assert.ok(!look() && observer.visible, "see over a low wall before firing");
  const torso = behindFence.clone().add(new Vector3(0, 0.18, 0));
  assert.ok(!terrain.clear(observer.eye, torso), "the centre ray hits the fence");
  assert.ok(observer.lastKnown.equals(upper.chest), "aim at exposed chest");
  observer.blocked();
  look();
  assert.ok(observer.lastKnown.equals(upper.head), "raise aim if a lower muzzle path is obstructed");
  upper.chest.y = 1.3;
  upper.head.y = 1.82;
  let ready = false;
  for (let i = 0; i < fps * 1.5; i++) {
    if (look()) ready = true;
    assert.ok(observer.visible && observer.lastKnown.equals(upper.head), "only head exposed");
  }
  assert.ok(ready && terrain.clear(observer.eye, observer.lastKnown));
  const lastVisible = observer.lastKnown.clone();
  upper.head.y = 1.5;
  assert.ok(!look() && !observer.visible && !observer.aiming, "fully concealed pose stops fire");
  assert.ok(observer.lastKnown.equals(lastVisible), "memory never follows a hidden bone");
  console.log("PASS Enemy partial cover and aim at", fps, "fps");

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
  scout.update(1 / fps, player, terrain, patrol);
  assert.ok(scout.visible);
  assert.equal(listener.mode, "investigate");
  assert.equal(listener.contact, "ally");
  const report = listener.lastKnown.clone();
  player.x = 1;
  scout.update(1 / fps, player, terrain, patrol);
  assert.ok(!listener.update(1 / fps, player, terrain, patrol));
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
    for (const member of team) if (member.update(1 / fps, player, terrain, team)) member.fired();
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

  player.set(12, 1.2, 12);
  const dodger = solo();
  tick(dodger);
  const from = new Vector3(12.7, 1.5, 12);
  const past = new Vector3(12.7, 1.5, -3);
  dodger.playerShot(from, new Vector3(12.7, 1.5, 6));
  dodger.playerShot(from, new Vector3(12.7, 5.5, -3));
  dodger.playerShot(from, new Vector3(20, 1.5, 2));
  assert.ok(!dodger.tactics.underFire, "short, high and distant rounds don't trigger dodges");
  dodger.playerShot(from, past);
  assert.ok(dodger.tactics.underFire);
  let dodges = 0, reactedAt = 0, beforeStep = 0;
  for (let i = 1; i <= fps * 1.8; i++) {
    if (i % Math.round(fps / 8) === 0) dodger.playerShot(from, past);
    const wasDodging = dodger.mode === "evade";
    const x = dodger.position.x;
    const fire = tick(dodger);
    if (dodger.mode !== "evade") continue;
    if (!wasDodging) {
      dodges++;
      reactedAt = i / fps;
      beforeStep = x;
    }
    assert.ok(!fire, "no firing mid-dodge");
    assert.ok(dodger.tactics.destination.x < beforeStep, "moves away from the round");
    assert.ok(dodger.velocity.length() <= 4.701, "no teleporting");
  }
  assert.equal(dodges, 1, "a burst cannot chain dodges");
  assert.ok(reactedAt > 0.2 && reactedAt < 0.4, "human reaction delay");

  const nearWall = new EnemyBrain(new Vector3(3.76, 0, 12), Math.PI, 0.15);
  player.set(3.5, 1.2, 4);
  tick(nearWall);
  nearWall.playerShot(new Vector3(4.4, 1.5, 4), new Vector3(4.4, 1.5, 17));
  let hid = false;
  for (let i = 0; i < 2 * fps; i++) {
    const fire = tick(nearWall);
    if (nearWall.mode === "cover" && !nearWall.visible) {
      assert.ok(!fire && !terrain.clear(nearWall.eye, nearWall.lastKnown));
      hid = true;
    }
  }
  assert.ok(hid, "near miss prompts shelter even without damage");

  const ambush = new EnemyExperience();
  const watch = new EnemyBrain(new Vector3(3.76, 0, 12), Math.PI, 0.15, "watch", ambush);
  tick(watch);
  watch.fired();
  for (let i = 0; i < fps && watch.visible; i++) {
    player.x -= 6 / fps;
    tick(watch);
  }
  assert.ok(!watch.visible && ambush.hides > 0, "observed player retreat behind a wall");
  ambush.response(2, "hide");
  ambush.response(4, "hide");
  const afterBurst = style => {
    const member = new EnemyBrain(new Vector3(3.76, 0, 12), Math.PI, 0.15, "watch", style);
    player.set(3.5, 1.2, 4);
    let fired = 0;
    for (let i = 0; i < 2.6 * fps; i++) {
      if (tick(member)) {
        member.fired();
        fired++;
      }
      if (member.mode === "cover") {
        assert.equal(fired, 3, "finish the opening burst first");
        return true;
      }
    }
    return false;
  };
  assert.ok(!afterBurst() && afterBurst(ambush), "copy a learned return to safety between bursts");

  const pursuit = solo();
  let closedIn = false;
  for (let i = 0; i < 2 * fps; i++) {
    player.set(12 + i / fps * 1.8, 1.2, 13 + i / fps * 3.2);
    tick(pursuit);
    if (pursuit.mode === "advance" && pursuit.predicting) {
      assert.ok(pursuit.intercept.x > pursuit.lastKnown.x);
      assert.ok(pursuit.lastKnown.x === player.x, "prediction cannot replace the target");
      if (pursuit.position.distanceTo(player) < 17) closedIn = true;
    }
  }
  assert.ok(closedIn && pursuit.tactics.habits.fleeing > 0.4, "intercept a fleeing player earlier");
  const sighting = pursuit.lastKnown.clone();
  player.set(-50, 1.2, 0);
  tick(pursuit);
  const guess = pursuit.intercept.clone();
  assert.ok(guess.x > sighting.x && guess.distanceTo(sighting) < 5);
  let checkedExit = false;
  for (let i = 0; i < 5 * fps; i++) {
    player.z = 8 * Math.sin(i / fps);
    assert.ok(!tick(pursuit));
    assert.ok(pursuit.lastKnown.equals(sighting) && pursuit.intercept.equals(guess));
    if (pursuit.mode === "investigate" && pursuit.predicting) checkedExit = true;
  }
  assert.ok(checkedExit, "check a bounded guess after losing sight, never track hidden movement");

  const runner = solo();
  let sprintTime = 0, recovered = false;
  for (let i = 0; i < 4 * fps; i++) {
    player.set(12, 1.2, 11 + 6.4 * i / fps);
    tick(runner);
    if (runner.velocity.length() > 6.4) sprintTime += 1 / fps;
    else if (sprintTime > 1 && runner.velocity.length() < 5) recovered = true;
  }
  assert.ok(sprintTime > 1.5 && sprintTime < 2.6 && recovered, "a short sprint closes the gap, then the guard recovers");

  // Learn from actual player movement after each opening shot. A fresh
  // guard with the same initiative should copy the learned side in a tie.
  const experience = new EnemyExperience();
  const teacher = new EnemyBrain(new Vector3(12, 0, 2), 0, 0.35, "observer", experience);
  let lastShot = -10, lastBurst = -10;
  for (let i = 0; i < 10 * fps; i++) {
    const now = i / fps;
    const since = now - lastBurst;
    player.set(12 - 2 * Math.max(0, Math.min(1, since * 2, 3 - since * 2)), 1.2, 12);
    if (tick(teacher)) {
      if (now - lastShot > 0.6) lastBurst = now;
      lastShot = now;
      teacher.fired();
    }
  }
  assert.ok(experience.dodges > 0.4 && experience.preferredSide === 1, "learn repeated left steps");
  const dodgeDirection = model => {
    const actor = new EnemyBrain(new Vector3(12, 0, 2), 0, 0.35, "learner", model);
    player.set(12, 1.2, 12);
    tick(actor);
    actor.playerShot(player, new Vector3(12, 1.2, -3));
    for (let i = 0; i < fps / 2; i++) {
      tick(actor);
      if (actor.mode === "evade") return Math.sign(actor.tactics.destination.x - actor.position.x);
    }
  };
  assert.equal(dodgeDirection(), -1);
  assert.equal(dodgeDirection(experience), 1, "copy learned sidestep in the same situation");
  console.log("PASS Enemy near misses, evasion, shelter, prediction and imitation at", fps, "fps");
}
const spawn = [0, 1.3, 4];
const squad = new Encounter(spawn);
const shooter = new Vector3(12, 1.3, 12);
const rayEnd = new Vector3(12, 1.3, -2);
for (const x of [10, 12, 14]) squad.guards.add(new EnemyBrain(new Vector3(x, 0, 2), 0, 0.2, "guard", squad.experience));
squad.playerShot(shooter, rayEnd);
assert.ok(!squad.experience.hasData, "a sound alone does not teach the squad a firing pattern");
for (const member of squad.guards) member.update(1 / 60, shooter, terrain, squad.guards);
squad.playerShot(shooter, rayEnd);
assert.equal(squad.experience.bursts, 0, "one shot seen by three guards remains one shot");
assert.equal([...squad.guards].filter(m => m.tactics.underFire).length, 1, "only the guard on the path takes evasive action");
for (let i = 0; i < 6; i++) {
  squad.update(0.13);
  squad.playerShot(shooter, rayEnd);
}
assert.ok(squad.experience.bursts > 0.5, "learn burst fire");
for (let i = 0; i < 15; i++) {
  squad.update(1.5);
  squad.playerShot(shooter, rayEnd);
}
assert.ok(squad.experience.bursts < 0.1, "recent single shots outweigh the earlier burst");
console.log("PASS shared enemy learning, local threats and adapting to a change of style");

const custom = new Encounter(spawn, 35);
assert.equal(custom.enemyHealth, 35);
let remaining = custom.enemyHealth;
for (const hp of [25, 15, 5, 0]) {
  remaining = hpAfterHit(remaining);
  assert.equal(remaining, hp);
}
assert.equal(custom.enemyHealth, 35, "damage does not change the next guard's starting HP");
assert.equal(useVitals.getState().hp, MAX_HP, "custom enemy HP leaves the player unchanged");
assert.equal(new Encounter(spawn, 250).enemyHealth, 250, "guards can be tougher than the player");
assert.equal(new Encounter(spawn, 0).enemyHealth, 1);
assert.equal(new Encounter(spawn, 2.7).enemyHealth, 3);
assert.equal(new Encounter(spawn, NaN).enemyHealth, MAX_HP);
assert.equal(new Encounter(spawn, "invalid").enemyHealth, MAX_HP);
console.log("PASS level-wide enemy health and independent player health");

const encounter = new Encounter(spawn);
const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(5, 2, -2).setLinvel(3, 0, 1));
let guardHp = encounter.enemyHealth;
assert.equal(guardHp, 100);
for (let hits = 1; hits <= 10; hits++) {
  guardHp = hpAfterHit(guardHp);
  encounter.hit(body);
  assert.equal(guardHp, 100 - hits * 10);
  assert.equal(useVitals.getState().hp, guardHp, `equal health after hit ${hits}`);
}
assert.equal(hpAfterHit(guardHp), 0, "health cannot become negative");
encounter.update(0.9);
assert.ok(encounter.down && encounter.untouchable);
assert.equal(encounter.hit(body),false);
assert.equal(useVitals.getState().hp,0,"wait for the complete fall");
encounter.update(RESPAWN_DELAY-.9);
assert.equal(encounter.down,false);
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
