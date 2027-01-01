// node_modules/.bin/esbuild scripts/level-kit-registry.test.mjs --bundle --platform=node --format=esm | node --input-type=module
import { isPeaceful } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/dummy-settings.ts";
import assert from "node:assert/strict";
import { ENEMY_KIND_LIST, ENEMY_KINDS, ENEMY_WEAPONS, enemyKindOf } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-kinds.ts";
import { contentItemByKey, migrateLevel } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-objects.ts";
import { LEVEL_DEMOS, levelDemo } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/level-demos.ts";
import * as layers from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/physics-layers.ts";
import { isRobotWeapon, ROBOT_WEAPONS, WEAPONS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/weapons.ts";

// Each kind has a Content Browser tile that places it under its default name.
const keys = new Set();
for (const kind of ENEMY_KIND_LIST) {
  const info = ENEMY_KINDS[kind];
  assert(!keys.has(info.content.key), `duplicate content key ${info.content.key}`);
  keys.add(info.content.key);
  const made = contentItemByKey(info.content.key).make();
  assert.equal(made.type, "enemy");
  assert.equal(enemyKindOf(made), kind);
  assert.equal(made.name, info.name);
  // The rifleman stays without enemyKind, like older saves.
  assert.equal("enemyKind" in made, kind !== "guard");
}

// Robots carry the saw and machine gun. The other weapons belong to the player.
assert.deepEqual(ROBOT_WEAPONS, ["saw", "machineGun"]);
for (const id of Object.keys(WEAPONS)) assert.equal(isRobotWeapon(id),id==="saw" || id==="machineGun");
for (const weapon of ROBOT_WEAPONS) assert(ENEMY_WEAPONS[weapon], `ENEMY_WEAPONS lacks ${weapon}`);
assert(!isRobotWeapon("ak") && !isRobotWeapon("toString") && !isRobotWeapon(undefined));
const level = migrateLevel({
  version: 1, id: "l", name: "l", updatedAt: "", spawn: [0, 1.3, 0],
  objects: ["saw", "laser", "machineGun", undefined].map((weapon, i) => ({
    id: String(i), type: "enemy", enemyKind: "robot", weapon, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], physics: "none",
  })),
});
assert.deepEqual(level.objects.filter(o => o.type === "enemy").map(o => o.weapon), ["saw", undefined, "machineGun", undefined]);

// Demos resolve by name only.
for (const name of Object.keys(LEVEL_DEMOS)) {
  const { objects, hero, scenery } = levelDemo(name);
  if (name === "rocks") assert.equal(new Set(objects.filter(o => o.type === "rocks").map(o => o.rock.shape)).size, 6);
  else if (name === "viter") {
    assert.equal(hero, "viter");
    assert.equal(scenery, "arah");
    assert(objects.some(o => o.type === "desert"));
    assert(!objects.some(o => o.type === "enemy" || o.type === "foundry"));
    assert.equal(objects.find(o => o.type === "playerStart").weapon, undefined);
    assert(levelDemo("arah").objects.some(o => o.type === "foundry"), "the original mission is intact");
  }
  else if (name === "snow") assert(objects.some(o => o.type === "deformable" && o.surface === "snow") && !objects.some(o => o.type === "enemy"));
  else if (name === "parkour") assert(objects.filter(o => o.type === "box").length > 8 && objects.every(o => o.type !== "enemy" || isPeaceful(o.dummy?.role)) && objects.filter(o => o.dummy?.role === "stroll").length > 7);
  else if (name === "glacier") {
    assert(objects.some(o => o.type === "glacier") && !objects.some(o => o.type === "enemy"));
    assert.equal(objects.filter(o => o.type === "beacon" && o.note).length, 6);
  }
  else if (name === "redwall") assert(objects.some(o => o.relief === "redwall") && !objects.some(o => o.type === "enemy"));
  else if (name === "industrial") assert(objects.every(o => o.type === "playerStart" ||
    (["box", "stairs"].includes(o.type) && o.gridTexture && o.physics === "static")));
  else assert(objects.some(o => o.type === "enemy" || o.type === "foundry"), name);
}
assert.equal(levelDemo("toString"), null);
assert.equal(levelDemo(null), null);
const armed = levelDemo("weapons").objects.filter(o => o.type === "enemy").map(o => o.weapon);
assert.deepEqual(armed, ["saw", "machineGun"]);

// Collision groups: the documented layers are distinct, and the packed values
// match @react-three/rapier's interactionGroups.
const groups = Object.values(layers.LAYER);
assert.equal(new Set(groups).size, groups.length);
assert.equal(layers.SCENERY_QUERY, (1 << 16) + (1 << 1));
assert.equal(layers.ENEMY_BODY, (((1 << 2) | (1 << 5)) << 16) + 1);
assert.equal(layers.PUSHER_GROUPS, ((1 << 6) << 16) + (1 << 2));

console.log("PASS enemy kinds, robot weapons, demos and collision layers");
