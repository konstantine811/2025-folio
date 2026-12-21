// node_modules/.bin/esbuild scripts/level-kit-robot-turns.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import RAPIER from "@dimforge/rapier3d-compat";
import { Line3, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { enemyTerrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-navigation.ts";
import { StalkerBrain } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/stalker-brain.ts";
import { robotProfile, robotRig, robotURL } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/robot-rig.ts";

const bytes = path => {
  const b = readFileSync(path);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
};
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(() => ({ name: "KHR_texture_basisu", loadTexture: async () => null }));
const { scene, animations } = await loader.parseAsync(bytes("public" + robotURL(1)), "");

await RAPIER.init();
const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
world.createCollider(RAPIER.ColliderDesc.cuboid(40, 0.1, 40).setTranslation(0, -0.1, 0));
world.step();
const terrain = enemyTerrain({ world, rapier: RAPIER }, 0xffffffff);

// Compare each foot with its own idle height. Measuring against the lowest
// sample in a broken animation would count a buried foot as planted.
const rig = robotRig(scene, animations);
const point = name => rig.model.getObjectByName("mixamorig" + name).getWorldPosition(new Vector3());
const sides = ["Left", "Right"];
const feet = () => sides.map(s => point(s + "Foot"));
const thigh = new Line3(), nearest = new Vector3();
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
const origin = new Vector3(4, 0, -2);

function checkTurn(deg, fps, range, expected) {
  rig.model.position.copy(origin);
  const dt = 1 / fps;
  const start = 2.7; // include turns that cross the ±π boundary
  const angle = deg * Math.PI / 180;
  const brain = new StalkerBrain(origin.clone(), start, 0.25, "R", robotProfile);
  const player = origin.clone().add(new Vector3(range * Math.sin(start + angle), 1.2, range * Math.cos(start + angle)));
  rig.model.rotation.y = start;
  rig.pose("Idle", brain.time, 0.2);
  const rest = feet(), height = point("Head").y;
  const lifted = [false, false];
  let previous = rest, slide = 0, yaw = start;
  for (let i = 0; i < 2 * fps; i++) {
    brain.update(dt, player, terrain);
    assert.ok(wrap(brain.yaw - yaw) * Math.sign(deg) >= -1e-6, "turn the short way without reversing");
    yaw = brain.yaw;
    if (!brain.pivot) break;
    assert.equal(brain.motion, "Idle");
    assert.deepEqual(brain.position, origin, "keep the capsule in place");
    rig.model.rotation.y = yaw;
    rig.pose(brain.motion, brain.time, dt, undefined, brain.pivot);
    const current = feet();
    assert.ok(Math.abs(point("Head").y - height) < 0.1, "keep the hunched stance");
    assert.ok(current.some((p, k) => p.y <= rest[k].y + 0.01), "always support the weight on one foot");
    for (const [k, side] of sides.entries()) {
      const foot = current[k], last = previous[k], floor = rest[k].y;
      assert.ok(foot.y >= floor - 0.01 && point(side + "ToeBase").y > 0, "heel and toe above ground");
      if (foot.y > floor + 0.06) lifted[k] = true;
      if (Math.max(foot.y, last.y) < floor + 0.02) slide += Math.hypot(foot.x - last.x, foot.z - last.z);
      thigh.set(point(side + "UpLeg"), point(side + "Leg"));
      for (const digit of ["Thumb", "Index", "Middle", "Ring", "Pinky"]) {
        const tip = point(side + "Hand" + digit + "4");
        assert.ok(thigh.closestPointToPoint(tip, true, nearest).distanceTo(tip) > 0.1, "claws clear of the raised knee");
      }
    }
    previous = current;
  }
  assert.ok(lifted.every(Boolean), "both feet take a step");
  assert.ok(slide < 0.02, `planted feet slid ${slide} m at ${fps} fps, ${deg}°`);
  assert.ok(Math.abs(wrap(yaw - start - angle)) < 1e-5, "finish facing the target");
  assert.equal(brain.motion, expected, "resume the hunt after the turn");
  if (expected === "Sprint" && fps >= 30) {
    const planted = previous[1];
    for (let i = 0; i < fps && brain.time < 0.09; i++) {
      rig.model.position.copy(brain.position);
      rig.model.rotation.y = brain.yaw;
      rig.pose(brain.motion, brain.time, dt);
      assert.ok(point("RightFoot").distanceTo(planted) < 0.015, "push off without dragging the back foot");
      brain.update(dt, player, terrain);
    }
    assert.ok(brain.time >= 0.09, "the first stride advances");
  }
  return slide;
}

for (const fps of [10, 30, 60, 120]) {
  let worst = 0;
  for (const deg of [45, 90, 135, 179]) {
    for (const side of [1, -1]) worst = Math.max(worst, checkTurn(side * deg, fps, 9, "Sprint"));
  }
  checkTurn(90, fps, 4, "Pounce");
  checkTurn(-135, fps, 1.3, "Claw");
  console.log(`PASS robot turns, stays grounded and resumes the hunt at ${fps} fps (max slide ${(100 * worst).toFixed(2)} cm)`);
}
rig.dispose();

{
  // The player moves during a half-turn. Reacquire between steps.
  const brain = new StalkerBrain(new Vector3(), 0, 0, "R", robotProfile);
  const player = new Vector3(0, 1.2, -9);
  for (let i = 0; i < 50; i++) {
    if (i === 15) player.set(9, 1.2, 0);
    brain.update(1 / 60, player, terrain);
  }
  assert.equal(brain.motion, "Sprint");
  assert.ok(Math.abs(brain.yaw - Math.PI / 2) < 1e-5, "skip a stale second turn");
}
{
  const brain = new StalkerBrain(new Vector3(), 0, 0, "S");
  const player = new Vector3(0, 1.2, -6);
  for (let i = 0; i < 30; i++) {
    brain.update(1 / 60, player, terrain);
    assert.equal(brain.pivot, null, "the Stalker keeps its own turning behaviour");
  }
}
world.free();
