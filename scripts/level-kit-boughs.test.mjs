// node_modules/.bin/esbuild scripts/level-kit-boughs.test.mjs --bundle --platform=node --format=esm | node --input-type=module
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Boughs, boughOf } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/boughs.ts";

const map = JSON.parse(readFileSync("public/3d-models/redwall/boughs.json", "utf8"));
for (const [name, { boughs, of }] of Object.entries(map)) {
  const ids = boughOf(of);
  assert(ids.every(i => i <= boughs.length));
  const tree = new Boughs(boughs), dt = 1 / 60;
  // Walk past the trunk at half a metre, two metres a second.
  let most = 0, most2 = 0, jump = 0, old = tree.rods.map(r => r.bend.clone());
  const watch = () => tree.rods.forEach((r, i) => { jump = Math.max(jump, r.bend.distanceTo(old[i])); old[i].copy(r.bend); });
  for (let t = -1.6; t < 1.6; t += dt) {
    tree.step(dt, { x: .55, y: 0, z: t * 2, radius: .36, height: 1.75 });
    most = Math.max(most, ...tree.rods.map(r => r.bend.length())); watch();
  }
  // Then nobody is there: it swings through at least once and dies down.
  const signs = new Set(), rod = tree.rods.reduce((a, b) => b.bend.length() > a.bend.length() ? b : a), first = rod.bend.clone().normalize();
  const began = rod.bend.length();
  let quiet = 0;
  for (let t = 0; t < 8; t += dt) { tree.step(dt); watch(); const s = rod.bend.dot(first); if (Math.abs(s) > .02 * began) signs.add(Math.sign(s)); most2 = Math.max(most2, rod.bend.length()); if (tree.rest > 0 && !quiet) quiet = t; }
  assert(most > .25 && most < 1.4, name + " bends by " + most);
  if (began > .05) assert.equal(signs.size, 2, name + " does not swing through");
  assert(tree.rods.every(r => Number.isFinite(r.bend.x) && r.bend.length() < .01), name + " never rests");
  assert(jump < .5, name + " jumps by " + jump);
  console.log("PASS", name, "bend", most.toFixed(2), "biggest step", jump.toFixed(3), "left", began.toFixed(2), "quiet after", quiet.toFixed(1), "s");
}
