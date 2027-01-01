// node_modules/.bin/esbuild scripts/level-kit-flow.test.mjs --bundle --platform=node --format=esm --packages=external | node --input-type=module
// Use the shipped Viter rig, seven recordings, and the actual editor platforms.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import RAPIER from "@dimforge/rapier3d-compat";
import { Group, Texture, Vector3, Quaternion, Euler } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { ParkourFlow } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/parkour/flow.ts";
import { FLOW_TAKES } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/parkour/flow-pose.ts";
import { floorNear } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/parkour/flow-surfaces.ts";
import { Leap, LEAP_CLIPS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/parkour/leap.ts";
import { MOVES, Traversal } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/parkour/traversal.ts";
import { traversalPoser } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/parkour/traversal-pose.tsx";
import { recordedPoser } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/parkour/recorded-pose.tsx";
import { obriiPilotRig } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/obrii-pilot-rig.ts";
import { SCENERY_GROUPS, SCENERY_QUERY, groups } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/physics-layers.ts";
import { courseRetries, flowCourse } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/flow-course.ts";

globalThis.self ??= globalThis;
const warn = console.warn;
console.warn = (...a) => /Rapier|deprecated|FBXLoader|polygon|skinning/i.test(String(a[0])) || warn(...a);
await RAPIER.init();
const buffer = path => { const b = readFileSync("public" + path); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
for (const name of ["skip-textures", "EXT_texture_webp", "KHR_texture_basisu"]) loader.register(() => ({ name, loadTexture: async () => new Texture() }));
const { scene } = await loader.parseAsync(buffer("/3d-models/viter/viter.glb"), "");
const fbx = urls => { const read = new Map(); return Object.values(urls).map(u => read.get(u) ?? (read.set(u, new FBXLoader().parse(buffer(u), "")), read.get(u))); };
const poser = recordedPoser(scene, FLOW_TAKES, fbx(FLOW_TAKES.urls));
const jump = recordedPoser(scene, { urls: LEAP_CLIPS }, fbx(LEAP_CLIPS));
const vault = traversalPoser(scene, Object.values(MOVES).map(m => new FBXLoader().parse(buffer(m.url), "")));
const support = obriiPilotRig.centre, root = new Group();
root.add(scene);
root.scale.setScalar(obriiPilotRig.scale);
root.updateMatrixWorld(true);
const bone = name => root.getObjectByName("mixamorig" + name).getWorldPosition(new Vector3());
const level = flowCourse();
const near = (x, y, eps = .01) => assert.ok(Math.abs(x-y) <= eps, x + " expected " + y);

function setup(hz, z = 0, x = 0, y = 0) {
  const dt = 1 / hz;
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = dt;
  world.numSolverIterations = 8;
  for (const o of level.objects.filter(o => o.physics === "static")) {
    const [w, h, d] = o.scale;
    world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2)
      .setTranslation(...o.position).setRotation(new Quaternion().setFromEuler(new Euler(...o.rotation))).setCollisionGroups(SCENERY_GROUPS),
      world.createRigidBody(RAPIER.RigidBodyDesc.fixed()));
  }
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y+support, z).lockRotations().setGravityScale(3).setLinearDamping(1).setCcdEnabled(true));
  const collider = world.createCollider(RAPIER.ColliderDesc.capsule(.4, .29).setTranslation(0,.2,0).setFriction(0).setCollisionGroups(groups(0, [1, 2])), body);
  world.step();
  body.setTranslation({ x, y: y+support, z }, true);
  body.setLinvel({ x: 0, y: 0, z: 6.5 }, true);
  const flow = new ParkourFlow(), leap = new Leap(), traversal = new Traversal();
  Object.assign(flow, { scale: poser.scale(root), motions: poser.motions, allowed: true, retry: courseRetries(level, support) });
  Object.assign(leap, { scale: jump.scale(root), motions: jump.motions });
  Object.assign(traversal, { scale: vault.scale(root), takes: vault.takes });
  const query = () => ({ physics: { rapier: RAPIER, world }, filter: SCENERY_QUERY, body, at: body.translation(), support });
  return { dt, world, body, collider, flow, leap, traversal, query };
}

function run(hz, dive = false) {
  const { dt, world, body, collider, flow, leap, traversal, query } = setup(hz);
  let yaw = 0, previous, next = 0, low = 0, inverted = 0, grip = 0, peak = 0, wallSteps = 0;
  const actions = [], seen = new Set(), mass = collider.mass();
  for (let frame = 0; frame < hz * 30; frame++) {
    const site = query(), { x, y, z } = site.at;
    if (x < -30) break;
    if (z >= 6.8 && !seen.has("slide")) {
      assert.ok(flow.requestSlide(dive));
      seen.add("slide");
    }
    const pressed = next === 6 ? x <= -17.8 : z >= [19.5, 38.6, 50.9, 63.8, 68.2, 92.6][next];
    if (pressed) next++;
    const floor = floorNear(site, .35);
    const grounded = floor !== undefined && Math.abs(y - support - floor) < .2;
    assert.ok(!flow.retry(site.at, grounded && !flow.active && !leap.active && !traversal.active), "fell at " + [x,y,z]);
    let heading;
    if (leap.active || traversal.active) {
      flow.rest(leap.active ? body.linvel() : undefined);
      heading = leap.active ? leap.step(dt, 4.4, false) : traversal.step(dt, 4.4);
    } else {
      heading = flow.step(dt, site, { yaw, sprint: true, grounded, free: true, jump: pressed });
      if (pressed && heading === undefined) {
        const input = { yaw, speed: 6.4, sprint: true };
        assert.ok(leap.begin(site, input) || traversal.begin(site, input), "missed at " + [x,y,z]);
      }
    }
    if (heading !== undefined) yaw = heading;
    else if (grounded) {
      const speed = 4.4 * flow.multiplier;
      body.setLinvel({ x: Math.sin(yaw)*speed, y: (floor+support-y)/dt+16.55*dt, z: Math.cos(yaw)*speed }, true);
    }
    world.step();
    const p = body.translation();
    const action = leap.active ? "leap" : traversal.active ? "vault" : flow.action;
    if (action !== previous) {
      if (action) actions.push(action);
      if (process.env.TRACE) console.log(action || "free", ...[p.x,p.y,p.z,yaw].map(n=>n.toFixed(2)));
      previous = action;
    }
    poser.restore();
    root.position.copy(p).y -= support;
    root.rotation.y = yaw;
    root.updateMatrixWorld(true);
    flow.show(dt);
    poser.apply(root, flow, false);
    root.updateMatrixWorld(true);
    for (const joint of ["Hips", "Head", "LeftFoot", "RightHand"]) assert.ok(Number.isFinite(bone(joint).length()));
    if (p.z > 10 && p.z < 12.8) {
      assert.ok(collider.halfHeight() < .12 && bone("Head").y < .94, "roof at " + p.z + " / " + bone("Head").y);
      low++;
    }
    if (action === "climb" && flow.frame >= 22 && flow.frame <= 30) {
      const hand = bone("RightHand");
      near(hand.z, 41, .16);
      near(hand.y, 2.36, .16);
      grip++;
    }
    if (action === "flip") {
      if (bone("Head").y < bone("Hips").y - .25) inverted++;
      peak = Math.max(peak, p.y);
    }
    if (action === "wall" && flow.frame > 22) {
      near(flow.wallDistance, .64, .12);
      assert.ok(flow.pull > .9, "lost the sprint on a wall at " + p.z);
      wallSteps++;
    }
  }
  poser.restore();
  assert.deepEqual(actions, [dive ? "dive" : "slide", "wall", "push", "climb", "leap", "wall", "flip", "wall", "push", "wall", "push", "vault"]);
  assert.ok(low && inverted && grip && wallSteps > hz*3 && peak > 4.4);
  assert.ok(body.translation().x < -30 && Math.abs(body.translation().z - 103.5) < 3, JSON.stringify(body.translation()));
  near(yaw, -Math.PI/2, .12);
  near(collider.halfHeight(), .4);
  near(collider.mass(), mass);
  near(body.gravityScale(), 3);
  const retry = flow.retry({ x: 0, y: -10, z: 0 }, false);
  assert.ok(retry.x < -11 && retry.z > 103);
  world.free();
  console.log("PASS", hz, "Hz", actions.join(" → "));
}
for (const hz of [60, 30, 120]) run(hz);
run(60, true);

// Jump from the reverse side of each gap, about two metres before the
// wall begins. Normal locomotion must cover the run-up, with no second press.
function returnRun(hz, x, y, z, yaw, expected, back = false) {
  const { dt, world, flow, body, query } = setup(hz, z, x, y);
  const sides = [];
  const stride = { x: Math.sin(yaw)*6.5, y: 16.55*dt, z: Math.cos(yaw)*6.5 };
  body.setLinvel(stride, true);
  let kicked = false, landed = false;
  for (let i = 0; i < 5*hz; i++) {
    const site = query();
    const kick = expected.length === 2 && site.at.z <= 73 && !kicked;
    kicked ||= kick;
    const previous = flow.action;
    const facing = flow.step(dt, site, { yaw, sprint: true, grounded: !flow.active, free: true, back, jump: !i || kick });
    if (!i) assert.ok(flow.pendingWall && !flow.active && facing === undefined, "wait on the runway");
    if (flow.pendingWall) {
      assert.ok(floorNear(site, .2) !== undefined);
      body.setLinvel(stride, true);
    } else if (facing === undefined) {
      assert.equal(previous, "push");
      const floor = floorNear(site, .3);
      near(floor, y, .01);
      near(site.at.y, floor + support, .18);
      landed = true;
      break;
    } else {
      yaw = facing;
      if (flow.action === "wall" && previous !== "wall") sides.push(flow.side);
      near(Math.cos(flow.cameraYaw - yaw), back ? -1 : 1);
    }
    world.step();
    flow.show(dt);
    if (flow.action === "wall" && flow.frame > 17) near(flow.wallDistance, .64, .12);
  }
  assert.deepEqual(sides, expected);
  assert.ok(landed);
  near(Math.cos(yaw), -1, .01);
  const at = body.translation();
  if (y === 0) assert.ok(at.z > 17 && at.z < 22, "leave space to slide under the gate");
  else if (kicked) assert.ok(at.z > 60 && at.z < 66, "leave space to jump the gap");
  else assert.ok(at.z > 89 && at.z < 95, "land after taking the bend backwards");
  world.free();
}
for (const hz of [30, 60, 120]) {
  returnRun(hz, -.72, 0, 32.4, Math.PI, [-1]);
  returnRun(hz, -.51, 0, 32.4, Math.PI, [-1], true);
  returnRun(hz, -2.2, 2.3, 82.45, Math.PI, [1, -1]);
  returnRun(hz, -12.9, 2.3, 103.5, Math.PI/2, [-1]);
  console.log("PASS", hz, "Hz reverse straight, transfer and curved wall");
}

{
  const { dt, flow, body, world, query } = setup(60, 32.4, -.51);
  const input = { yaw: Math.PI, sprint: true, grounded: true, free: true, jump: true };
  body.setLinvel({ x: 0, y: 0, z: -6.4 }, true);
  flow.step(dt, query(), { ...input, jump: false });
  assert.ok(!flow.pendingWall);
  flow.step(dt, query(), input);
  assert.ok(flow.pendingWall);
  flow.step(dt, query(), { ...input, jump: false, sprint: false });
  assert.ok(!flow.pendingWall);
  flow.step(dt, query(), input);
  flow.step(dt, query(), { ...input, jump: false, yaw: 0 });
  assert.ok(!flow.pendingWall);
  flow.step(dt, query(), input);
  flow.cancel();
  assert.ok(!flow.pendingWall);
  world.createCollider(RAPIER.ColliderDesc.cuboid(.7, .5, .1).setTranslation(-.5, .5, 31.6).setCollisionGroups(SCENERY_GROUPS));
  world.step();
  flow.step(dt, query(), input);
  assert.ok(!flow.pendingWall && !flow.active, "do not take a jump away from a hurdle");
  world.free();
  console.log("PASS reverse approach requires a jump, sustained sprint and clearance");
}

// A held key alone must not open up the lens. Track horizontal speed even
// when another recording controls the body. Reset on respawn or reduced motion.
for (const hz of [30, 60, 120]) {
  const { dt, flow, body, world, query } = setup(hz);
  const sprint = { yaw: 0, sprint: true, grounded: true, free: true };
  const sample = (speed, frames) => {
    for (let i = 0; i < frames; i++) {
      body.setLinvel({ x: 0, y: 7, z: speed }, true);
      flow.step(dt, query(), sprint);
      flow.show(dt);
    }
    return flow.pull;
  };
  assert.equal(sample(3.9, hz), 0);
  const partial = sample(5.25, hz);
  near(partial, .5);
  assert.ok(sample(6.45, hz) > .99);
  flow.rest(body.linvel());
  flow.show(dt);
  assert.ok(flow.pull > .99);
  assert.ok(flow.weight() < 1, "gap jump should have control of the pose");
  flow.rest({ x: 0, y: 2, z: 0 });
  flow.show(dt);
  flow.rest(body.linvel());
  for (let i = 0; i < hz / 2; i++) flow.show(dt);
  assert.ok(flow.pull > .99, "a slow takeoff must not suppress a fast gap crossing");
  assert.ok(sample(0, 1) > .7);
  assert.equal(sample(0, hz), 0);
  sample(6.45, hz);
  assert.ok(flow.requestSlide(false));
  sample(6.45, 1);
  sample(0, Math.ceil(hz * .45));
  assert.equal(flow.action, "slide");
  assert.ok(flow.pull < .06, "streaks should fade during a blocked slide");
  flow.cancel();
  assert.equal(flow.pull, 0);
  flow.reduceMotion = true;
  assert.equal(sample(6.45, hz), 0);
  assert.ok(flow.multiplier > 1.45, "reduced motion must keep full sprint speed");
  world.free();
  console.log("PASS", hz, "Hz sprint lens, deceleration and reduced motion");
}

// Take the upper line over the first gap instead. Collect the wall with
// the same input as the lower line, then hold left on the second jump.
{
  const { dt, flow, body, query, collider, world } = setup(60, 19.5);
  const initial = collider.collisionGroups();
  let climbed = false;
  for (let i = 0; i < 130; i++) {
    const yaw = flow.step(dt, query(), { yaw: 0, sprint: true, grounded: i===0, free: true, jump: i===0 || i===43, sideways: i===43 ? 1 : 0 });
    if (flow.action === "climb") climbed = true;
    if (yaw === undefined) break;
    world.step();
    flow.show(dt);
  }
  assert.ok(climbed);
  assert.ok(!flow.active && body.translation().x > 1 && body.translation().z > 25);
  near(body.translation().y, 2.54 + support, .02);
  assert.equal(collider.collisionGroups(), initial);
  near(body.gravityScale(), 3);
  world.free();
  console.log("PASS side mantle onto the upper route");
}

// The next jump against the wall cannot create a climb under a ceiling.
{
  const { dt, world, flow, query } = setup(60, 39);
  world.createCollider(RAPIER.ColliderDesc.cuboid(2, .25, 2).setTranslation(0, 3.5, 41).setCollisionGroups(SCENERY_GROUPS));
  world.step();
  assert.equal(flow.step(dt, query(), { yaw: 0, sprint: true, grounded: true, free: true, jump: true }), undefined);
  assert.ok(!flow.active);
  world.free();
}
{
  const { dt, world, flow, query, collider } = setup(60, 6.8);
  const sprint = { yaw: 0, sprint: true, grounded: true, free: true };
  flow.allowed = false;
  flow.step(dt, query(), sprint);
  assert.ok(!flow.requestSlide(false));
  flow.allowed = true;
  flow.step(dt, query(), sprint);
  assert.ok(flow.requestSlide(false));
  for (let i=0; i<25; i++) { flow.step(dt,query(),sprint); world.step(); }
  assert.ok(collider.halfHeight() < .12);
  flow.cancel();
  near(collider.halfHeight(), .4);
  assert.ok(!flow.active);
  world.free();
  console.log("PASS headroom, hands full and collider restoration");
}
