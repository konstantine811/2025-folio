// node_modules/.bin/esbuild scripts/level-kit-storm.test.mjs --bundle --platform=node --format=esm | node --input-type=module
import assert from "node:assert/strict";
import { Bone, Group, Vector3 } from "three";
import { StormWalk } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/character-animation/storm-walk.ts";
import { blowStorm, setStorm, storm, stormGust } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/storm.ts";

const gusts = Array.from({ length: 6000 }, (_, i) => stormGust(i * .1));
assert(Math.min(...gusts) > 0 && Math.min(...gusts) < .25 && Math.max(...gusts) > .9 && Math.max(...gusts) <= 1, "gusts need lulls and peaks");
setStorm({ power: 80, from: 180 });
assert(Math.abs(storm.x) < 1e-6 && Math.abs(storm.z - 1) < 1e-6 && storm.power === .8);
blowStorm(.1);
assert(storm.path > 0);
setStorm();
blowStorm(.1);
assert(!storm.power && !storm.gust, "no storm, no wind");

/** A walking stick figure, metres, looking along +Z. */
function figure() {
  const root = new Group(), put = (name, parent, x, y, z) => {
    const b = new Bone();
    b.name = "mixamorig" + name;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };
  const hips = put("Hips", root, 0, .95, 0), spine = put("Spine2", put("Spine1", put("Spine", hips, 0, .1, 0), 0, .13, 0), 0, .13, 0);
  put("Head", put("Neck", spine, 0, .14, 0), 0, .1, .02);
  for (const [side, s] of [["Left", 1], ["Right", -1]]) {
    put(side + "Hand", put(side + "ForeArm", put(side + "Arm", spine, .18 * s, .1, 0), .02 * s, -.28, 0), 0, -.26, .03);
    put(side + "Foot", put(side + "Leg", put(side + "UpLeg", hips, .1 * s, -.05, 0), 0, -.42, .03), 0, -.4, -.03);
  }
  root.updateMatrixWorld(true);
  return root;
}
const spot = (root, name) => root.getObjectByName("mixamorig" + name).getWorldPosition(new Vector3());
const DT = 1 / 60, air = { wind: .8, gust: .6, x: 0, z: -1 }, free = { left: true, right: true };
const pose = { moving: true, running: false, walking: true, enabled: true, free };

const walk = new StormWalk();
assert.equal(walk.pace(0, false), 1, "calm air leaves the walk alone");
for (let i = 0; i < 180; i++) walk.feel(air, DT);
const mean = yaw => walk.pace(yaw, false);
const against = mean(0), across = mean(Math.PI / 2), behind = mean(Math.PI);
// Before the first step the pace is that of a push, the fastest part of the stride.
assert(against < .7 && against < across && across < behind && behind <= 1.01, [against, across, behind].join(" "));
assert(walk.heavy);
for (const yaw of [0, Math.PI / 2, Math.PI]) assert.equal(walk.pace(yaw, true), 1, "a run stays a run");

// The body leans, the feet stay, and the pose is taken back whole.
const root = figure(), rest = new Map();
root.traverse(b => rest.set(b, [b.position.clone(), b.quaternion.clone()]));
const head = spot(root, "Head"), feet = ["LeftFoot", "RightFoot"].map(n => spot(root, n));
for (let i = 0; i < 240; i++) {
  walk.restore();
  walk.feel(air, DT);
  walk.step(root, DT, pose);
  const stood = ["LeftFoot", "RightFoot"].map(n => spot(root, n));
  walk.apply(root, DT, pose);
  root.updateMatrixWorld(true);
  ["LeftFoot", "RightFoot"].forEach((n, j) => assert(spot(root, n).distanceTo(stood[j]) < .01, n + " slides under the lean"));
}
const bent = spot(root, "Head");
assert(bent.z - head.z > .15 && bent.y < head.y, "the body leans into the wind");
const wrist = Math.min(...["LeftHand", "RightHand"].map(n => spot(root, n).distanceTo(bent)));
assert(wrist < .36, "a forearm covers the face: " + wrist);
assert(walk.stride < .8, "steps get shorter");
walk.restore();
for (const [b, [p, q]] of rest) assert(b.position.distanceTo(p) < 1e-6 && b.quaternion.angleTo(q) < 1e-3, b.name + " keeps the storm");

// A hand with a job is never taken. Shelter ends it all.
for (let i = 0; i < 240; i++) { walk.restore(); walk.feel(air, DT); walk.step(root, DT, pose); walk.apply(root, DT, { ...pose, free: { left: false, right: false } }); }
root.updateMatrixWorld(true);
assert(["LeftHand", "RightHand"].every(n => spot(root, n).distanceTo(spot(root, "Head")) > .4), "busy hands stay on the weapon");
for (let i = 0; i < 240; i++) { walk.restore(); walk.feel(air, DT); walk.step(root, DT, { ...pose, walking: false }); walk.apply(root, DT, { ...pose, walking: false, running: true }); }
root.updateMatrixWorld(true);
assert(["LeftHand", "RightHand"].every(n => spot(root, n).distanceTo(spot(root, "Head")) > .4) && walk.stride > .99, "arms and stride belong to the run");
for (let i = 0; i < 300; i++) { walk.restore(); walk.feel({ ...air, wind: 0 }, DT); walk.step(root, DT, pose); walk.apply(root, DT, pose); }
root.updateMatrixWorld(true);
assert(!walk.heavy && walk.stride > .99 && spot(root, "Head").distanceTo(head) < .02, "behind a wall the hero straightens up");
["LeftFoot", "RightFoot"].forEach((n, i) => assert(spot(root, n).distanceTo(feet[i]) < .02));
console.log("PASS storm: pace", [against, across, behind].map(v => v.toFixed(2)).join(" / "), "stride shortens, feet stay, hands let go");
