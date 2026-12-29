import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

await RAPIER.init();
const source = readFileSync(new URL('../src/components/page-partials/pages/experimental/three-scenes/character-controller/useCharacterControllerPhysics.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;

// Run the same support, ray and step code used by Level Kit and Obrii.
const physicsModules = {};
for (const name of ['ground-support', 'ray-cast', 'classic-ground', 'float-support', 'visual-step-smoother', 'camera-clearance', 'platform']) {
  const path = '../src/components/page-partials/pages/experimental/three-scenes/character-controller/physics/';
  const code = ts.transpileModule(readFileSync(new URL(path + name + '.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, require: dep => dep === 'three' ? THREE : physicsModules[dep.replace('./', './physics/')] });
  physicsModules['./physics/' + name] = exports;
}

function mountController(world, body, options, rigidBodyStates = new Map()) {
  const pivot = new THREE.Object3D();
  const followCam = new THREE.Object3D();
  followCam.position.z = -5;
  pivot.add(followCam);
  let frame, physics, afterPhysics;
  const refs = [];
  let refIndex = 0;
  let publishedState;
  const controls = { forward: true, backward: false, rightward: false, leftward: false, run: false, jump: false };
  const modules = {
    './stance/stance': { PRONE_TURN: 2.4 },
    react: {
      useRef: current => refs[refIndex++] ?? (refs[refIndex - 1] = { current }),
      useMemo: fn => fn(),
      useState: initial => {
        let state = publishedState ?? initial;
        const setState = next => {
          state = typeof next === 'function' ? next(state) : next;
          publishedState = state;
        };
        publishedState = state;
        return [state, setState];
      },
    },
    '@react-three/fiber': { useFrame: fn => { frame = fn; } },
    '@react-three/rapier': {
      useRapier: () => ({ rapier: RAPIER, world, rigidBodyStates }),
      useAfterPhysicsStep: fn => { afterPhysics = fn; },
      useBeforePhysicsStep: fn => { physics = fn; },
      interactionGroups: () => 0xffffffff,
    },
    three: THREE,
    ...physicsModules,
    '@/components/common/hooks/camera/useFollowCamera': { default: () => ({ pivot, followCam, cameraCollisionDetect() {} }), __esModule: true },
    '@/components/common/game-controller/store/control-game-store': { useControlStore: { getState: () => controls } },
    '@/utils/game.utils': {
      getPivotMovingDirection: () => controls.leftward ? pivot.rotation.y + Math.PI / 2 : controls.forward ? pivot.rotation.y : null,
    },
    '@/components/common/game-controller/utils/physics': {
      createMovementVelocity: (x,z,speed,y) => ({ x:x*speed,y,z:z*speed }),
      createJumpImpulse: force => ({ x:0,y:force*7.5,z:0 }),
      createFallForce: () => ({ x:0,y:0.07848,z:0 }),
    },
    '@/components/page-partials/pages/experimental/three-scenes/character-controller/physics-world/usePlayerPositionStore': {
      usePlayerPositionStore: selector => selector({setPosition() {}}),
      playerIntent: { x: 0, z: 0 },
    },
  };
  const exports = {};
  vm.runInNewContext(compiled, { exports, require: name => { assert(name in modules, name); return modules[name]; } });
  const model = new THREE.Group();
  const render = () => {
    refIndex = 0;
    exports.useCharacterControllerPhysics({ ...options, playerRef: {current:{rigidBody:body}}, modelRef:{current:model} });
  };
  render();
  const camera = new THREE.PerspectiveCamera();
  return {
    controls, pivot, model, render, camera,
    frame: delta => frame({camera}, delta),
    step() { physics(); world.step(); afterPhysics(); return publishedState; },
  };
}

{
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(30, 1.25, -20));
  const ready = [];
  const { camera, frame, pivot, render } = mountController(world, body, {
    capsuleHalfHeight: .8, capsuleRadius: .4,
    cameraStart: { snap: true, onReady: () => ready.push(camera.position.toArray()) },
  });
  camera.position.set(9, 7, 11);
  const orbit = pivot.children[0];
  pivot.remove(orbit);
  frame(1/120);
  assert.equal(ready.length, 0, "Wait until the follow camera is attached");
  pivot.add(orbit);
  frame(1/120);
  assert.deepEqual(ready, [[30, 2.25, -25]], "The first playable frame looks from behind the actual spawn");
  assert.ok(camera.getWorldDirection(new THREE.Vector3()).z > .999);
  render();
  body.setTranslation({ x: 31, y: 1.25, z: -20 }, true);
  frame(1/120);
  assert.equal(ready.length, 1, "The camera handoff happens only once");
  assert.ok(camera.position.x > 30 && camera.position.x < 31, "Keep smooth follow after spawning");
  world.free();
  console.log("PASS: Level Kit starts at the player even when the editor camera was far away");
}

{
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 1, 0));
  let frameDelta;
  const { camera, frame, pivot } = mountController(world, body, {
    capsuleHalfHeight: .6, capsuleRadius: .29,
    constrainCamera(eye, target, delta) {
      frameDelta = delta;
      assert.ok(Math.abs(eye.position.distanceTo(target) - 5) < 1e-6, "Always start at requested zoom");
      eye.position.z = Math.max(eye.position.z, -.4);
    },
  });
  for (const fps of [30, 60, 120]) {
    pivot.rotation.y = 0;
    frame(1/fps);
    assert.equal(frameDelta, 1/fps, "Pass real frame time to the scene's orbit constraint");
    assert.equal(camera.position.z, -.4);
    pivot.rotation.y = Math.PI;
    frame(1/fps);
    assert.equal(camera.position.z, 5, "Restore the unobstructed view on the first frame");
  }
  world.free();
  console.log("PASS: Custom orbit collision has no follow spring or stale zoom");
}

{
  const world = new RAPIER.World({x:0,y:-9.81,z:0});
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0,.89,0).lockRotations());
  world.createCollider(RAPIER.ColliderDesc.capsule(.6,.29),body);
  world.createCollider(RAPIER.ColliderDesc.cuboid(10,.5,10).setTranslation(0,-.5,0));
  const options = {
    capsuleHalfHeight:.6, capsuleRadius:.29, cameraCollisionGroups:0xffffffff, cameraTargetDrop:.96,
    guidedMovement:(_,facing)=>({vx:0,vz:0,facing}),
  };
  const player = mountController(world,body,options);
  player.controls.jump = player.controls.forward = true;
  const look = () => player.camera.getWorldDirection(new THREE.Vector3()).y;
  for (let i=0;i<120;i++) { player.step(); player.frame(1/60); }
  assert.ok(Math.abs(body.translation().z)<.005 && Math.abs(body.translation().y-.89)<.025);
  assert.ok(look()<-.16,"keep a fallen pilot in view without moving the capsule");
  player.controls.jump=false;
  options.cameraTargetDrop=0;
  options.guidedMovement=undefined;
  player.render();
  for (let i=0;i<80;i++) { player.step(); player.frame(1/60); }
  assert.ok(body.translation().z>1 && Math.abs(look())<.01,"movement and camera recover");
  world.free();
  console.log("PASS grounded fall, lowered camera and recovery with forward held");
}

{
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 1.2, 0).lockRotations());
  world.createCollider(RAPIER.ColliderDesc.capsule(.8, .4), body);
  world.createCollider(RAPIER.ColliderDesc.cuboid(50, .5, 50).setTranslation(0, -.5, 0));
  const player = mountController(world, body, { capsuleHalfHeight: .8, capsuleRadius: .4, turnToCamera: "always" });
  player.controls.forward = false;
  player.pivot.rotation.y = .2;
  for (let i = 0; i < 50; i++) player.step();
  assert.ok(Math.abs(player.model.rotation.y - .2) < .001, "Small aiming turns have no idle dead zone");
  player.controls.leftward = true;
  player.pivot.rotation.y = .45;
  for (let i = 0; i < 50; i++) player.step();
  assert.ok(Math.abs(player.model.rotation.y - .45) < .001, "Face the view while strafing");
  assert.ok(body.translation().x > .1 && body.translation().z < 0, "Travel left relative to the view");
  world.free();
  console.log("PASS: Continuous aim turns while standing and strafing");
}

function simulate(renderHz, jumpStartDelay = 0, holdJump = false, movingJumpStartDelay = jumpStartDelay, movingAtTakeoff = true, spawnY = 1.2, minimumGroundY) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, spawnY, 0).lockRotations());
  world.createCollider(RAPIER.ColliderDesc.capsule(0.8, 0.4), body);
  world.createCollider(RAPIER.ColliderDesc.cuboid(50, 0.5, 50).setTranslation(0, -0.5, 0));
  const { controls, frame, render, step: tickPhysics } = mountController(world, body, {
    jumpStartDelay, movingJumpStartDelay, minimumGroundY, capsuleHalfHeight: .8, capsuleRadius: .4,
  });
  for (let tick=0; tick<240; tick++) {
    if (tick % (240/renderHz) === 0) frame(1/renderHz);
    if (tick % 4 === 0) { tickPhysics(); if (minimumGroundY !== undefined) assert.ok(body.translation().y >= 1.18, "Player remains above known floor from first step"); }
  }
  const distance = body.translation().z;
  controls.forward = movingAtTakeoff;
  for (let i = 0; i < 5; i++) { render(); tickPhysics(); }
  const expectedDelay = movingAtTakeoff ? movingJumpStartDelay : jumpStartDelay;
  let jumpStep = -1;
  let impulseCount = 0;
  let step = 0;
  const applyImpulse = body.applyImpulse.bind(body);
  body.applyImpulse = (impulse, wake) => {
    if (impulse.y > 1) { jumpStep = step; impulseCount++; }
    applyImpulse(impulse, wake);
  };
  for (step = 0; step < 180; step++) {
    controls.jump = holdJump || step === 0;
    render();
    const publishedState = tickPhysics();
    if (step === 0) assert.equal(publishedState.isMovingJump, movingAtTakeoff);
    if (step === 1) controls.forward = false;
    if (!publishedState.isGrounded) {
      assert.equal(publishedState.isMovingJump, movingAtTakeoff, 'Takeoff mode must survive releasing movement in the air');
    }
    if (step === 0 && expectedDelay > 0) {
      assert.equal(impulseCount, 0, 'Anticipation must not apply an immediate impulse');
      assert.equal(publishedState.isJumpPreparing, true);
    }
  }
  assert.equal(impulseCount, 1, 'Tap or held input must produce exactly one jump');
  assert(Math.abs(jumpStep / 60 - expectedDelay) < 1 / 60, 'Impulse must match animation takeoff time');
  world.free();
  return distance;
}
const distances = [30,60,120].map(hz => simulate(hz));
assert(distances.every(distance => distance > 2), 'Walking should advance');
assert(Math.max(...distances)-Math.min(...distances)<0.001,'Render refresh rate must not change movement');
console.log('PASS: movement at 30/60/120 Hz:', distances, '');

simulate(120, 0.55, false);
simulate(120, 0.55, true);
console.log("PASS: delayed takeoff for tap and held Space, immediate jump default preserved");

simulate(120, 0.55, false, 0, true);
simulate(120, 0.55, true, 0, true);
simulate(120, 0.55, false, 0, false);
console.log("PASS: moving jumps are immediate, stationary jumps retain anticipation, takeoff mode stays latched");

simulate(60, 0, false, 0, true, -4, 0);
simulate(30, 0.55, false, 0, false, 0.3, 0);
console.log("PASS: underground and partially embedded player spawns recover on first step; walking and jumps remain functional");

// Hold forward all the way to the bow window, then turn along it and away.
// A second pass has a low ledge that a ray from the body centre would miss.
for (const sprint of [false, true]) for (const sill of [false, true]) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.numSolverIterations = 8;
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, .896, -47.81)
    .setLinearDamping(1).setGravityScale(3).lockRotations());
  world.createCollider(RAPIER.ColliderDesc.capsule(.4, .29).setTranslation(0, .2, 0), body);
  world.createCollider(RAPIER.ColliderDesc.cuboid(10, .5, 10).setTranslation(0, -.5, -45));
  world.createCollider(RAPIER.ColliderDesc.cuboid(8.4, 2.2, .06).setTranslation(0, 2.2, -49.94));
  if (sill) world.createCollider(RAPIER.ColliderDesc.cuboid(8, .36, .2).setTranslation(0, .36, -49.68));
  const pilot = mountController(world, body, {
    capsuleHalfHeight: .6, capsuleRadius: .29, floatHeight: .4, moveSpeed: 4.4,
    startModelRotationY: Math.PI, walkSpeedMultiplier: .44, wallBrakeTime: .46,
  });
  pilot.pivot.rotation.y = Math.PI;
  pilot.controls.forward = false;
  pilot.render();
  for (let i = 0; i < 24; i++) pilot.step();
  pilot.controls.forward = true;
  pilot.controls.run = sprint;
  pilot.render();
  const rates = [], speeds = [];
  for (let i = 0; i < 150; i++) {
    const state = pilot.step();
    rates.push(state.animTimeScale ?? 1);
    speeds.push(Math.abs(body.linvel().z));
    if (i >= 100) {
      assert.ok(!state.isMoving && !state.isSprinting && state.isGrounded, "Idle even with input held");
      assert.equal(state.animTimeScale, 0);
    }
  }
  const peak = speeds.indexOf(Math.max(...speeds));
  assert.ok(speeds[peak] > (sprint ? 3 : 1.6));
  assert.ok(new Set(rates.slice(peak)).size >= 8, "Slow the clip through the last steps");
  assert.ok(speeds.slice(peak + 1).every((speed, i) => speed <= speeds[peak + i] + .002), "Brake without restarting");
  const stop = body.translation().z;
  assert.ok(Math.abs(stop + (sill ? 49.48 : 49.88) - .29 - .03) < .01, "Stop at the nearest surface");
  const stillX = body.translation().x;
  pilot.pivot.rotation.y = Math.PI + .01;
  for (let i = 0; i < 60; i++) assert.ok(!pilot.step().isMoving);
  assert.ok(Math.abs(body.translation().x - stillX) < .001, "No sideways creep near a perpendicular stop");
  pilot.pivot.rotation.y = Math.PI * .75;
  for (let i = 0; i < 45; i++) pilot.step();
  assert.ok(pilot.step().isMoving && body.translation().x > .75, "Keep motion parallel to glass");
  assert.ok(Math.abs(body.translation().z - stop) < .01);
  pilot.pivot.rotation.y = 0;
  for (let i = 0; i < 24; i++) pilot.step();
  assert.ok(body.translation().z > stop + .5, "Depart the glass freely");
  pilot.controls.forward = pilot.controls.run = false;
  pilot.render();
  for (let i = 0; i < 30; i++) {
    const state = pilot.step();
    if (state.isMoving) assert.equal(state.isSprinting, sprint, "Keep the current gait while braking on release");
  }
  assert.ok(!pilot.step().isMoving);
  world.free();
}
console.log("PASS: Walk and sprint braking, held input, low sills, diagonal movement and departure");

// Stand just beyond the upper block with no input. Facing along the edge
// must give the same fall as facing away with a rear ray still on the top.
for (const [half,radius] of [[.8,.4],[.6,.29]]) {
  for (const offset of [.46,.2,.04,.01,-.04]) for (const yaw of [0,Math.PI/2,Math.PI]) {
    const world = new RAPIER.World({x:0,y:-9.81,z:0});
    world.numSolverIterations = 8;
    const height = half+radius;
    world.createCollider(RAPIER.ColliderDesc.cuboid(6,.5,6).setTranslation(0,-.5,0));
    world.createCollider(RAPIER.ColliderDesc.cuboid(3,.6,2).setTranslation(0,.6,-2));
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0,1.2+height,offset).setGravityScale(3).setLinearDamping(1).lockRotations());
    world.createCollider(RAPIER.ColliderDesc.capsule(half-.2,radius).setTranslation(0,.2,0).setFriction(0).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min),body);
    const player = mountController(world,body,{
      capsuleHalfHeight:half,capsuleRadius:radius,floatHeight:.4,startModelRotationY:yaw,
    });
    player.controls.forward=false;
    player.render();
    let fell=false;
    for(let i=0;i<180;i++) if(!player.step().isGrounded) fell=true;
    const feet = body.translation().y-height;
    assert.ok(Math.abs(feet-(offset>0 ? 0 : 1.2))<.02,
      JSON.stringify({offset,yaw,radius,feet,z:body.translation().z}));
    assert.equal(fell,offset>0);
    assert.ok(player.step().isGrounded);
    world.free();
  }
}
console.log("PASS: Both floating rigs lose edge support independently of facing and land on the lower floor");

// The center support requirement must still allow climbing real treads.
for (const descending of [false,true]) {
  const world = new RAPIER.World({x:0,y:-9.81,z:0});
  world.numSolverIterations = 8;
  world.createCollider(RAPIER.ColliderDesc.cuboid(5,.5,10).setTranslation(0,-.5,0));
  for(let i=0;i<4;i++) {
    const rise=.18*(i+1);
    world.createCollider(RAPIER.ColliderDesc.cuboid(2,rise/2,.2).setTranslation(0,rise/2,.2+.4*i));
  }
  world.createCollider(RAPIER.ColliderDesc.cuboid(2,.36,3).setTranslation(0,.36,4.6));
  const yaw=descending ? Math.PI : 0;
  const body=world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(0,descending ? 1.92 : 1.2,descending ? 2.6 : -1)
    .setGravityScale(3).setLinearDamping(1).lockRotations());
  world.createCollider(RAPIER.ColliderDesc.capsule(.6,.4).setTranslation(0,.2,0)
    .setFriction(0).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min),body);
  const player=mountController(world,body,{
    capsuleHalfHeight:.8,capsuleRadius:.4,floatHeight:.4,startModelRotationY:yaw,
    moveSpeed:4,walkSpeedMultiplier:.5,
  });
  player.pivot.rotation.y=yaw;
  for(let i=0;i<140;i++) assert.ok(player.step().isGrounded,'Stay grounded on stairs');
  assert.ok(Math.abs(body.translation().y-(descending ? 1.2 : 1.92))<.02);
  world.free();
}
console.log("PASS: Ascending and descending stairs");

// Rough ground for the floating rig used in Level Kit: a stone with steep
// sides lying on the floor, and a rock face too steep to walk on.
function roughGround(build, { run = false, steps = 300 } = {}) {
  const world = new RAPIER.World({x:0,y:-9.81,z:0});
  world.numSolverIterations = 8;
  world.createCollider(RAPIER.ColliderDesc.cuboid(30,.5,30).setTranslation(0,-.5,0));
  build(world);
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(0,.89,-3).setGravityScale(3).lockRotations().setCcdEnabled(true));
  world.createCollider(RAPIER.ColliderDesc.capsule(.4,.29).setTranslation(0,.2,0)
    .setFriction(0).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min),body);
  const player = mountController(world,body,{
    capsuleHalfHeight:.6,capsuleRadius:.29,floatHeight:.4,maxStepHeight:.32,moveSpeed:4.4,walkSpeedMultiplier:.45,
  });
  player.controls.run = run;
  let air = 0, peak = 0, rise = 0, last = .89;
  for (let i=0;i<steps;i++) {
    const state = player.step();
    const y = body.translation().y;
    if (i > 30) { if (!state.isGrounded) air++; peak = Math.max(peak,y-.89); rise = Math.max(rise,(y-last)*60); }
    last = y;
  }
  const z = body.translation().z;
  world.free();
  return { air, peak, rise, z };
}
// A wedge-shaped stone: both sides are steeper than the walkable limit.
const wedge = (height, halfWidth) => world => {
  const vertices = new Float32Array([-1,0,-halfWidth, 1,0,-halfWidth, -1,0,halfWidth, 1,0,halfWidth, -1,height,0, 1,height,0]);
  const indices = new Uint32Array([0,4,1, 1,4,5, 2,3,4, 3,5,4, 0,2,4, 1,5,3]);
  world.createCollider(RAPIER.ColliderDesc.trimesh(vertices,indices).setFriction(.8));
};
for (const run of [false,true]) {
  const stone = roughGround(wedge(.36,.2),{run});
  assert.equal(stone.air,0,"Stay grounded while crossing a small steep-sided stone: "+JSON.stringify(stone));
  assert.ok(stone.z > 1,"Cross the stone");
  // A 55° face, 4 m high: just too steep to walk. Holding forward must not carry the body up it.
  const face = roughGround(wedge(4,4*Math.tan(35*Math.PI/180)),{run});
  assert.ok(face.peak < .3 && face.rise < 4,"Do not ride up a rock face: "+JSON.stringify(face));
  assert.ok(face.z < 0,"The rock face stops the walk");
}
console.log("PASS: Floating rig stays grounded over a steep-sided stone and is not launched up a rock face");
