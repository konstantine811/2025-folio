// node_modules/.bin/esbuild scripts/level-kit-impact.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { Encounter, useHitMarker, useVitals } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/level-combat.ts";
import { EnemyLife } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-actor.ts";

const enc = new Encounter([0, 0, 0]);
const body = { linvel: () => new Vector3() };
const dir = new Vector3(-1, 0, 0);
assert.equal(enc.hit(body, 0, undefined, dir), false);
assert.equal(useVitals.getState().hit, 0);
for (const side of [1, -1]) {
  enc.view.set(0, -0.8, -side * 0.6);
  assert.ok(enc.hit(body, 10, undefined, dir));
  assert.equal(useVitals.getState().bearing, side * Math.PI / 2);
  enc.recoil.update(0.03);
  const { pitch, roll } = enc.recoil.offsets();
  assert.ok(pitch < -0.006 && pitch >= -0.037);
  assert.ok(roll * side > 0.01 && Math.abs(roll) <= 0.055);
  for (let i = 0; i < 45; i++) enc.recoil.update(1 / 60);
  assert.equal(enc.recoil.active, false);
}
enc.reset();
enc.reduceMotion = true;
enc.hit(body, 20, undefined, dir);
enc.recoil.update(0.03);
assert.equal(enc.recoil.active, false);
assert.equal(useVitals.getState().hp, 80);
console.log("PASS incoming hit bearing, camera kick, recovery and reduced motion");

const life = new EnemyLife(enc);
const voices = [];
const audio = { sfx: { pain(_actor, _kind, cue) { voices.push(cue); } } };
const hit = (damage, name) => life.hit({ alert() {} }, "robot", { missing: new Set() }, new Vector3(),
  audio, { damage, point: new Vector3(), dir, contact: { bone: { name } } });
hit(0, "Spine");
assert.equal(useHitMarker.getState().count, 0);
hit(10, "Spine");
assert.deepEqual(useHitMarker.getState(), { count: 1, kind: "body" });
hit(10, "mixamorigHead");
assert.deepEqual(useHitMarker.getState(), { count: 2, kind: "head" });
assert.equal(life.hp, 80);
hit(80, "Head");
hit(10, "Spine");
assert.deepEqual(useHitMarker.getState(), { count: 3, kind: "kill" });
assert.deepEqual(voices, ["hit", "heavy", "death"]);
enc.reset();
assert.equal(useHitMarker.getState().count, 0);
console.log("PASS hit markers and voice cues, kill precedence and session reset");
